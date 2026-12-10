# Handoff — estado del proyecto y cómo continuar

Última actualización: 05/12/2026. Este archivo resume todo lo hecho hasta ahora para poder seguir
desde otra PC (o con otro asistente) sin perder contexto. **No contiene secretos**: el repo es
público, las claves viven solo en Plesk.

## Qué es

> **Marca:** desde el 05/12/2026 el CRM usa la marca **Opciones de Salud** (igual que la intranet): logo
> "ON" en bloque verde azulado + "BROKER", en pantallas, IA, mails y plantillas de WhatsApp. El slug
> de la organización sigue siendo `onlinesalud` y el dominio no cambió.

CRM para la venta de medicina prepaga de **Opciones de Salud**, construido a partir del CRM `crecer`
(`gmgallo80/crecer`) sacando todo lo inmobiliario. Ver [`README.md`](../README.md) y
[`ARCHITECTURE.md`](./ARCHITECTURE.md).

- Stack: Next.js 16 (App Router, **versión con cambios grandes**: leer `node_modules/next/dist/docs/`
  antes de tocar APIs de Next — ver `AGENTS.md`), TypeScript, Tailwind/shadcn, PostgreSQL 16 +
  Drizzle, Auth.js Credentials, nodemailer, WhatsApp Cloud API, IA `mock` | `openai`.
- Repo: `gmgallo80/onlinesalud-crm`, rama `main`.
- Contenido de la base de conocimiento: sale de la intranet (`gmgallo80/onlinesalud`, carpeta
  `content/`) → `kb/intranet-snapshot.json` (`npm run kb:snapshot`).

## Decisiones de producto

- **Pipeline:** Nuevo → Contactado → Cotizado → Documentación → Enviado a la prepaga → Alta aprobada
  (WON) / Perdido (LOST). Códigos fijos, nombres editables en Configuración → Etapas.
- **Oportunidad:** grupo familiar y edades, tipo de ingreso (dependencia/derivación de aportes,
  monotributo, autónomo, particular, doméstico), sueldo bruto, obra social actual, zona, prepaga y
  plan cotizados, valor, fecha de alta, motivo de pérdida.
- **Preexistencias:** dato de salud, acceso restringido (ADMIN, MANAGER y vendedor asignado;
  CONTACT_MANAGER no). **Nunca** se mandan a la IA.
- **Prepagas:** catálogo editable (Medifé, Prevención Salud, Hospital Británico, Hominis, Avalian,
  Contigo, Premedic, SanCor Salud, Cristal Salud + RAS) con planes.
- **IA:** atiende WhatsApp, pide 4 datos (edades, ingreso, zona, prepaga) y deriva a un vendedor.
  Atención automática **apagada** por defecto. KB importada como **borrador**.
- **Mails:** SMTP con plantillas editables; en `mock` hasta tener SMTP. SMTP mal configurado falla
  a la vista.
- **WhatsApp:** plantillas en [`WHATSAPP_TEMPLATES.md`](./WHATSAPP_TEMPLATES.md); cada una se
  habilita con `..._APPROVED=true` cuando Meta la apruebe.
- Tareas automáticas al entrar a Cotizado / Documentación / Enviado / Alta
  ([`TASK_AUTOMATIONS.md`](./TASK_AUTOMATIONS.md)).
- Formulario web: `POST /api/leads/public`.
- **Ventas y comisiones** (05/12/2026, inspirado en Afilia): cada oportunidad que pasa a Alta aprobada
  crea su venta (`/admin/ventas`): cuotas, vigencia, N° de afiliado, 1ra cuota, comisión (% del vendedor
  o general, editable por venta; Configuración → Comisiones), cobro y período, liquidación. Si la
  oportunidad sale de Alta, la venta queda Anulada.
- **Datos del titular y pagador** en la oportunidad; peso/altura/IMC/FUM con las preexistencias
  (restringido). Comentario al administrador.
- **Inactividad y Archivados**: Contactado/Cotizado sin movimiento → Perdido "No respondió"
  (columna Nunca respondieron); Perdidos → Archivados después de N días (Configuración → Reglas de
  inactividad). Se aplica al abrir tablero/listas (cada 10 min). `/admin/archivados` reactiva.
- **Tablero**: columnas Nunca respondieron y Descartados, marcas NUEVO / Respondió / Interesado /
  cápitas / sin plan / próxima acción, filtros (vendedor, fuente, situación, residencia, cápitas,
  fecha, acción), export CSV, refresco cada 30 s con aviso sonoro opcional.
- **Inicio del día**: en el tablero, para hoy, atrasadas, cierres del mes, abiertas sin acción y mensajes.
- **Reportes → Operación**: tiempo de gestión, descartes por motivo y vendedor, liquidación,
  actividad de conexión (heartbeat `/api/admin/presence`).
