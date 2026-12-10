# WhatsApp Integration — Opciones de Salud CRM

WhatsApp es un canal **nativo** del CRM vía **Meta WhatsApp Business Platform / Cloud API**.

No se usa WhatsApp Web, scraping, Puppeteer ni sesiones QR para el Inbox.

---

## Arquitectura

```
Cliente WhatsApp
  → Meta Cloud API webhook (GET verify / POST events)
  → /api/webhooks/whatsapp
  → firma X-Hub-Signature-256 (live)
  → resolveOrganizationForWhatsApp(phone_number_id)
  → processWhatsAppInbound
      → Contact (normalizePhone E.164 AR)
      → Lead (source WHATSAPP, assignedToId null si nuevo)
      → Conversation + Message (idempotent wa_message_id)
      → AI opcional (fuera de horario + AI_ACTIVE)
  → Inbox /admin/inbox
  → Agente responde (sendInboxMessage)
  → getWhatsAppClient().sendText | sendTemplate
  → Graph API /{PHONE_NUMBER_ID}/messages
```

**Source of truth de acceso:** `leads.assigned_to_id`.  
La conversación hereda visibilidad del lead (`canViewConversation`).

---

## Variables de entorno

| Variable | Uso |
|----------|-----|
| `WHATSAPP_MODE` | `mock` (default) \| `live` — **no pasar a live hasta E2E verificado** |
| `WHATSAPP_PHONE_NUMBER_ID` | Phone Number ID de Meta |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | WABA ID |
| `WHATSAPP_ACCESS_TOKEN` | Token permanente / system user (nunca al browser) |
| `WHATSAPP_VERIFY_TOKEN` | Token de verificación webhook (mismo valor en Meta) |
| `META_APP_SECRET` | App Secret — firma `X-Hub-Signature-256` (obligatorio en live). **Nombre canónico.** |
| `WHATSAPP_GRAPH_API_VERSION` | default `v21.0` |

Nunca commitear tokens, App Secret, PIN ni Verify Token reales.

Webhook ACK: el POST **siempre espera** `processWhatsAppInbound` antes de responder 200 (fiable en Plesk/Passenger). Errores de persistencia → 500 para que Meta reintente (idempotente por `wa_message_id`).

Estado de integración (`resolveWhatsAppIntegrationStatus`):

- `MOCK` — desarrollo sin Meta
- `NOT_CONFIGURED` — live sin phone id / token
- `ERROR` — live sin app secret
- `CONNECTED` — listo para Cloud API

---

## Webhook

**Callback URL (producción):**

`https://crm.onlinesalud.com.ar/api/webhooks/whatsapp`

(Confirmá que `NEXT_PUBLIC_APP_URL` / reverse proxy apuntan a ese host.)

| Método | Comportamiento |
|--------|----------------|
| **GET** | `hub.mode=subscribe` + `hub.verify_token` == `WHATSAPP_VERIFY_TOKEN` → responde `hub.challenge` (text/plain). Si no: 403. |
| **POST** | Lee **raw body** → valida firma en live → parse → org por `phone_number_id` → procesa inbound. |

- Ruta pública (sin Auth.js): `/api/webhooks/*`
- Firma: HMAC-SHA256 (`sha256=` + hex) con App Secret sobre el body crudo
- Idempotencia: índice único parcial `messages.wa_message_id`
- Statuses: `sent` / `delivered` / `read` / `failed` (monotónicos; FAILED siempre aplica)
- ACK solo después de persistir (o skip determinista); fallo interno → 500
- Número desconocido: ACK 200 con `skipped: UNKNOWN_PHONE_NUMBER` (no escribe en otra org)

### Multi-org (mínimo)

1. `phone_number_id` == `WHATSAPP_PHONE_NUMBER_ID` → org `NEXT_PUBLIC_ORG_SLUG`
2. `settings` key `whatsapp` con `{ "phoneNumberId": "..." }` por organización
3. Sin match → no asignar

---

## Outbound

- `sendText` — sesión abierta (ventana 24h)
- `sendTemplate` — fuera de 24h en live (requiere template **aprobado** en Meta)
- Provider message id se guarda en `messages.wa_message_id`
- Fallos → `status=FAILED` + metadata de error sanitizada (sin secretos)

**Plantillas:** cuatro (primer contacto, cotización, documentación, seguimiento), cada una habilitada con `WHATSAPP_TPL_<CLAVE>_APPROVED=true`. Nombres, variables y textos sugeridos: [`WHATSAPP_TEMPLATES.md`](./WHATSAPP_TEMPLATES.md). Catálogo en `src/integrations/whatsapp/templates.ts`.

---

## Ventana de 24h

`conversations.last_customer_message_at` (timestamp del evento Meta cuando está disponible).

- Dentro: texto libre
- Fuera + `live`: bloquea texto libre; exige template
- `mock`: texto libre permitido para desarrollo

---

## Lead → Bandeja

`/admin/leads/<id>/whatsapp` → `ensureWhatsAppConversationForLead` → `/admin/inbox?conversation=<id>`

No abre wa.me como flujo primario.

---

## Setup Meta (manual)

1. App Meta Developers + producto WhatsApp + WABA + número registrado.
2. Configurar en servidor (Plesk / env): phone number id, WABA id, access token, app secret, verify token.
3. Webhook callback + verify token + suscribir `messages`.
4. Probar GET challenge y un mensaje de prueba **con la app aún en modo desarrollo** si aplica.
5. Publicar la app en Meta cuando haga falta recibir tráfico de producción (paso **manual** en Developers — no se hace desde código).
6. Solo entonces: `WHATSAPP_MODE=live` + redeploy.

### Prueba E2E sin `live`

```bash
curl -X POST http://localhost:3000/api/dev/whatsapp/simulate \
  -H "Content-Type: application/json" \
  -d "{\"from\":\"5491199887766\",\"text\":\"Hola, quiero tasar mi depto en Palermo\"}"
```

O POST al webhook en mock con payload Cloud API (firma opcional si no hay secret+header).

---

## Plesk / servidor

Configurar variables de entorno de la app (nunca en el repo):

- `WHATSAPP_MODE=mock` hasta go-live
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_BUSINESS_ACCOUNT_ID`
- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_VERIFY_TOKEN`
- `META_APP_SECRET`
- `WHATSAPP_GRAPH_API_VERSION=v21.0`
- `NEXT_PUBLIC_APP_URL=https://crm.onlinesalud.com.ar`

Asegurar HTTPS y que `/api/webhooks/whatsapp` no requiera auth básica del panel.

---

## Limitaciones actuales

- Sin descarga de media desde Graph (placeholders en Inbox: `[Imagen recibida]`, etc.).
- Templates: `sendTemplate` implementado; sin UI de gestión / sync Meta.
- Rate limit in-memory por instancia.
- App Meta sin publicar: Meta puede limitar webhooks a testers — documentado arriba.
- Migration: **ninguna nueva** en esta integración (schema ya tenía `wa_message_id`, statuses, metadata).
