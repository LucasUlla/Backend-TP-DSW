import { MercadoPagoConfig, Payment, Preference, WebhookSignatureValidator } from 'mercadopago'
import { getEm } from '../shared/db/orm.js'
import { Fee } from '../fee/fee.entity.js'

export class FeeAlreadyPaidError extends Error {}
export class FeeNotPayableError extends Error {}
export class PaymentOwnershipError extends Error {}
export class PublicUrlRequiredError extends Error {}
export class PaymentValidationError extends Error {}

export interface AuthUser {
    id: number
    email?: string
    type_user: string
}

type PreferenceData = Awaited<ReturnType<Preference['create']>>

type PaymentLike = {
    id?: string | number
    external_reference?: string
    transaction_amount?: number
    currency_id?: string
    status?: string
    date_approved?: string
}

function getMpConfig(): MercadoPagoConfig {
    const accessToken = process.env.MP_ACCESS_TOKEN
    if (!accessToken) {
        throw new Error('Falta configurar MP_ACCESS_TOKEN (o ACCESS_TOKEN_MP_DEV) en el backend')
    }
    return new MercadoPagoConfig({ accessToken })
}

function isLocalUrl(url: string): boolean {
    try {
        const parsed = new URL(url)
        return ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)
    } catch {
        return false
    }
}

function resolveFrontendUrl(origin?: string): string {
    const configured = process.env.FRONTEND_URL?.trim()
    const candidate = configured || origin || ''

    if (!candidate) {
        throw new PublicUrlRequiredError(
            'No se pudo determinar la URL pública del frontend. Configurá FRONTEND_URL o abrí la app desde el túnel de cloudflared.'
        )
    }

    if (isLocalUrl(candidate)) {
        throw new PublicUrlRequiredError(
            'MercadoPago no acepta localhost en las back_urls. Abrí la app desde la URL del túnel de cloudflared o configurá FRONTEND_URL con una URL pública.'
        )
    }

    return candidate.replace(/\/$/, '')
}

function resolveBackendUrl(frontendUrl: string): string | undefined {
    const configured = process.env.BACKEND_URL?.trim()
    if (configured) return configured.replace(/\/$/, '')
    if (frontendUrl.startsWith('https://')) return frontendUrl
    return undefined
}

function assertCanPay(fee: Fee, user: AuthUser) {
    const clientId = fee.client?.id
    if (!clientId || (user.type_user !== 'Admin' && user.id !== clientId)) {
        throw new PaymentOwnershipError('No tenés permiso para operar sobre esta cuota')
    }
}

function applyPaymentToFee(fee: Fee, payment: PaymentLike) {
    if (payment.external_reference && String(payment.external_reference) !== String(fee.id)) {
        throw new PaymentValidationError('El pago no corresponde a esta cuota')
    }

    if (typeof payment.transaction_amount === 'number' && Math.abs(payment.transaction_amount - fee.total) > 0.01) {
        throw new PaymentValidationError('El monto del pago no coincide con el total de la cuota')
    }

    if (payment.currency_id && payment.currency_id !== 'ARS') {
        throw new PaymentValidationError('La moneda del pago no es ARS')
    }

    if (payment.id !== undefined) {
        fee.payment_id = String(payment.id)
    }

    if (payment.status) {
        fee.payment_status = payment.status
    }

    if (payment.status === 'approved' && !fee.paid) {
        fee.paid = true
        fee.paid_at = payment.date_approved ? new Date(payment.date_approved) : new Date()
    }
}

/*async function fetchPaymentData(feeId: number, paymentId?: string): Promise<PaymentLike | null> {
    const paymentClient = new Payment(getMpConfig())

    if (paymentId) {
        return await paymentClient.get({ id: paymentId })
    }

    const search = await paymentClient.search({
        options: {
            external_reference: String(feeId),
            sort: 'date_created',
            criteria: 'desc',
            limit: 10,
        },
    })

    const results = search.results ?? []
    return results.find((payment) => payment.status === 'approved') ?? results[0] ?? null
}*/