- **Fuentes de prospectos**: webhook por fuente con clave (`docs/LEAD_SOURCES.md`).
- **Buscador global** (Ctrl/⌘ K) de contactos y oportunidades.
- **Automatización** (`/admin/automatizacion`, ADMIN/MANAGER; migración `0003_automation`): reglas
  "cuando → entonces" (oportunidad nueva / pasa a etapa / etiqueta agregada / N días sin movimiento →
  crear tarea, agregar o quitar etiqueta, email o plantilla de WhatsApp), con sugerencias e historial;
  **campañas por etiquetas** (alguna/todas, excluir) por tareas, email o WhatsApp, máx. 500 contactos,
  resultado por contacto. Las etiquetas que agrega una regla no disparan otras reglas.
- **Archivados** (antes "Cementerio"): `/admin/archivados`.
- **Modo claro / oscuro**: botón en el encabezado (claro → oscuro → sistema), guardado en el navegador
  (`next-themes`). Los colores claros de Tailwind se remapean en oscuro con el bloque generado por
  `scripts/gen-dark-theme.py` al final de `globals.css`; si se usan colores nuevos, regenerarlo.
- **Etiquetas de contactos:** grupos y etiquetas en Configuración → Etiquetas (ADMIN/MANAGER);
  cualquier usuario con acceso al contacto y permiso comercial las asigna desde la ficha; filtro
  por etiqueta en Contactos. Migración `0001_contact_tags_onbroker` (también renombra a Opciones de Salud
  la organización, plantillas de mail y borradores de la KB).

## Dominio (desde 07/12/2026)

Todo vive en **opcionesdesalud.com.ar** (Plesk, mismo servidor):

| Dirección | Qué es |
|---|---|
| `/` | Web pública con formulario de cotización (repo `gmgallo80/onlinesalud`, carpeta `web/`) |
| `/intranet` | Intranet (mismo repo, `content/`) |
| `/crm` | Este CRM: Next.js con `basePath: "/crm"` (`src/lib/base-path.ts`) |

El CRM sigue corriendo como app Node en `crm-onlinesalud.gerardomgallo.com`; nginx de
opcionesdesalud.com.ar le pasa `/crm` (directivas en `deploy/nginx-crm.conf` del repo de la intranet).
Variables: `NEXT_PUBLIC_APP_URL=https://opcionesdesalud.com.ar/crm`,
`AUTH_URL=https://opcionesdesalud.com.ar/crm/api/auth`. La dirección vieja redirige a la nueva.

Con `basePath`, `next/link`, el router, `redirect()` y las server actions ya agregan `/crm`; los `<a>`,
`<form action>`, `fetch()`, encabezados `Location` y `next/image` usan `withBase()`.

## Producción (Plesk) — funcionando

| | |
|---|---|
| URL | https://opcionesdesalud.com.ar/crm (app en crm-onlinesalud.gerardomgallo.com) |
| Servidor | Plesk Obsidian 18.0.82 en `srv1431382.hstgr.cloud` (AlmaLinux 9, IP 187.124.68.30) |
| DNS | registro A `crm-onlinesalud` en Hostinger hPanel (dominio gerardomgallo.com) |
| SSL | Let's Encrypt, redirección http→https |
| App path | `/var/www/vhosts/gerardomgallo.com/crm-onlinesalud.gerardomgallo.com` |
| Document root | `…/public` |
| Node | 24, Passenger, archivo de arranque `app.js`, modo production |
| Git | Plesk Git con URL HTTPS del repo, deploy **manual** |
| Base | PostgreSQL 16, base `onlinesalud_crm`, usuario `onlinesalud_crm_1` |
| ADMIN | `info@gerardomgallo.com` |
| Health | `GET /crm/api/health` → `{"status":"ok", … "database":"ok"}` |

Setup inicial ya corrido (28/11/2026): migración `0000_init` aplicada, organización `onlinesalud`,
catálogo de prepagas y plantillas de mail, usuario ADMIN, KB (8 categorías, 148 documentos en
borrador).

Variables en Plesk (Node.js → variables): `NEXT_PUBLIC_APP_URL`, `AUTH_URL`,
`NEXT_PUBLIC_ORG_SLUG=onlinesalud`, `DEMO_AUTH_ENABLED=false`, `WHATSAPP_MODE=mock`,
`EMAIL_MODE=mock`, `AI_PROVIDER=mock`, `AI_MODEL=gpt-5-nano`,
`GOOGLE_CALENDAR_ALLOWED_DOMAIN=onlinesalud.com.ar`, `NEXT_TELEMETRY_DISABLED=1`, `ADMIN_EMAIL`,
`ADMIN_NAME`, `DATABASE_URL`, `AUTH_SECRET`. Lista completa en [`.env.example`](../.env.example).

