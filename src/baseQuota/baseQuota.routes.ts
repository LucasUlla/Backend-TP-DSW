import { Router } from 'express'
import { sanitizeBaseQuotaInput, findAll, findCurrent, findOne, add } from './baseQuota.controler.js'
import { verifyToken, requireAdmin } from '../shared/middlewares/auth.middleware.js' // ajustá la ruta

export const baseQuotaRouter: Router = Router()

baseQuotaRouter.get('/', verifyToken, requireAdmin, findAll)
baseQuotaRouter.get('/current', verifyToken, findCurrent)
baseQuotaRouter.get('/:id', verifyToken, requireAdmin, findOne)
baseQuotaRouter.post('', verifyToken, requireAdmin, sanitizeBaseQuotaInput, add)