async function fetchPaymentData(feeId: number, paymentId?: string): Promise<PaymentLike | null> {
    const paymentClient = new Payment(getMpConfig())

    if (paymentId) {
        return await paymentClient.get({ id: paymentId })
    }

    const search = await paymentClient.search({
        options: {
            external_reference: String(feeId),
            sort: 'date_created',
            criteria: 'desc',
            limit: 10,
        },
    })

    const results = search.results ?? []
    return results[0] ?? null
}

export async function createFeePreference(feeId: number, user: AuthUser, origin?: string) {
    const em = getEm()
    const fee = await em.findOneOrFail(Fee, { id: feeId }, { populate: ['client'] })

    assertCanPay(fee, user)

    if (fee.paid) {
        throw new FeeAlreadyPaidError('La cuota ya está pagada')
    }

    if (!Number.isFinite(fee.total) || fee.total <= 0) {
        throw new FeeNotPayableError('La cuota no tiene un monto válido para cobrar')
    }

    const frontendUrl = resolveFrontendUrl(origin)
    const backendUrl = resolveBackendUrl(frontendUrl)

    const preferenceClient = new Preference(getMpConfig())
    const preference: PreferenceData = await preferenceClient.create({
        body: {
            items: [
                {
                    id: String(fee.id),
                    title: `Cuota ${fee.period} - Club Deportivo`,
                    description: `Cuota social del período ${fee.period}`,
                    quantity: 1,
                    currency_id: 'ARS',
                    unit_price: fee.total,
                },
            ],
            external_reference: String(fee.id),
            back_urls: {
                success: `${frontendUrl}/socio/fees?payment=success&fee=${fee.id}`,
                failure: `${frontendUrl}/socio/fees?payment=failure&fee=${fee.id}`,
                pending: `${frontendUrl}/socio/fees?payment=pending&fee=${fee.id}`,
            },
            auto_return: 'approved',
            ...(backendUrl ? { notification_url: `${backendUrl}/api/payments/webhook` } : {}),
            metadata: {
                fee_id: fee.id,
                client_id: fee.client.id,
            },
            statement_descriptor: 'CLUB DEPORTIVO',
        },
    })

    fee.payment_preference_id = preference.id ?? null
    await em.flush()

    const initPoint = preference.init_point

    if (!initPoint) {
        throw new Error('MercadoPago no devolvió una URL de checkout')
    }

    return {
        preferenceId: preference.id ?? null,
        initPoint,
    }
}

export async function syncFeePayment(feeId: number, user: AuthUser, paymentId?: string) {
    const em = getEm()
    const fee = await em.findOneOrFail(Fee, { id: feeId }, { populate: ['client'] })

    assertCanPay(fee, user)

    if (fee.paid) return fee

    const paymentData = await fetchPaymentData(fee.id, paymentId)
    if (!paymentData) return fee

    applyPaymentToFee(fee, paymentData)
    await em.flush()
    return fee
}

export async function processWebhook(payload: any, query: Record<string, any>) {
    const type = (typeof query.type === 'string' ? query.type : undefined) ?? payload?.type
    if (type !== 'payment') return

    const paymentId = (typeof query['data.id'] === 'string' ? query['data.id'] : undefined) ?? payload?.data?.id
    if (!paymentId) return

    const paymentClient = new Payment(getMpConfig())
    const paymentData = await paymentClient.get({ id: String(paymentId) })

    const externalReference = paymentData.external_reference
    if (!externalReference) return

    const feeId = Number(externalReference)
    if (!Number.isInteger(feeId)) return

    const em = getEm()
    const fee = await em.findOne(Fee, { id: feeId })
    if (!fee) return

    applyPaymentToFee(fee, paymentData)
    await em.flush()
}

export function validateWebhookSignature(
    headers: { 'x-signature'?: string | string[]; 'x-request-id'?: string | string[] },
    dataId?: string
): boolean {
    const secret = process.env.MP_WEBHOOK_SECRET
    if (!secret) return true

    try {
        WebhookSignatureValidator.validate({
            xSignature: headers['x-signature'],
            xRequestId: headers['x-request-id'],
            dataId,
            secret,
            toleranceSeconds: 300,
        })
        return true
    } catch {
        return false
    }
}


