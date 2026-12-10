# AGENTS.md — Backend (Club Deportivo)

## Stack

- Node.js + Express 5 + TypeScript (ESM, `"type": "module"`)
- MikroORM 7 + MySQL (`@mikro-orm/mysql`), metadata provider `TsMorphMetadataProvider`
- JWT (`jsonwebtoken`), bcrypt, cors, dotenv
- Package manager: pnpm (README); también hay `package-lock.json`

## Comandos

```bash
pnpm install                              # instalar dependencias
pnpm start:dev                            # tsc-watch + node ./dist/app.js
npx tsc --noEmit -p tsconfig.json         # typecheck sin emitir
pnpm clean                                # borra dist, temp y tsbuildinfo
```

No hay scripts de `build` ni de tests separados.

Requiere un `.env` con:

- `DATABASE_URL`: cadena de conexión MySQL.
- `JWT_SECRET`: secreto para firmar/verificar tokens.
- `PORT` (opcional, default `3000`).
- `MP_ACCESS_TOKEN` (o `ACCESS_TOKEN_MP_DEV`): access token de MercadoPago.
- `MP_USE_SANDBOX`: `true` para usar `sandbox_init_point` en Checkout Pro.
- `FRONTEND_URL` / `BACKEND_URL` (opcionales): URLs públicas para `back_urls` y `notification_url`. Si `FRONTEND_URL` está vacía se usa el `Origin` del request; si `BACKEND_URL` está vacía y `FRONTEND_URL` es `https`, se usa la misma.
- `MP_WEBHOOK_SECRET` (opcional en desarrollo): secreto para validar la firma del webhook.

Ver `.env.example`. MercadoPago no acepta `localhost` en `back_urls`: en desarrollo hay que abrir la app desde el túnel de cloudflared.

El servidor escucha en `http://localhost:3000`. Al arrancar ejecuta `syncSchema()` (sincroniza el schema de la base; solo para desarrollo, nunca en producción).

## Estructura

- Un directorio por dominio en `src/`: `client`, `sport`, `price`, `course`, `inscription`, `fee`, `baseQuota`.
- Cada dominio suele tener:
  - `<x>.entity.ts` — entidad MikroORM.
  - `<x>.routes.ts` — router de Express.
  - `<x>.controler.ts` — middlewares `sanitize<X>Input` y handlers (nota: el nombre usa "controler").
  - `<x>.services.ts` — acceso a datos con `getEm()`.
  - `<x>.http` — requests de ejemplo.
- `src/app.ts`: middlewares globales, `RequestContext` de MikroORM y montaje de routers bajo `/api/...`.
- `src/shared/db/orm.ts`: inicialización de MikroORM, `syncSchema()` y `getEm()`.
- `src/shared/middlewares/auth.middleware.ts`: `verifyToken`, `requireAdmin`, `requireOwnerOrAdmin`.

## Convenciones

- Los imports internos en TypeScript usan extensión `.js` (por ejemplo `./sport.entity.js`), aunque el archivo fuente sea `.ts`.
- Usar siempre `getEm()` dentro de los handlers. Nunca guardar el EntityManager global: el middleware `RequestContext.create` lo asocia a cada request.
- Respuestas en formato `{ message, data }`.
- Errores de validación: `400` con `{ message: "Errores de validación", data: string[] }`.
- Entidades con decoradores legacy de MikroORM (`@mikro-orm/decorators/legacy`). Al crear una entidad nueva, compilala a `dist` para que el glob `dist/**/*.entity.js` la detecte en runtime.
- Autenticación por roles `Admin` y `Socio`. Toda ruta protegida usa `verifyToken`; acciones administrativas usan `requireAdmin`; recursos del propio socio usan `requireOwnerOrAdmin`.
- Los endpoints de socio deben exigir su propio `clientId` (`GET /api/fees?clientId=<id>`); sin `clientId`, solo el admin puede listar.
- Montos como números; períodos en formato `YYYY-MM`; validar con `^\d{4}-(0[1-9]|1[0-2])$`.
- No editar `dist/`, `temp/` ni `node_modules/` (son artefactos generados).

## Dominio de cuotas (`fee` y `baseQuota`)

- `BaseQuota` es un historial: cada `POST` crea un registro y la vigente es la más reciente (`GET /api/base-quota/current`).
- `POST /api/fees/generate?period=YYYY-MM` genera la cuota de todos los socios; `POST /api/fees/generate/:clientId?period=...` para uno.
- Cálculo: cuota base vigente + precio vigente del deporte por cada inscripción activa en el período. Una cuota por cliente/período. Se omiten socios con deportes sin precio o con cuota ya existente.
- `Fee.details` guarda el desglose por concepto (`FeeDetail[]`); las cuotas viejas pueden tener `details` en `null`.

## Pagos (`payment`)

- `src/payment/payment.services.ts`: crea la preferencia de Checkout Pro, sincroniza el pago y procesa el webhook.
- `src/payment/payment.routes.ts` monta bajo `/api/payments`:
  - `POST /checkout/:feeId` (JWT): crea la preferencia y devuelve `initPoint`.
  - `POST /sync/:feeId` (JWT): consulta el pago a MercadoPago y actualiza la cuota (fallback del webhook).
  - `POST /webhook` (sin JWT): notificación server-to-server; valida firma si `MP_WEBHOOK_SECRET` está configurado.
- Nunca marcar una cuota como pagada por el redirect: siempre se consulta el pago a MercadoPago y se valida `external_reference`, monto y moneda (`ARS`).
- `Fee` guarda `payment_id`, `payment_status`, `payment_preference_id` y `paid_at`. Al marcar/desmarcar `paid` desde el admin se actualiza `paid_at` automáticamente.

## Pruebas

No hay tests automatizados configurados. La verificación es `npx tsc --noEmit -p tsconfig.json`.
