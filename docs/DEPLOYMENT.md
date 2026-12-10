# Deploy — Opciones de Salud CRM (Plesk)

El deploy es **manual**, desde Git en el panel de Plesk, igual que el CRM de crecer: Node 24 con
Passenger, entrypoint `app.js`. Ningún paso imprime secretos.

Datos a completar cuando estén definidos:

| Dato | Valor |
|---|---|
| Subdominio | `<subdominio>` (p. ej. `crm.onlinesalud.com.ar`) |
| App path | `/var/www/vhosts/<dominio>/<subdominio>` |
| Usuario del sitio | `<usuario-del-sitio>` (grupo `psacln`) |
| Node | 24 (`/opt/plesk/node/24/bin`) |
| Repo / rama | `https://github.com/gmgallo80/onlinesalud-crm.git` / `main` |
| Backups | `/var/backups/onlinesalud-crm/pre_<etiqueta>_<fecha ISO UTC>/` |

## Antes del primer deploy (una vez, en una máquina con npm)

El repo se armó en un entorno sin acceso a npm, así que hay que hacer esto **una vez** y commitear:

```bash
npm install            # actualiza package-lock.json (agrega nodemailer, quita pdf-lib/qrcode)
npm run typecheck
npm test
npm run build
git add package-lock.json && git commit -m "chore: refresh lockfile" && git push
```

Sin ese paso `npm ci` falla en el servidor porque el lockfile no coincide con `package.json`.

La migración inicial `src/db/migrations/0000_init.sql` se generó desde el schema de Drizzle y se
probó contra PostgreSQL 16. No hay snapshot de drizzle-kit (como en crecer, las migraciones
siguientes se escriben a mano); si se prefiere usar `drizzle-kit generate` para las próximas,
correr una vez `npx drizzle-kit generate` **antes del primer deploy**, revisar que no produzca
diferencias de fondo, y commitear el snapshot que genere.

## Primer deploy

### 1. Base de datos

En Plesk → Bases de datos: crear una base PostgreSQL (`onlinesalud_crm`) y un usuario propio, con
privilegios solo sobre esa base. Armar la URL:
`postgresql://USUARIO:CLAVE@localhost:5432/onlinesalud_crm`.

### 2. Sitio y Node

Plesk → Sitios web y dominios → **Agregar subdominio** → `<subdominio>`, con certificado
Let's Encrypt. En **Node.js**:

| Campo | Valor |
|---|---|
| Node.js version | 24 |
| Application mode | `production` |
| Application root | carpeta del repo (donde está `package.json`) |
| Application startup file | `app.js` |

### 3. Variables de entorno (Plesk → Node.js → variables, o `.env` con permisos 600)

**Obligatorias**

```
NODE_ENV=production
DATABASE_URL=postgresql://...
AUTH_SECRET=                        # openssl rand -base64 32
AUTH_URL=https://<subdominio>
NEXT_PUBLIC_APP_URL=https://<subdominio>
NEXT_PUBLIC_ORG_SLUG=onlinesalud
NEXT_PUBLIC_LEGAL_EMAIL=            # casilla para privacidad / baja de datos
DEMO_AUTH_ENABLED=false
WHATSAPP_MODE=mock                  # hasta conectar Meta
EMAIL_MODE=mock                     # hasta configurar SMTP
AI_PROVIDER=mock                    # hasta cargar OPENAI_API_KEY
```

**Después, cuando estén las credenciales** (ver `.env.example`):
WhatsApp (`WHATSAPP_*`, `META_APP_SECRET`, plantillas `WHATSAPP_TPL_*` —
[`WHATSAPP_TEMPLATES.md`](./WHATSAPP_TEMPLATES.md)), SMTP (`EMAIL_MODE=smtp`, `SMTP_*`,
`EMAIL_FROM` — [`EMAIL.md`](./EMAIL.md)), OpenAI (`AI_PROVIDER=openai`, `OPENAI_API_KEY`,
`AI_MODEL`), Meta Ads / Pixel, Google Calendar (opcional).

No dejar un `.env.local` en el servidor: en desarrollo pisa a `.env` y apunta a localhost.

### 4. Código

Plesk → Git → agregar el repositorio `gmgallo80/onlinesalud-crm`, rama `main`, implementación
hacia el app path. Después, como usuario del sitio:

```bash
SITE=/var/www/vhosts/<dominio>/<subdominio>
SITE_USER=<usuario-del-sitio>
sudo -u "$SITE_USER" -H bash -lc "export PATH=/opt/plesk/node/24/bin:\$PATH; cd '$SITE' && npm ci"
```

### 5. Migración y datos iniciales

`npm run db:migrate` corre `scripts/migrate.ts` (migrador propio: no ejecuta `CREATE SCHEMA`, porque
los usuarios de PostgreSQL que crea Plesk no tienen ese permiso; registra en
`public.__drizzle_migrations`). **No** ve las variables del panel desde una sesión SSH: pasar
`DATABASE_URL` por stdin, sin mostrarla.

**Sin SSH** (como se hizo en producción): en Plesk → Node.js → variables, poner
`RUN_SETUP_ON_START=true` (y `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`), Restart App y abrir
`/api/health`. `app.js` corre migración + admin + KB antes de arrancar y deja el resultado en
`.setup-last.log` (se ve desde el Administrador de archivos). Después **sacar** `RUN_SETUP_ON_START`
y `ADMIN_PASSWORD` y hacer Restart App. La consola "Run Node.js commands" de Plesk **no** pasa las
variables del panel, por eso no sirve para migrar.

