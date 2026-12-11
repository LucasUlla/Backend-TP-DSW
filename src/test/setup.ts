/// <reference types="node" />
import 'dotenv/config'

// Este archivo se ejecuta antes de importar la app o cualquier servicio.
process.env.NODE_ENV = 'test'
process.env.JWT_SECRET ??= 'test-secret'
process.env.MP_ACCESS_TOKEN = 'TEST-token'
process.env.FRONTEND_URL = 'https://test.example.com'

const testDatabaseUrl = process.env.DATABASE_URL_TEST
if (!testDatabaseUrl) {
  throw new Error('Falta DATABASE_URL_TEST en el .env del backend')
}

// Los tests usan exclusivamente la base dedicada de tests.
process.env.DATABASE_URL = testDatabaseUrl
process.env.DB_NAME = 'tests_club_gestion_socios'
