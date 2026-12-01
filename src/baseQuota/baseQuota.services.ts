import { getEm } from '../shared/db/orm.js'
import { BaseQuota } from './baseQuota.entity.js'
import { RequiredEntityData } from '@mikro-orm/core'

export async function getAllBaseQuotas(): Promise<BaseQuota[]> {
    const em = getEm()
    return em.find(BaseQuota, {}, { orderBy: { creation_date: 'DESC', id: 'DESC' } })
}

// La cuota base vigente es el registro más reciente. Devuelve null si todavía no hay ninguno
export async function getCurrentBaseQuota(): Promise<BaseQuota | null> {
    const em = getEm()
    const [current] = await em.find(
        BaseQuota,
        {},
        { orderBy: { creation_date: 'DESC', id: 'DESC' }, limit: 1 }
    )
    return current ?? null
}

export async function getOneBaseQuota(id: number): Promise<BaseQuota | null> {
    const em = getEm()
    return em.findOne(BaseQuota, { id })
}

export async function addBaseQuota(data: RequiredEntityData<BaseQuota>): Promise<BaseQuota> {
    const em = getEm()
    const baseQuota = em.create(BaseQuota, data)
    await em.flush()
    return baseQuota
}