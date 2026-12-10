# Opciones de Salud CRM

CRM comercial para la venta de **medicina prepaga** de Opciones de Salud: leads de WhatsApp, Meta Ads y
formulario web, pipeline de cotización hasta el alta, catálogo de prepagas y planes, bandeja de
WhatsApp, asistente IA que califica y deriva, emails con plantillas y reportes de conversión.

Base técnica: copia adaptada del CRM `crecer` (sin todo lo inmobiliario).

> **Para continuar el trabajo** (estado, producción, pendientes y prompt para Claude): ver
> [`docs/HANDOFF.md`](docs/HANDOFF.md).

## Stack

- **Next.js** 16 (App Router) + **TypeScript** + Tailwind / shadcn
- **PostgreSQL** + **Drizzle** ORM
- **Auth.js** (Credentials, JWT httpOnly, bcrypt)
- WhatsApp Business Cloud API (`mock` / `live`)
- IA desacoplada (`mock` | `openai`)
- Email por SMTP con **nodemailer** (`mock` / `smtp`)

## Pipeline

**Nuevo → Contactado → Cotizado → Documentación → Enviado a la prepaga → Alta aprobada / Perdido**

Los códigos de etapa son fijos (`NEW, CONTACTED, QUOTED, DOCUMENTATION, SUBMITTED, WON, LOST`); los
**nombres** se editan en Configuración → Etapas. Al pasar a una etapa se registran las fechas
(cotizado, enviado, fecha de alta), se piden el motivo de pérdida o la fecha de alta, y se crea la
tarea de seguimiento que corresponda (ver [`docs/TASK_AUTOMATIONS.md`](docs/TASK_AUTOMATIONS.md)).

## Módulos

| Módulo | Qué hace |
|---|---|
| Inicio | Indicadores del mes, tareas vencidas y de las próximas 24 h, oportunidades abiertas por etapa, embudo |
| Oportunidades | Lista con filtros (etapa, prepaga, fuente, vendedor) y ficha completa |
| Ficha de la oportunidad | Grupo familiar con edades, tipo de ingreso, sueldo bruto, obra social actual, zona, prepaga de interés, cotización (prepaga / plan / valor), fecha de alta, motivo de pérdida, notas, tareas, historial, emails, plantillas de WhatsApp, agenda |
| Preexistencias | Bloque restringido: solo ADMIN, MANAGER y el vendedor de la oportunidad. **Nunca** se envía a la IA ni aparece en listas, exportaciones o plantillas |
| Pipeline | Kanban por etapa |
| Contactos | Resumen, oportunidades, agenda, conversaciones y documentos (DNI, recibos…) |
| Tareas | Manuales, automáticas por etapa y de la IA |
| Bandeja | WhatsApp: conversaciones, toma humana, plantillas, reintentos |
| Asistente IA | Base de conocimiento, calificación (edades, ingreso, zona, prepaga), derivación, simulador, límites de costo. **Atención automática apagada por defecto** |
| Reportes | Embudo, conversión por vendedor / prepaga / fuente o campaña, altas del mes, tiempo por etapa, motivos de pérdida; exportación CSV |
| Campañas | Meta Ads / Google Ads + UTMs, cruce con oportunidades cotizadas, enviadas y altas |
| Agenda | Reuniones, llamadas y videollamadas; Google Calendar opcional |
| Configuración | Prepagas y planes, plantillas de email, nombres de etapas, WhatsApp, email, IA, tracking |

## Documentación

| Doc | Contenido |
|---|---|
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deploy en Plesk |
| [`docs/WHATSAPP_INTEGRATION.md`](docs/WHATSAPP_INTEGRATION.md) | Meta Cloud API, webhook |
| [`docs/WHATSAPP_TEMPLATES.md`](docs/WHATSAPP_TEMPLATES.md) | Las 4 plantillas: nombres, variables, textos sugeridos |
| [`docs/EMAIL.md`](docs/EMAIL.md) | SMTP, plantillas y variables |
| [`docs/ASSISTANT.md`](docs/ASSISTANT.md) | Asistente IA y base de conocimiento |
| [`docs/assistant-knowledge-preview.md`](docs/assistant-knowledge-preview.md) | Prueba de la base con el modelo real |
| [`docs/ADS_INTEGRATIONS.md`](docs/ADS_INTEGRATIONS.md) | Google / Meta Ads |
| [`docs/google-calendar-setup.md`](docs/google-calendar-setup.md) | Agenda con Google Calendar (opcional) |
| [`docs/TASK_AUTOMATIONS.md`](docs/TASK_AUTOMATIONS.md) | Tareas automáticas |
| [`docs/SCHEMA.md`](docs/SCHEMA.md) | Base de datos |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Arquitectura |

