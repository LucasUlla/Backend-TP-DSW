import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError, UniqueConstraintViolationException } from '@mikro-orm/core'

const { mockEm } = vi.hoisted(() => ({
  mockEm: {
    findOneOrFail: vi.fn(),
    find: vi.fn(),
    create: vi.fn(),
    flush: vi.fn(),
    remove: vi.fn(),
  },
}))

vi.mock('../shared/db/orm.js', () => ({
  getEm: () => mockEm,
}))

import {
  addInscription,
  removeInscription,
  ScheduleConflictError,
  DuplicateInscriptionError,
} from './inscription.services.js'
import { QuotaExceededError } from '../course/course.services.js'
import { Inscription } from './inscription.entity.js'

interface FakeCourseOverrides {
  quota?: number
  days?: string[]
  start_time?: string
  end_time?: string
  course_no?: string
  inscriptionsCount?: number
}

function fakeCourse(overrides: FakeCourseOverrides = {}) {
  return {
    id: 1,
    course_no: overrides.course_no ?? 'C1',
    days: overrides.days ?? ['Lunes'],
    start_time: overrides.start_time ?? '10:00',
    end_time: overrides.end_time ?? '11:00',
    quota: overrides.quota ?? 2,
    inscriptions: {
      loadCount: vi.fn().mockResolvedValue(overrides.inscriptionsCount ?? 0),
    },
  }
}

const inscriptionData = { course: 1, client: 2 }

describe('inscription.services', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockEm.find.mockResolvedValue([])
  })

  describe('addInscription', () => {
    it('crea la inscripción cuando el socio cumple las condiciones', async () => {
      const course = fakeCourse()
      const created = { course: { id: 1 }, client: { id: 2 } }

      mockEm.findOneOrFail.mockResolvedValue(course)
      mockEm.create.mockReturnValue(created)
      mockEm.flush.mockResolvedValue(undefined)

      const result = await addInscription(inscriptionData as any)

      expect(result).toBe(created)
      expect(mockEm.create).toHaveBeenCalledWith(Inscription, inscriptionData)
      expect(mockEm.flush).toHaveBeenCalledTimes(1)
    })

    it('rechaza una inscripción duplicada', async () => {
      mockEm.findOneOrFail.mockResolvedValue(fakeCourse())
      mockEm.create.mockReturnValue({})
      mockEm.flush.mockRejectedValue(
        new UniqueConstraintViolationException(new Error('duplicate')),
      )

      await expect(addInscription(inscriptionData as any)).rejects.toBeInstanceOf(
        DuplicateInscriptionError,
      )
    })

    it('rechaza la inscripción cuando el curso alcanzó su cupo máximo', async () => {
      const course = fakeCourse({ quota: 2, inscriptionsCount: 2 })
      mockEm.findOneOrFail.mockResolvedValue(course)

      await expect(addInscription(inscriptionData as any)).rejects.toBeInstanceOf(
        QuotaExceededError,
      )
      expect(mockEm.create).not.toHaveBeenCalled()
      expect(mockEm.flush).not.toHaveBeenCalled()
    })

    it('rechaza la inscripción cuando se superpone días y horarios con otro curso', async () => {
      const course = fakeCourse({ days: ['Lunes'], start_time: '10:00', end_time: '11:00' })
      const existingInscription = {
        course: {
          course_no: 'C2',
          days: ['Lunes'],
          start_time: '10:30',
          end_time: '11:30',
        },
      }

      mockEm.findOneOrFail.mockResolvedValue(course)
      mockEm.find.mockResolvedValue([existingInscription])

      await expect(addInscription(inscriptionData as any)).rejects.toBeInstanceOf(
        ScheduleConflictError,
      )
      expect(mockEm.create).not.toHaveBeenCalled()
      expect(mockEm.flush).not.toHaveBeenCalled()
    })

    it('propaga NotFoundError cuando el curso no existe', async () => {
      const notFound = NotFoundError.findOneFailed('Course', { id: 1 })
      mockEm.findOneOrFail.mockRejectedValue(notFound)

      await expect(addInscription(inscriptionData as any)).rejects.toBe(notFound)
      expect(mockEm.create).not.toHaveBeenCalled()
    })
  })

  describe('removeInscription', () => {
    it('elimina la inscripción existente', async () => {
      const inscription = { course: { id: 1 }, client: { id: 2 } }
      mockEm.findOneOrFail.mockResolvedValue(inscription)
      mockEm.flush.mockResolvedValue(undefined)

      await removeInscription(1, 2)

      expect(mockEm.remove).toHaveBeenCalledWith(inscription)
      expect(mockEm.flush).toHaveBeenCalledTimes(1)
    })

    it('propaga NotFoundError cuando la inscripción no existe', async () => {
      const notFound = NotFoundError.findOneFailed('Inscription', { course: 1, client: 2 })
      mockEm.findOneOrFail.mockRejectedValue(notFound)

      await expect(removeInscription(1, 2)).rejects.toBe(notFound)
      expect(mockEm.remove).not.toHaveBeenCalled()
      expect(mockEm.flush).not.toHaveBeenCalled()
    })
  })
})