```bash
read -rs DATABASE_URL; export DATABASE_URL        # pegar la URL (no se muestra)
printf '%s\n' "$DATABASE_URL" | sudo -u "$SITE_USER" -H bash -lc "
  IFS= read -r DATABASE_URL; export DATABASE_URL
  export PATH=/opt/plesk/node/24/bin:\$PATH
  cd '$SITE' && NODE_ENV=production npm run db:migrate
"
psql "$DATABASE_URL" -Atc "select count(*) from public.__drizzle_migrations;"   # 1
```

Los `NOTICE … identifier … will be truncated` son esperables.

Primer usuario ADMIN, organización, catálogo de prepagas y plantillas de email (re-ejecutable: no
pisa nada existente). La contraseña entra por stdin:

```bash
read -rs ADMIN_PASSWORD
printf '%s\n%s\n' "$DATABASE_URL" "$ADMIN_PASSWORD" | sudo -u "$SITE_USER" -H bash -lc "
  IFS= read -r DATABASE_URL; export DATABASE_URL
  IFS= read -r ADMIN_PASSWORD; export ADMIN_PASSWORD
  export PATH=/opt/plesk/node/24/bin:\$PATH
  cd '$SITE' && NODE_ENV=production ADMIN_EMAIL=<email> ADMIN_NAME='<Nombre Apellido>' npm run admin:create
"
unset ADMIN_PASSWORD
```

Base de conocimiento del asistente (entra como **borrador**; se activa desde la UI después de
revisarla):

```bash
printf '%s\n' "$DATABASE_URL" | sudo -u "$SITE_USER" -H bash -lc "
  IFS= read -r DATABASE_URL; export DATABASE_URL
  export PATH=/opt/plesk/node/24/bin:\$PATH
  cd '$SITE' && NODE_ENV=production npm run kb:import -- --execute
"
```

**No** correr `npm run db:seed` en producción (crea usuarios y datos de demo).

### 6. Build y arranque

```bash
sudo -u "$SITE_USER" -H bash -lc "export PATH=/opt/plesk/node/24/bin:\$PATH; cd '$SITE' && npm run build"
stat -c '%y %U:%G' "$SITE/.next/BUILD_ID"     # fecha de ahora, dueño = usuario del sitio
unset DATABASE_URL
```

Plesk → Node.js → **Restart App**. Verificar:

- [ ] `curl -s https://<subdominio>/api/health` → `"status":"ok"`, `database: ok`.
- [ ] Login con el ADMIN; Configuración → Prepagas muestra el catálogo.
- [ ] Crear un usuario Vendedor (Equipo) y una oportunidad manual de prueba; moverla de etapa.

### 7. Tareas programadas (Plesk → Tareas programadas)

| Tarea | Comando (como usuario del sitio) | Frecuencia | Cuándo |
|---|---|---|---|
| Cola del asistente | `cd <app path> && /opt/plesk/node/24/bin/npm run jobs:worker` | cada minuto | Solo si `ASSISTANT_QUEUE_ONLY=true` |
| Google Calendar | ver [`google-calendar-setup.md`](./google-calendar-setup.md) | cada minuto | Solo si se usa la agenda con Google |

### 8. Integraciones (cuando estén las credenciales)

1. **WhatsApp:** webhook `https://<subdominio>/api/webhooks/whatsapp` en Meta, variables `WHATSAPP_*`,
   `WHATSAPP_MODE=live`. Ver [`WHATSAPP_INTEGRATION.md`](./WHATSAPP_INTEGRATION.md).
2. **Plantillas:** darlas de alta en Meta y habilitar cada una con `_APPROVED=true`.
3. **SMTP:** `EMAIL_MODE=smtp` + `SMTP_*` + `EMAIL_FROM`; enviar un email de prueba desde una oportunidad.
4. **OpenAI:** `AI_PROVIDER=openai`, `OPENAI_API_KEY`. La atención automática sigue **apagada**
   hasta activarla en Asistente IA.
5. **Meta Ads:** ver [`ADS_INTEGRATIONS.md`](./ADS_INTEGRATIONS.md).

Cada cambio de variables necesita **Restart App**.

## Actualizaciones

1. Backup: `pg_dump "$DATABASE_URL" -Fc -f $BK_DIR/base.dump` (si hay migración) y copia de `.next`.
2. Plesk → Git → **Extraer actualizaciones** (+ Implementar), confirmar el commit.
3. Si cambió `package.json` / `package-lock.json`: `npm ci` como usuario del sitio.
4. Si hay migración nueva: paso 5 (`db:migrate`, o `RUN_SETUP_ON_START=true` + Restart App sin SSH).
5. Paso 6: build, Restart App y verificación. `/api/health` OK **no** prueba que corra el build
   nuevo: mirar la fecha de `.next/BUILD_ID` y un cambio visible.

Si el build falla o la app queda rota: restaurar la copia de `.next` y Restart App. **No**
restaurar `base.dump` salvo pérdida de datos (pisaría todo lo escrito después del backup).

## Health check

`GET /api/health` → `{"status":"ok","checks":{"application":"ok","database":"ok"}}`; si la base
falla responde `503` y `"status":"degraded"`. No expone secretos.

## Seguridad

- [ ] `.env` fuera de Git, permisos 600; `AUTH_SECRET` único.
- [ ] `DEMO_AUTH_ENABLED=false` (además se ignora en producción).
- [ ] Postgres no expuesto a Internet; usuario con privilegios mínimos.
- [ ] HTTPS en el subdominio.
- [ ] `/api/dev/whatsapp/simulate` responde 404 en producción (bloqueado por código).
- [ ] Los datos de salud (preexistencias) solo los ven ADMIN, MANAGER y el vendedor asignado.