## Arranque local

```bash
docker compose up -d
cp .env.example .env.local
npm install
npm run db:migrate
npm run db:seed          # solo desarrollo — NO en producción
npm run dev
```

- CRM: http://localhost:3000/login (la raíz redirige a `/admin`)
- Health: http://localhost:3000/api/health

### Usuarios demo (solo seed local)

Contraseña de todos: `OnlineSaludDemo2026!`

| Email | Rol |
|---|---|
| `admin@onlinesalud.demo` | ADMIN |
| `manager@onlinesalud.demo` | MANAGER |
| `agente@onlinesalud.demo` | AGENT (Vendedor) |
| `agente2@onlinesalud.demo` | AGENT (Vendedor) |
| `contactos@onlinesalud.demo` | CONTACT_MANAGER |

El seed carga el catálogo de prepagas y planes, las plantillas de email y 20 oportunidades de
ejemplo. `DEMO_AUTH_ENABLED` se **ignora** si `NODE_ENV=production`.

## Base de conocimiento del asistente

Sale del contenido de la intranet (`gmgallo80/onlinesalud`, carpeta `content/`): FAQ, prepagas,
documentación y aportes. Quedan afuera cotizadores, promociones, comisiones, aumentos, precios,
patologías, DDJJ y todo lo interno.

```bash
npm run kb:snapshot -- --from ../onlinesalud/content   # regenera kb/intranet-snapshot.json
npm run kb:import                                       # dry-run: muestra qué cargaría
npm run kb:import -- --execute                          # carga como BORRADOR
npm run kb:import -- --execute --only-policies          # solo las políticas base del asistente
```

Los documentos entran como **borrador**: alguien de Opciones de Salud los revisa y activa en
Asistente IA → Base de conocimiento.

## Scripts

| Script | Uso |
|---|---|
| `npm run dev` | Desarrollo |
| `npm run build` / `start` | Producción |
| `npm run lint` / `typecheck` / `test` | Calidad |
| `npm run db:migrate` | Aplicar migraciones |
| `npm run db:seed` | Datos demo (**solo dev**) |
| `npm run kb:snapshot` / `kb:import` | Base de conocimiento |
| `npm run jobs:worker` | Cola del asistente (cron en Plesk) |
| `npm run calendar:sync` | Sincronización de Google Calendar (cron, opcional) |

## Producción

Ver **[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)**.

```bash
git clone git@github.com:gmgallo80/onlinesalud-crm.git
cd onlinesalud-crm
npm ci
cp .env.example .env   # completar secretos
npm run db:migrate
npm run build
npm start
```

**No** ejecutar `db:seed` en producción. Después del primer deploy: crear el usuario ADMIN, cargar
o revisar el catálogo de prepagas y las plantillas de email, e importar la base de conocimiento.

## Roles

- **ADMIN** — total (equipo, catálogo, configuración, campañas).
- **MANAGER** — todas las oportunidades, asignación, bandeja, reportes, datos de salud.
- **CONTACT_MANAGER** — coordina contactos, oportunidades y agenda; **no** ve datos de salud.
- **AGENT (Vendedor)** — solo sus oportunidades, conversaciones y tareas; datos de salud solo de las suyas.

## WhatsApp rápido

- Bandeja: `/admin/inbox`
- Webhook: `/api/webhooks/whatsapp`
- Simulación DEV (bloqueada en producción): `POST /api/dev/whatsapp/simulate`
- Formulario web → `POST /api/leads/public` (`firstName`, `lastName`, `phone`, `email`, `ages[]`,
  `incomeType`, `zone`, `provider`, `timeline`, `consent: true`, UTMs)