### Particularidades de este Plesk (aprendidas en el deploy)

- La consola **"Run Node.js commands"** corre npm pero **no** pasa las variables del panel. Sirve
  para `npm install` y `npm run build`, no para migrar.
- El usuario de PostgreSQL que crea Plesk **no puede** `CREATE SCHEMA` → drizzle-kit migrate falla
  (42501). Por eso `npm run db:migrate` usa `scripts/migrate.ts` (migrador propio, journal en
  `public.__drizzle_migrations`).
- Para correr migración + admin + KB sin SSH: variable `RUN_SETUP_ON_START=true` → Restart App →
  abrir `/api/health` → leer `.setup-last.log` en el Administrador de archivos → **sacar** la
  variable y Restart App.
- Plesk Git con URL SSH pide deploy key; se usa HTTPS (repo público).
- `package-lock.json` no está refrescado: en el servidor se usa `npm install --include=dev`, no
  `npm ci`.

### Cómo actualizar producción

1. Push a `main`.
2. Plesk → Git → **Pull now** → **Deploy now**.
3. Plesk → Node.js → consola: `install --include=dev --no-audit --no-fund` (si cambiaron
   dependencias) y `run build`.
4. Si hay migración nueva: `RUN_SETUP_ON_START=true` + Restart App + revisar `.setup-last.log` +
   sacar la variable (el setup es re-ejecutable y no pisa datos).
5. **Restart App** y abrir `/api/health`.

Detalle completo: [`DEPLOYMENT.md`](./DEPLOYMENT.md).

## Verificaciones

En el servidor: `npm install` (530 paquetes), `npm test` → 469 pasan, 129 saltados (tests que
necesitan base), `npm run build` OK. `npm run typecheck` solo marca `LayoutProps`/`PageProps`, que
se generan con el build.

## Pendientes

Seguridad (Gerardo):
1. Cambiar la clave de la base (se compartió en un chat) y actualizar `DATABASE_URL`.
2. Generar un `AUTH_SECRET` fuerte (`openssl rand -base64 32`).
3. Mover `DATABASE_URL` y `AUTH_SECRET` a **Secrets** en Plesk (hoy son variables visibles).
4. Entrar con el ADMIN y cambiar su contraseña.

Producto / integraciones:
5. Revisar y activar los documentos de la KB (Asistente IA → Base de conocimiento).
6. Crear vendedores (Equipo) y probar una oportunidad de punta a punta.
7. WhatsApp Cloud API (Meta): webhook `https://crm-onlinesalud.gerardomgallo.com/api/webhooks/whatsapp`,
   variables `WHATSAPP_*`, `WHATSAPP_MODE=live`, alta de plantillas.
8. SMTP (`EMAIL_MODE=smtp`, `SMTP_*`, `EMAIL_FROM`).
9. OpenAI (`AI_PROVIDER=openai`, `OPENAI_API_KEY`), luego activar la atención automática.
10. Meta Ads ([`ADS_INTEGRATIONS.md`](./ADS_INTEGRATIONS.md)).

Técnico:
11. Refrescar y commitear `package-lock.json` (`npm install` con red) para poder usar `npm ci`.
12. Revisión visual de pantallas en producción.

## Desarrollo local en otra PC

```bash
git clone https://github.com/gmgallo80/onlinesalud-crm.git
cd onlinesalud-crm
cp .env.example .env.local          # completar DATABASE_URL local y AUTH_SECRET
npm install
npm run db:migrate
npm run db:seed                     # solo local: crea datos y usuarios demo
npm run dev
npm run typecheck && npm test && npm run build
```

## Prompt para continuar con Claude

Copiar y pegar en un chat nuevo (Claude Code o claude.ai con el repo conectado):

```text
Estoy trabajando en el CRM de Opciones de Salud (venta de medicina prepaga), repo
github.com/gmgallo80/onlinesalud-crm, rama main. Antes de hacer nada:
1. Leé docs/HANDOFF.md (estado completo, decisiones, producción y pendientes),
   AGENTS.md (Next.js 16 con cambios: consultar node_modules/next/dist/docs/ antes de
   escribir código) y docs/DEPLOYMENT.md.
2. Está en producción en https://crm-onlinesalud.gerardomgallo.com (Plesk, Node 24,
   PostgreSQL 16). Respetá las particularidades de ese Plesk descritas en HANDOFF.md
   (la consola de Node no pasa variables; migraciones con scripts/migrate.ts o
   RUN_SETUP_ON_START).
3. Nunca escribas claves en el repo ni en campos: las cargo yo en Plesk.
4. Antes de entregar cambios corré npm run typecheck, npm test y npm run build.

Lo que quiero hacer ahora: <describir la tarea; ver la lista de Pendientes en HANDOFF.md>
```
