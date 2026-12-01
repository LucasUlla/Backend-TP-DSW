import { Request, Response, NextFunction } from 'express'
import {
    getAllBaseQuotas,
    getCurrentBaseQuota,
    getOneBaseQuota,
    addBaseQuota
} from './baseQuota.services.js'

function sanitizeBaseQuotaInput(req: Request, res: Response, next: NextFunction) {
    req.body.sanitizedInput = {
        value: req.body.value !== undefined ? Number(req.body.value) : undefined
    }

    // Solo dejo las keys con valor
    Object.keys(req.body.sanitizedInput).forEach((key) => {
        if (req.body.sanitizedInput[key] === undefined) {
            delete req.body.sanitizedInput[key]
        }
    })

    const input = req.body.sanitizedInput
    const errores: string[] = []

    if (input.value === undefined) {
        errores.push('El campo value es obligatorio.')
    } else if (!Number.isFinite(input.value) || input.value <= 0) {
        errores.push('value debe ser un número mayor a 0.')
    }

    if (errores.length > 0) {
        return res.status(400).json({ message: 'Errores de validación', data: errores })
    }

    next()
}

async function findAll(_: Request, res: Response) {
    try {
        const baseQuotas = await getAllBaseQuotas()
        res.status(200).json({ message: 'found all base quotas', data: baseQuotas })
    } catch (error: any) {
        res.status(500).json({ message: error.message })
    }
}

async function findCurrent(_: Request, res: Response) {
    try {
        const current = await getCurrentBaseQuota()
        if (!current) {
            return res.status(404).json({ message: 'No hay una cuota base definida' })
        }
        res.status(200).json({ message: 'found current base quota', data: current })
    } catch (error: any) {
        res.status(500).json({ message: error.message })
    }
}

async function findOne(req: Request, res: Response) {
    try {
        const id = Number(req.params.id)
        const baseQuota = await getOneBaseQuota(id)
        if (!baseQuota) {
            return res.status(404).json({ message: 'Cuota base no encontrada' })
        }
        res.status(200).json({ message: 'found base quota', data: baseQuota })
    } catch (error: any) {
        res.status(500).json({ message: error.message })
    }
}

async function add(req: Request, res: Response) {
    try {
        const baseQuota = await addBaseQuota(req.body.sanitizedInput)
        res.status(201).json({ message: 'base quota created', data: baseQuota })
    } catch (error: any) {
        res.status(500).json({ message: error.message })
    }
}

export { sanitizeBaseQuotaInput, findAll, findCurrent, findOne, add }