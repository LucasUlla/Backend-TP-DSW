import { getEm } from '../shared/db/orm.js'
import { Sport } from './sport.entity.js'
import { Price } from '../price/price.entity.js'
import { RequiredEntityData, EntityData } from '@mikro-orm/core'

// Devuelve el precio vigente de un deporte: el registro más reciente
// (por fecha de modificación y, si empatan, por id).
function getCurrentPrice(prices: Price[]): Price | null {
    return prices.reduce<Price | null>((latest, price) => {
        if (!latest) return price
        const timeDiff =
            new Date(price.modification_date).getTime() -
            new Date(latest.modification_date).getTime()
        if (timeDiff > 0) return price
        if (timeDiff === 0 && price.id > latest.id) return price
        return latest
    }, null)
}

// DTO para no exponer el historial completo de precios del deporte.
function toSportDTO(sport: Sport) {
    const currentPrice = getCurrentPrice([...sport.prices])
    return {
        id: sport.id,
        name: sport.name,
        currentPrice: currentPrice ? currentPrice : null,
    }
}

export async function getAllSports() {
    const em = getEm()
    const sports = await em.find(Sport, {}, { populate: ['prices'] })
    return sports.map(toSportDTO)
}

export async function getOneSport(id: number) {
    const em = getEm()
    const sport = await em.findOneOrFail(Sport, { id }, { populate: ['prices'] })
    return toSportDTO(sport)
}

export async function addSport(data: RequiredEntityData<Sport>) {
    const em = getEm()
    const sport = em.create(Sport, data)
    await em.flush()
    return sport
}

export async function updateSport(id: number, data: EntityData<Sport>) {
    const em = getEm()
    const sport = em.getReference(Sport, id)
    em.assign(sport, data)
    await em.flush()
    return sport
}

export async function removeSport(id: number) {
    const em = getEm()
    const sport = em.getReference(Sport, id)
    em.remove(sport)
    await em.flush()
}