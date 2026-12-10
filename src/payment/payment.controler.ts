import { Request, Response } from 'express'
import { NotFoundError } from '@mikro-orm/core'
import * as paymentService from './payment.services.js'
import type { AuthRequest } from '../shared/middlewares/auth.middleware.js'

function parseFeeId(value: string | string[]): number | null {
    const raw = Array.isArray(value) ? value[0] : value
    const feeId = Number(raw)
    return Number.isInteger(feeId) && feeId > 0 ? feeId : null
}

function handlePaymentError(error: any, res: Response) {
    if (error instanceof NotFoundError) {
        return res.status(404).json({ message: 'Cuota no encontrada' })
    }
    if (error instanceof paymentService.FeeAlreadyPaidError) {
        return res.status(409).json({ message: error.message })
    }
    if (error instanceof paymentService.PaymentOwnershipError) {
        return res.status(403).json({ message: error.message })
    }
    if (error instanceof paymentService.PublicUrlRequiredError || error instanceof paymentService.FeeNotPayableError) {
        return res.status(400).json({ message: error.message })
    }
    if (error instanceof paymentService.PaymentValidationError) {
        return res.status(422).json({ message: error.message })
    }

    console.error('Error en el módulo de pagos:', error)
    return res.status(500).json({ message: 'No se pudo procesar el pago' })
}

export async function createCheckout(req: AuthRequest, res: Response) {
    try {
        const feeId = parseFeeId(req.params.feeId)
        if (!feeId) {
            return res.status(400).json({ message: 'feeId inválido' })
        }

        const origin = req.headers.origin
            || (req.headers.referer ? new URL(req.headers.referer).origin : undefined)

        const result = await paymentService.createFeePreference(feeId, req.user!, origin)
        return res.status(201).json({ message: 'Preferencia de pago creada', data: result })
    } catch (error: any) {
        return handlePaymentError(error, res)
    }
}

export async function syncPayment(req: AuthRequest, res: Response) {
    try {
        const feeId = parseFeeId(req.params.feeId)
        if (!feeId) {
            return res.status(400).json({ message: 'feeId inválido' })
        }

        const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId : undefined
        const fee = await paymentService.syncFeePayment(feeId, req.user!, paymentId)
        return res.status(200).json({ message: 'Estado de pago actualizado', data: fee })
    } catch (error: any) {
        return handlePaymentError(error, res)
    }
}

export async function webhook(req: Request, res: Response) {
    try {
        const dataId = typeof req.query['data.id'] === 'string' ? req.query['data.id'] : undefined
        const isValid = paymentService.validateWebhookSignature(
            {
                'x-signature': req.headers['x-signature'],
                'x-request-id': req.headers['x-request-id'],
            },
            dataId
        )

        if (!isValid) {
            return res.status(401).json({ message: 'Firma de webhook inválida' })
        }

        await paymentService.processWebhook(req.body, req.query)
        return res.sendStatus(200)
    } catch (error: any) {
        console.error('Error procesando webhook de MercadoPago:', error)
        return res.sendStatus(500)
    }
}
