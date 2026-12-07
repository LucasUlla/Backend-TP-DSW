import { getEm } from '../shared/db/orm.js'
import { Fee, FeeDetail} from './fee.entity.js'
import { Client } from '../client/client.entity.js'
import { Inscription } from '../inscription/inscription.entity.js'
import { Price } from '../price/price.entity.js'
import { EntityData, RequiredEntityData } from '@mikro-orm/core'
import { Sport } from '../sport/sport.entity.js'
import { getCurrentBaseQuota } from '../baseQuota/baseQuota.services.js'

export class DuplicateFeeError extends Error {}
export class BaseQuotaNotDefinedError extends Error {}
export class PriceNotDefinedError extends Error {}

export async function getAllFees(clientId?: number, period?: string) {
    const em = getEm()
    const where: any = {}
    if (clientId) where.client = clientId
    if (period) where.period = period
    return await em.find(Fee, where, { populate: ['client'] })
}

export async function getOneFee(id: number) {
    const em = getEm()
    return await em.findOneOrFail(Fee, { id }, { populate: ['client'] })
}

export async function updateFee(id: number, data: EntityData<Fee>) {
    const em = getEm()
    const fee = await em.findOneOrFail(Fee, { id }, { populate: ['client'] })

    if (data.paid === true) {
        fee.paid_at = new Date()
        if (!fee.payment_status) fee.payment_status = 'manual'
    } else if (data.paid === false) {
        fee.paid_at = null
        if (fee.payment_status === 'manual') fee.payment_status = null
    }

    em.assign(fee, data)
    await em.flush()
    return fee
}

//////////////////////////// Generación de cuotas ////////////////////////////

// convierte el período "YYYY-MM" en la fecha 1/MM/YYYY (Para validar que el curso no haya terminado)
function getPeriodStart(period: string): Date {
    const [year, month] = period.split('-').map(Number)
    return new Date(year, month - 1, 1)
}

// Primer día del mes SIGUIENTE al período (para validar que el curso haya epezado)
function getNextPeriodStart(period: string): Date {
    const [year, month] = period.split('-').map(Number)
    return new Date(year, month, 1) // month es 1-based, así que acá apunta al mes siguiente (diciembre -> enero del año siguiente lo resuelve Date solo)
}

async function getBaseAmount(): Promise<number> {
    const current = await getCurrentBaseQuota()
    if (!current) {
        throw new BaseQuotaNotDefinedError('No hay una cuota base definida')
    }
    return current.value
}

// Precio vigente de un deporte (el más reciente). `cache` evita repetir la consulta al generar para todos
async function getCurrentPrice(sport: Sport, cache: Map<number, number>): Promise<number> {
    const cached = cache.get(sport.id)
    if (cached !== undefined) return cached

    const em = getEm()
    const price = await em.findOne(
        Price,
        { sport: sport.id },
        { orderBy: { modification_date: 'DESC', id: 'DESC' } }
    )
    if (!price) {
        throw new PriceNotDefinedError(`El deporte "${sport.name}" no tiene un precio definido`)
    }

    cache.set(sport.id, price.value)
    return price.value
}

/*async function calculateCoursesAmount(clientId: number, period: string, priceCache: Map<number, number>): Promise<number> {
    const em = getEm()
    const inscriptions = await em.find(
    Inscription,
    {
        client: clientId,
        course: {
            start_date: { $lt: getNextPeriodStart(period) },   // ya empezó (o empieza dentro del mes)
            finish_date: { $gte: getPeriodStart(period) },     // no terminó antes del mes
        },
    },
    { populate: ['course', 'course.sport'] }
)

    let coursesAmount = 0
    for (const inscription of inscriptions) {
        coursesAmount += await getCurrentPrice(inscription.course.sport, priceCache)
    }
    return coursesAmount
}*/

/*async function createFee(clientId: number, period: string, baseAmount: number, priceCache: Map<number, number>) {
    const em = getEm()

    const alreadyExists = await em.count(Fee, { client: clientId, period })
    if (alreadyExists > 0) {
        throw new DuplicateFeeError(`El cliente ${clientId} ya tiene una cuota para el período ${period}`)
    }

    const coursesAmount = await calculateCoursesAmount(clientId, period, priceCache)

    const fee = em.create(Fee, {
        client: clientId,
        period,
        base_amount: baseAmount,
        courses_amount: coursesAmount,
        total: baseAmount + coursesAmount,
    } as RequiredEntityData<Fee>)
    await em.flush()
    return fee
}*/

async function calculateCoursesDetails(clientId: number, period: string, priceCache: Map<number, number>): Promise<FeeDetail[]> {
    const em = getEm()
    const inscriptions = await em.find(
        Inscription,
        {
            client: clientId,
            course: {
                start_date: { $lt: getNextPeriodStart(period) },
                finish_date: { $gte: getPeriodStart(period) },
            },
        },
        { populate: ['course', 'course.sport'] }
    )

    const details: FeeDetail[] = []
    for (const inscription of inscriptions) {
        const sport = inscription.course.sport
        const amount = await getCurrentPrice(sport, priceCache)
        details.push({ concept: `${sport.name} (curso ${inscription.course.course_no})`, amount })
    }
    return details
}

async function createFee(clientId: number, period: string, baseAmount: number, priceCache: Map<number, number>) {
    const em = getEm()

    const alreadyExists = await em.count(Fee, { client: clientId, period })
    if (alreadyExists > 0) {
        throw new DuplicateFeeError(`El cliente ${clientId} ya tiene una cuota para el período ${period}`)
    }

    const courseDetails = await calculateCoursesDetails(clientId, period, priceCache)
    const coursesAmount = courseDetails.reduce((sum, detail) => sum + detail.amount, 0)

    const details: FeeDetail[] = [
        { concept: 'Cuota social base', amount: baseAmount },
        ...courseDetails,
    ]

    const fee = em.create(Fee, {
        client: clientId,
        period,
        base_amount: baseAmount,
        courses_amount: coursesAmount,
        total: baseAmount + coursesAmount,
        details,
    } as RequiredEntityData<Fee>)
    await em.flush()
    return fee
}

// Genera la cuota de UN cliente para un período dado
export async function generateFeeForClient(clientId: number, period: string) {
    const em = getEm()
    await em.findOneOrFail(Client, { id: clientId }) // NotFoundError si no existe
    const baseAmount = await getBaseAmount()
    return await createFee(clientId, period, baseAmount, new Map())
}

// Genera la cuota de TODOS los socios para un período dado
export async function generateFeesForAllClients(period: string) {
    const em = getEm()
    const baseAmount = await getBaseAmount() // una sola vez; si falta, aborta todo
    const clients = await em.find(Client, { type_user: 'Socio' })
    const priceCache = new Map<number, number>()

    const results: { clientId: number, status: 'created' | 'skipped', reason?: string }[] = []

    for (const client of clients) {
        try {
            await createFee(client.id, period, baseAmount, priceCache)
            results.push({ clientId: client.id, status: 'created' })
        } catch (error: any) {
            if (error instanceof DuplicateFeeError || error instanceof PriceNotDefinedError) {
                results.push({ clientId: client.id, status: 'skipped', reason: error.message })
            } else {
                throw error
            }
        }
    }

    return results
}

