import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import jwt from 'jsonwebtoken'
import { orm } from '../shared/db/orm.js'
import { app } from '../app.js'
import { Client } from '../client/client.entity.js'
import { Fee } from '../fee/fee.entity.js'

const { preferenceCreateMock } = vi.hoisted(() => ({
  preferenceCreateMock: vi.fn(),
}))

vi.mock('mercadopago', async (importOriginal) => {
  const actual = await importOriginal<typeof import('mercadopago')>()
  // Solo se mockea la llamada externa a MercadoPago.
  actual.Preference.prototype.create = preferenceCreateMock as any
  return actual
})

const PREFERENCE_ID = 'pref-test-123'
const INIT_POINT = 'https://mp.example/checkout'

let clientId: number
let feeId: number

function authToken(id: number) {
  return jwt.sign(
    { id, email: 'socio@example.com', type_user: 'Socio' },
    process.env.JWT_SECRET as string,
  )
}

describe('POST /api/payments/checkout/:feeId', () => {
  beforeAll(async () => {
    await orm.schema.refresh()
    preferenceCreateMock.mockResolvedValue({
      id: PREFERENCE_ID,
      init_point: INIT_POINT,
    })
  })

  beforeEach(async () => {
    await orm.schema.clear()

    const em = orm.em.fork()
    const client = em.create(Client, {
      name: 'Socio',
      surname: 'Test',
      email: `socio-${Date.now()}@example.com`,
      doc: `doc-${Date.now()}`,
      password: 'hash-de-prueba',
      birth_date: new Date('1990-01-01'),
      type_user: 'Socio',
    })
    await em.flush()
    clientId = client.id

    const fee = em.create(Fee, {
      client,
      period: '2026-01',
      base_amount: 1000,
      courses_amount: 0,
      total: 1000,
      paid: false,
      generated_at: new Date(),
      details: [],
    })
    await em.flush()
    feeId = fee.id
  })

  afterAll(async () => {
    await orm.schema.clear()
    await orm.close(true)
  })

  it('responde 401 si no se envía token', async () => {
    const response = await request(app).post(`/api/payments/checkout/${feeId}`)

    expect(response.status).toBe(401)
    expect(response.body.message).toBe('Token no provisto')
  })

  it('responde 404 si la cuota no existe', async () => {
    const response = await request(app)
      .post('/api/payments/checkout/999999')
      .set('Authorization', `Bearer ${authToken(clientId)}`)

    expect(response.status).toBe(404)
    expect(response.body.message).toBe('Cuota no encontrada')
  })

  it('crea la preferencia y persiste payment_preference_id', async () => {
    const response = await request(app)
      .post(`/api/payments/checkout/${feeId}`)
      .set('Authorization', `Bearer ${authToken(clientId)}`)

    expect(response.status).toBe(201)
    expect(response.body.data).toEqual({
      preferenceId: PREFERENCE_ID,
      initPoint: INIT_POINT,
    })
    expect(preferenceCreateMock).toHaveBeenCalledTimes(1)

    const em = orm.em.fork()
    const savedFee = await em.findOneOrFail(Fee, { id: feeId })
    expect(savedFee.payment_preference_id).toBe(PREFERENCE_ID)
  })
})
