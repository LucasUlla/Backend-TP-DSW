import 'dotenv/config';
import express, { type Express } from "express";
import cors from 'cors';
import { clientRouter } from "./client/client.routes.js";
import { orm, syncSchema } from './shared/db/orm.js';
import { RequestContext } from '@mikro-orm/core';
import { sportRouter } from "./sport/sport.routes.js";
import { priceRouter } from "./price/price.routes.js";
import { courseRouter } from "./course/course.routes.js";
import { inscriptionRouter } from "./inscription/inscription.routes.js";
import { feeRouter } from "./fee/fee.routes.js";
import { baseQuotaRouter } from './baseQuota/baseQuota.routes.js';
import { paymentRouter } from './payment/payment.routes.js';

export const app: Express = express();
app.use(express.json()) //Middleware
app.use(cors()) //Middleware

//luego de los middleware base
app.use((req, res, next) => {
  console.log('Se ejecuta el Context')
  RequestContext.create(orm.em, next)  //em = entity manager
})
// y antes de las rutas y meddlewares de negocio

app.use('/api/sports', sportRouter)
app.use('/api/clients', clientRouter)
app.use('/api/prices', priceRouter)
app.use('/api/courses', courseRouter)
app.use('/api/inscriptions', inscriptionRouter)
app.use('/api/fees', feeRouter)
app.use('/api/base-quota', baseQuotaRouter)
app.use('/api/payments', paymentRouter)


//Por si ingresa mal a la url (notar que no hay ninguna ruta)
app.use((_,res) => {
    return res.status(404).send({message: "Resource not found"})
})

if (process.env.NODE_ENV !== 'test') {
  if (process.env.SYNC_SCHEMA === 'true') {
    console.log('Sincronizando schema...')
    await syncSchema()
    console.log('Schema sincronizado')
  }

  const PORT = Number(process.env.PORT) || 3000
  app.listen(PORT, () => {
    console.log(`Server is runing on http://localhost:${PORT}/`)
  })
}

export default app



