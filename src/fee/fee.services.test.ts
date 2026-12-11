import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@mikro-orm/core'

const { mockEm } = vi.hoisted(() => ({
  mockEm: {
    findOneOrFail: vi.fn(),
    findOne: vi.fn(),
    find: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    assign: vi.fn(),
    flush: vi.fn(),
  },
}))

const { mockGetCurrentBaseQuota } = vi.hoisted(() => ({
  mockGetCurrentBaseQuota: vi.fn(),
}))

vi.mock('../shared/db/orm.js', () => ({
  getEm: () => mockEm,
}))

vi.mock('../baseQuota/baseQuota.services.js', () => ({
  getCurrentBaseQuota: mockGetCurrentBaseQuota,
}))

import {
  updateFee,
  generateFeeForClient,
  DuplicateFeeError,
  BaseQuotaNotDefinedError,
} from './fee.services.js'
import { Fee } from './fee.entity.js'

describe('fee.services', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockEm.assign.mockImplementation((entity: any, data: any) => Object.assign(entity, data))
    mockEm.flush.mockResolvedValue(undefined)
  })

  describe('updateFee', () => {
    it('marca la cuota como pagada, setea paid_at y payment_status manual', async () => {
      const fee = { id: 9, paid: false, paid_at: null, payment_status: null }
      mockEm.findOneOrFail.mockResolvedValue(fee)

      const result = await updateFee(9, { paid: true })

      expect(result).toBe(fee)
      expect(result.paid_at).toBeInstanceOf(Date)
      expect(result.payment_status).toBe('manual')
      expect(mockEm.assign).toHaveBeenCalledWith(fee, { paid: true })
      expect(mockEm.flush).toHaveBeenCalledTimes(1)
    })

    it('desmarca el pago, limpia paid_at y el estado manual', async () => {
      const fee = { id: 9, paid: true, paid_at: new Date(), payment_status: 'manual' }
      mockEm.findOneOrFail.mockResolvedValue(fee)

      const result = await updateFee(9, { paid: false })

      expect(result.paid_at).toBeNull()
      expect(result.payment_status).toBeNull()
      expect(mockEm.flush).toHaveBeenCalledTimes(1)
    })

    it('propaga NotFoundError cuando la cuota no existe', async () => {
      const notFound = NotFoundError.findOneFailed('Fee', { id: 9 })
      mockEm.findOneOrFail.mockRejectedValue(notFound)

      await expect(updateFee(9, { paid: true })).rejects.toBe(notFound)
    })
  })

  describe('generateFeeForClient', () => {
    it('genera la cuota con la base vigente y el precio del deporte', async () => {
      const created = { id: 1 }

      mockEm.findOneOrFail.mockResolvedValue({ id: 5 })
      mockGetCurrentBaseQuota.mockResolvedValue({ value: 1000 })
      mockEm.count.mockResolvedValue(0)
      mockEm.find.mockResolvedValue([
        { course: { course_no: 7, sport: { id: 3, name: 'Fútbol' } } },
      ])
      mockEm.findOne.mockResolvedValue({ value: 500 })
      mockEm.create.mockReturnValue(created)

      const result = await generateFeeForClient(5, '2026-01')

      expect(result).toBe(created)
      expect(mockEm.create).toHaveBeenCalledWith(
        Fee,
        expect.objectContaining({
          client: 5,
          period: '2026-01',
          base_amount: 1000,
          courses_amount: 500,
          total: 1500,
          details: [
            { concept: 'Cuota social base', amount: 1000 },
            { concept: 'Fútbol (curso 7)', amount: 500 },
          ],
        }),
      )
      expect(mockEm.flush).toHaveBeenCalledTimes(1)
    })

    it('rechaza la generación si ya existe una cuota para ese período', async () => {
      mockEm.findOneOrFail.mockResolvedValue({ id: 5 })
      mockGetCurrentBaseQuota.mockResolvedValue({ value: 1000 })
      mockEm.count.mockResolvedValue(1)

      await expect(generateFeeForClient(5, '2026-01')).rejects.toBeInstanceOf(
        DuplicateFeeError,
      )
      expect(mockEm.create).not.toHaveBeenCalled()
    })

    it('rechaza la generación si no hay cuota base definida', async () => {
      mockEm.findOneOrFail.mockResolvedValue({ id: 5 })
      mockGetCurrentBaseQuota.mockResolvedValue(null)

      await expect(generateFeeForClient(5, '2026-01')).rejects.toBeInstanceOf(
        BaseQuotaNotDefinedError,
      )
      expect(mockEm.count).not.toHaveBeenCalled()
    })

    it('propaga NotFoundError cuando el cliente no existe', async () => {
      const notFound = NotFoundError.findOneFailed('Client', { id: 5 })
      mockEm.findOneOrFail.mockRejectedValue(notFound)

      await expect(generateFeeForClient(5, '2026-01')).rejects.toBe(notFound)
      expect(mockGetCurrentBaseQuota).not.toHaveBeenCalled()
    })
  })
})
