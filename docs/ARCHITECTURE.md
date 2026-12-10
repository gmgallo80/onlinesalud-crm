# Arquitectura — Opciones de Salud CRM

## Qué es

CRM comercial para la venta de medicina prepaga de Opciones de Salud. Entran leads por WhatsApp, Meta
Ads y el formulario web; el vendedor califica (grupo familiar, ingreso, zona), cotiza contra el
catálogo de prepagas y planes, pide la documentación, envía el alta a la prepaga y registra el
resultado. Base técnica copiada del CRM `crecer`, sin nada inmobiliario.

- **Contacto** = persona (teléfono único por organización). **Oportunidad** (`leads`) = una
  cotización/alta de ese contacto. Un contacto puede tener varias en el tiempo.
- Pipeline fijo con nombres editables: `NEW → CONTACTED → QUOTED → DOCUMENTATION → SUBMITTED → WON / LOST`.
- Datos de salud aparte (`lead_health_notes`), con permiso propio `view_health_data`.

## Decisiones técnicas

| Decisión | Elección | Motivo |
|----------|----------|--------|
| Framework | Next.js 16 App Router + server actions; gate de rutas en `src/proxy.ts` | Un solo deploy Node |
| ORM | **Drizzle** | Tipado fuerte, migraciones SQL claras |
| DB | **PostgreSQL** vía `DATABASE_URL` | Self-hosted |
| Auth | **Auth.js (next-auth v5)** Credentials + JWT httpOnly | Usuarios en Postgres con bcrypt |
| Demo auth | Solo fuera de producción | Ignorado si `NODE_ENV=production` |
| UI CRM | shadcn/ui + Tailwind | Sobrio, desktop-first y usable en mobile |
| IA | `AIProvider` + pipeline de alcance cerrado (`docs/ASSISTANT.md`) | Fail-closed, sin escalamiento a modelos caros |
| WhatsApp | Cloud API oficial + webhook | Mock si faltan credenciales |
| Email | nodemailer por SMTP, modo `mock` por defecto | Plantillas editables, registro en la oportunidad |
| Fechas | `src/lib/datetime.ts` (America/Argentina/Buenos_Aires) | El servidor corre en UTC |

## Estructura de carpetas

```
src/app/           # Rutas (admin, api, legal); la raíz redirige a /admin
src/components/    # UI compartida (admin shell, nav-items, ui/)
src/features/      # Dominio: leads, inbox, opportunities, assistant, reports,
                   #   providers, email, agenda, settings, …
src/services/      # Negocio sin React (ownership, leads-list, tasks, whatsapp-inbound…)
src/integrations/  # whatsapp, ai, email, google-ads, meta-ads, meta CAPI, google-calendar
src/lib/           # auth (permissions, policies, require-auth), env, email, phone, datetime
src/db/            # schema, enums, migrations (0000_init), seed
docs/
```

## Base de datos

Conexión en `src/db/index.ts` (`postgres.js` + pool). Esquema: [`SCHEMA.md`](./SCHEMA.md).

Local: Postgres 16 en Docker (`docker compose up -d`). El puerto publicado depende del `docker-compose.yml` local (en algunas máquinas `5433`; ese cambio no se commitea).

## Auth y autorización

- Login email/password contra `users.password_hash`; sesión JWT. El rol viaja en el token: un cambio de rol se aplica en el próximo login.
- Matriz de capacidades en `src/lib/auth/permissions.ts`; helpers en `src/lib/auth/policies.ts`. **No** escribir `role === …` en páginas, APIs o actions.
- Gates: `requireCapability(policy)` en páginas (redirige a `/admin?error=forbidden`) y `requireCapabilityOrThrow(policy)` en API routes / actions (403). Ocultar un link no es autorización: cada destino valida en el servidor.
- Org y actor siempre desde la sesión/servidor; los ids del cliente se verifican contra la org (anti-IDOR).

### Roles

| Rol | Alcance |
|-----|---------|
| **ADMIN** | Todo, incluido Equipo (`/admin/users`). |
| **MANAGER** | Todo menos Equipo: comercial completo, campañas, settings, asistente IA, integraciones. |
| **CONTACT_MANAGER** ("Manager de Contactos") | Coordinación comercial: ve y gestiona todas las oportunidades, contactos, tareas, agenda e inbox; asigna/reasigna; cambia etapa. **Sin** datos de salud, campañas, Equipo, configuración, asistente IA ni integraciones. |
| **AGENT** (Vendedor) | Solo oportunidades, conversaciones y tareas propias (filtro SQL server-side). Datos de salud solo de las suyas. No ve sin asignar. |

Matriz completa: `src/lib/auth/permissions.ts`.

### Ownership

- `leads.assigned_to_id` (NULL = sin asignar). Leads nuevos entran sin asignar (sin round-robin).
- `leadOwnershipCondition` aplica el filtro de AGENT en listados; `assertCanAccessLead` / `assertCanAccessContact` en acciones puntuales.
- La conversación pertenece al contacto: los roles con `view_all_conversations` (ADMIN, MANAGER, CONTACT_MANAGER) no dependen de `conversations.lead_id`; AGENT solo ve conversaciones de sus leads.
- Historial de asignación en `activities` (`lead_assigned` / `lead_reassigned`).
- Usuarios inactivos: sin login, fuera de los selectores; conservan historial.

## WhatsApp Cloud API

- Webhook `/api/webhooks/whatsapp` (GET verify + POST firmado en live). Persiste **antes** del 200; idempotente por `messages.wa_message_id`.
- Inbound: Contact (org + teléfono) → oportunidad abierta o nueva → Conversation → Message. Nunca revive `NO_LEAD`, `LOST` ni `WON`; la oportunidad nueva entra en `NEW`, sin asignar (`selectInboundLead`).
- Outbound desde Inbox con takeover (`HUMAN_ACTIVE`). Devolver a IA: ADMIN/MANAGER en cualquier conversación; el resto solo en sus propios leads.
- Tareas automáticas del asistente heredan el responsable del lead.
- Docs: [`WHATSAPP_INTEGRATION.md`](./WHATSAPP_INTEGRATION.md), [`ASSISTANT.md`](./ASSISTANT.md).

## Campañas y ads

- Métricas publicitarias (spend/clicks/…) separadas de las comerciales (leads / cotizados / enviados / altas).
- Adapters `GoogleAdsProvider` / `MetaAdsProvider`; sin credenciales → `NOT_CONFIGURED`.
- Ver [`ADS_INTEGRATIONS.md`](./ADS_INTEGRATIONS.md).

## Multi-organización

Entidades con `organization_id`; servicios filtran por la org de la sesión (`getDefaultOrganizationId`). Producción opera con una sola org.

## Deploy

**Siempre manual, por el operador**, desde Git en el panel de Plesk (Node 24 / Passenger, entrypoint `app.js`): backup → extraer actualizaciones → `npm run db:migrate` si hay migración → `npm run build` → Restart App. Runbook: [`DEPLOYMENT.md`](./DEPLOYMENT.md). Health: `GET /api/health`.

## Seguridad Postgres (producción)

- Red privada / firewall; no exponer el puerto a Internet.
- Usuario de aplicación con privilegios mínimos.
- SSL cuando el canal no es privado.
- Backups con `pg_dump` antes de cada migración.
