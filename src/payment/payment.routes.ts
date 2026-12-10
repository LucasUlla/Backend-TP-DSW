import { Router } from 'express'
import { verifyToken } from '../shared/middlewares/auth.middleware.js'
import { createCheckout, syncPayment, webhook } from './payment.controler.js'

export const paymentRouter: Router = Router()

// El webhook lo llama MercadoPago server-to-server: no lleva JWT de usuario.
paymentRouter.post('/webhook', webhook)

// Acciones del socio (o admin) sobre una cuota puntual.
paymentRouter.post('/checkout/:feeId', verifyToken, createCheckout)
paymentRouter.post('/sync/:feeId', verifyToken, syncPayment)
