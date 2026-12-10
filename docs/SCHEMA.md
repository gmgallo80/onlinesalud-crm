# Base de datos — Opciones de Salud CRM

PostgreSQL + Drizzle. Fuente de verdad: `src/db/schema.ts`, `src/db/contact-records.ts`,
`src/db/agenda.ts`; enums en `src/db/enums.ts`. Migración inicial: `src/db/migrations/0000_init.sql`
(37 tablas, 28 enums), generada desde el schema y probada contra PostgreSQL 16.

Todas las tablas de negocio tienen `organization_id` y los servicios filtran por la organización
de la sesión. Producción opera con una sola organización (`onlinesalud`).

## Comercial

| Tabla | Qué guarda |
|---|---|
| `organizations` | Tenant. |
| `users` | Equipo: rol `ADMIN` / `MANAGER` / `CONTACT_MANAGER` / `AGENT` (Vendedor), bcrypt. |
| `contacts` | Persona (teléfono único por organización, email normalizado). |
| `contact_documents` | Archivos del contacto (DNI, recibo de sueldo, etc.; máx. 5 MB). |
| `contact_tag_groups` | Grupos de etiquetas (color, orden, "opción única" = una etiqueta por contacto). |
| `contact_tags` | Etiquetas de un grupo (color propio o el del grupo; desactivables). |
| `contact_tag_assignments` | Etiquetas de cada contacto (PK contacto + etiqueta). |
| `sales` | Una venta por oportunidad ganada: contrato, cuotas, comisión, cobro y liquidación. |
| `user_activity_days` | Actividad de conexión por usuario y día (primera, última, minutos activos). |
| `leads` | **Oportunidad** de un contacto. Ver abajo. |
| `lead_health_notes` | Preexistencias / notas de salud, **una por oportunidad**. Acceso restringido (`view_health_data`); nunca se lee para la IA, listas ni exportaciones. |
| `health_providers` / `health_plans` | Catálogo editable de prepagas y planes (slug único por organización, nombre de plan único por prepaga). |
| `pipeline_history` | Cada cambio de etapa (de → a, quién, comentario de pérdida). Base del tiempo por etapa. |
| `tasks` | Tareas (`source`: `MANUAL`, `AUTOMATION`, `AI`). |
| `notes`, `activities` | Notas internas e historial (asignaciones, emails, cambios de etapa, datos de salud actualizados — sin contenido). |
| `email_templates` / `email_messages` | Plantillas editables y cada email enviado / simulado / fallido. |
| `settings` | Clave-valor por organización (p. ej. `pipeline_stage_labels`, configuración del asistente). |

### `leads` (oportunidad)

| Grupo | Columnas |
|---|---|
| Etapa | `stage` (`NEW, CONTACTED, QUOTED, DOCUMENTATION, SUBMITTED, WON, LOST`), `lost_reason`, `lost_comment`, `commercial_classification` (`LEAD` / `NO_LEAD`) + `no_lead_reason` |
| Grupo familiar | `family_group` jsonb `[{relation: TITULAR\|CONYUGE\|HIJO\|OTRO, age, name?}]` |
| Ingreso | `income_type` (`RELACION_DEPENDENCIA, MONOTRIBUTO, AUTONOMO, PARTICULAR, SERVICIO_DOMESTICO`), `gross_salary` numeric(14,2), `current_coverage` (obra social actual) |
| Zona | `zone` |
| Interés y cotización | `interested_provider_id`, `quoted_provider_id`, `quoted_plan_id`, `quoted_amount` numeric(14,2), `quoted_at` |
| Alta | `submitted_at` (enviado a la prepaga), `enrollment_date` (fecha de alta, date) |
| Comercial | `assigned_to_id` (NULL = sin asignar), `source`, `campaign_id`, `timeline`, `score` / `score_band` / `score_breakdown`, `last_contact_at` |

`quoted_at` y `submitted_at` se fijan la primera vez que la oportunidad llega a esa etapa;
`enrollment_date` al pasar a Alta aprobada (fecha elegida o la de hoy en Buenos Aires).

## WhatsApp y asistente

| Tabla | Qué guarda |
|---|---|
| `conversations` | Una por contacto: modo (`AI_ACTIVE`, `HUMAN_ACTIVE`, `PAUSED`), ventana de 24 h, `needs_human`, `awaiting_field` (dato que la IA está pidiendo). |
| `messages` | Entrantes y salientes; idempotencia por `wa_message_id`. |
| `conversation_summaries` | Resumen y datos extraídos por la IA (edades, ingreso, zona, prepaga). Nunca datos de salud. |
| `knowledge_categories`, `knowledge_documents`, `knowledge_document_versions` | Base de conocimiento (`DRAFT` / `ACTIVE` / `ARCHIVED`, versionada). |
| `assistant_runs`, `assistant_suggestions`, `ai_model_pricing`, `background_jobs` | Auditoría y costo de cada corrida, sugerencias para el vendedor, tarifas, cola. |

## Marketing

`campaigns`, `campaign_daily_metrics`, `campaign_ad_sets`, `campaign_ads`, `ad_sync_states`,
`attributions` (primer y último toque con UTMs, gclid, fbclid), `tracking_sessions`,
`tracking_events` (`quote_sent`, `documentation_requested`, `submitted_to_provider`, `sale_won`, …).

## Agenda

`appointments` (tipo `MEETING` / `CALL` / `VIDEO_CALL`), `appointment_calendar_events`,
`google_calendar_connections`, `google_oauth_states`.

## Índices a mano

`activities_appointment_idx` (expresión sobre `metadata->>'appointmentId'`) está escrito a mano al
final de `0000_init.sql` porque el schema de Drizzle no lo puede describir.

### Agregados en `0002_sales_operations`

- `leads`: datos del titular y del pagador (`holder_*`, `payer_*`), `admin_comment`, `responded`,
  `interested`, `first_opened_at` (sin abrir = NUEVO), `first_action_at` (tiempo de gestión),
  `archived_at` / `archived_reason` (archivados).
- `lead_health_notes`: `weight_kg`, `height_cm`, `last_menstruation_date` (dato de salud, restringido).
- `users.commission_pct`: % de comisión propio del vendedor.
- Settings: `commission_settings`, `inactivity_rules`, `lead_sources`.

### Agregados en `0003_automation`

- `automation_rules` (disparador + acción en JSON), `automation_executions` (historial; evita repetir
  "oportunidad nueva" y "días sin movimiento" para la misma oportunidad).
- `outreach_campaigns` / `outreach_recipients`: campañas por etiquetas y el resultado por contacto
  (distintas de `campaigns`, que son las de Meta/Google Ads).
