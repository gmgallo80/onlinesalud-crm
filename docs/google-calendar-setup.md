# Agenda comercial + Google Calendar — Google Cloud, Workspace y deploy

Guía para el operador. Ningún comando de esta guía imprime secretos.

**La conexión con Google Calendar es independiente del login del CRM.** El CRM sigue entrando con email y contraseña (Auth.js). La conexión de Calendar es un segundo paso, opcional y por usuario, desde **Agenda → Google Calendar** (`/admin/agenda/google`), con su propia ruta OAuth (`/api/integrations/google-calendar/callback`), que **no** es la de Auth.js (`/api/auth/*`).

**Sin variables de Google la agenda funciona igual, solo en el CRM.** Se puede desplegar primero y configurar Google después.

---

## 1. Proyecto de Google Cloud (organización onlinesalud.com.ar)

Con una cuenta de administración de `onlinesalud.com.ar`:

1. **Google Cloud Console → Seleccionar proyecto → Proyecto nuevo.** Nombre sugerido: `onlinesalud-crm`. **Organización: `onlinesalud.com.ar`** (no "Sin organización": una app interna solo se puede crear en un proyecto de la organización).
2. **APIs y servicios → Biblioteca → Google Calendar API → Habilitar.** No hace falta ninguna otra API (el ID token se verifica en el servidor sin llamar a otra API).
3. Facturación: la Calendar API no se cobra; no hace falta asociar una cuenta de facturación para este uso.

## 2. Pantalla de consentimiento (Google Auth Platform)

**Google Auth Platform → Branding / Audiencia / Acceso a datos** (en consolas anteriores: "Pantalla de consentimiento de OAuth").

| Campo | Valor |
|-------|-------|
| Tipo de usuario (Audiencia) | **Interno** — solo cuentas de `onlinesalud.com.ar`. No requiere verificación de Google. |
| Nombre de la app | `Opciones de Salud CRM` |
| Email de asistencia | una casilla de `onlinesalud.com.ar` que se lea |
| Dominios autorizados | `<dominio>` (dominio de la URL de retorno de producción). Si la app se muda a otro dominio, agregarlo. |
| Contacto del desarrollador | la misma casilla de asistencia |

**Acceso a datos → Agregar o quitar permisos.** Solo estos cuatro:

| Permiso | Para qué | Por qué alcanza / por qué no otro |
|---------|----------|-----------------------------------|
| `openid` | Recibir un ID token firmado con la identidad de Google. | El servidor verifica firma, emisor, audiencia, vencimiento, `nonce`, `hd` **y** que el email verificado termine en `@onlinesalud.com.ar`. `hd` solo no alcanza y nunca se usa un email enviado por el navegador. |
| `email` (`.../auth/userinfo.email`) | Que el ID token traiga el email y si está verificado. | Se compara con el email del usuario del CRM. Sin `profile`: no se piden nombre ni foto. |
| `https://www.googleapis.com/auth/calendar.app.created` | Crear el calendario secundario **"Opciones de Salud CRM"** y administrar solo los eventos de los calendarios que creó la app. | Es el permiso mínimo para crear, mover y cancelar citas. **No** da acceso al calendario principal ni a eventos personales. Se descartaron `calendar` y `calendar.events` (acceso a todos los calendarios). |
| `https://www.googleapis.com/auth/calendar.freebusy` | **Opcional, por usuario:** saber si el responsable está libre u ocupado antes de confirmar. | Devuelve solo bloques ocupados, sin título, lugar ni invitados. Se pide **aparte** y solo si el usuario toca "Compartir mi disponibilidad" (autorización incremental). Se descartó `calendar.readonly` (vería el contenido de los eventos). |

## 3. Cliente OAuth (aplicación web)

**Google Auth Platform → Clientes → Crear cliente → Tipo: Aplicación web.**

Se recomiendan **dos clientes** en el mismo proyecto, para que el secreto de producción nunca esté en una PC de desarrollo:

| Cliente | URI de redireccionamiento autorizado (exacto, sin barra final) |
|---------|------------------------------------------------------------------|
| `Opciones de Salud CRM — producción` | `https://crm.onlinesalud.com.ar/api/integrations/google-calendar/callback` |
| `Opciones de Salud CRM — desarrollo` | `http://localhost:3000/api/integrations/google-calendar/callback` |

- La URI que usa el CRM es `NEXT_PUBLIC_APP_URL` + `/api/integrations/google-calendar/callback`. Si en desarrollo se usa otro puerto (por ejemplo `npm run dev -- -p 3100`), agregar también `http://localhost:3100/api/integrations/google-calendar/callback` al cliente de desarrollo y poner `NEXT_PUBLIC_APP_URL=http://localhost:3100` en `.env.local`.
- **Orígenes de JavaScript autorizados: ninguno.** El intercambio del código ocurre en el servidor (con PKCE S256 y el secreto del cliente).
- Al crear el cliente, Google muestra el **ID** y el **secreto**: guardarlos directamente en el gestor de secretos del operador. No enviarlos por chat ni por mail, no pegarlos en tickets ni en el repositorio.

## 4. Consola de administración de Google Workspace

Con un superadministrador de `onlinesalud.com.ar`:

1. **Apps → Google Workspace → Calendar → Estado del servicio:** activado para los usuarios que usarán la agenda.
2. **Seguridad → Acceso y control de datos → Controles de API:**
   - En **Configuración**, dejar marcada **"Confiar en las apps internas propiedad del dominio"**. Si está desmarcada, o si el servicio Google Calendar figura como **Restringido** en "Administrar servicios de Google", ir a **Administrar el acceso de apps de terceros → Configurar app nueva → ID de cliente de OAuth**, pegar el ID del cliente de producción y marcarla **De confianza**.
   - Si la conexión devuelve "acceso bloqueado por el administrador", es este punto.
3. **Apps → Google Workspace → Calendar → Configuración de uso compartido → Opciones de uso compartido interno para calendarios secundarios:** se recomienda **"Solo información de disponibilidad (ocultar detalles)"**. El calendario "Opciones de Salud CRM" es secundario y lleva título de la cita, lugar y un enlace al CRM; con "Compartir toda la información" los compañeros del dominio podrían ver esos datos. Cada usuario puede además ajustar el uso compartido de su calendario "Opciones de Salud CRM" desde Google Calendar.
4. No hace falta delegación de todo el dominio ni cuentas de servicio: cada usuario autoriza su propia cuenta.

## 5. Variables (Plesk → Node.js → Variables de entorno)

| Variable | Valor | Notas |
|----------|-------|-------|
| `GOOGLE_CALENDAR_CLIENT_ID` | ID del cliente de producción | |
| `GOOGLE_CALENDAR_CLIENT_SECRET` | secreto del cliente de producción | **secreto** |
| `GOOGLE_CALENDAR_TOKEN_KEY` | `openssl rand -base64 32` (generarlo en el servidor, no mostrarlo) | **secreto**. Cifra con AES-256-GCM los tokens de Google guardados. Debe decodificar a exactamente 32 bytes; si no, la integración queda "no configurada". |
| `GOOGLE_CALENDAR_ALLOWED_DOMAIN` | `onlinesalud.com.ar` | Es el valor por defecto; dejarlo explícito. |
| `GOOGLE_CALENDAR_PUSH_ENABLED` | `false` al principio | `true` activa las notificaciones push (§9). Solo funciona con `NEXT_PUBLIC_APP_URL` en `https://`. |

Ya existentes que se usan: `NEXT_PUBLIC_APP_URL` (`https://crm.onlinesalud.com.ar`, base de la URI de retorno y del enlace del CRM en los eventos) y `DATABASE_URL`.

- **No** usar `NEXT_PUBLIC_` para ninguna de estas variables. No van en el repositorio ni en `.env.example` con valores reales.
- **Rotar `GOOGLE_CALENDAR_TOKEN_KEY`** vuelve ilegibles todos los tokens guardados: todos los usuarios tienen que reconectar (el historial del CRM se conserva). El CRM no borra esos tokens por su cuenta: hace falta el procedimiento confirmado de §8.4.
- Rotar el secreto del cliente en Google Cloud no invalida los tokens ya emitidos: cambiar la variable y reiniciar.
- Cambiar variables requiere **Restart App**. Las variables de Google no se fijan en el build: no hace falta recompilar para cambiarlas.

Generar la clave sin mostrarla (root, en el servidor) y copiarla al panel:

```bash
umask 077; openssl rand -base64 32 > /root/gcal_token_key.txt
# Copiar el contenido al panel (Plesk → Node.js → Variables de entorno), después:
shred -u /root/gcal_token_key.txt
```

---

## 6. Deploy

Procedimiento general: [DEPLOYMENT.md](./DEPLOYMENT.md). Las tablas de la agenda
(`google_calendar_connections`, `google_oauth_states`, `appointments`, `appointment_calendar_events`
y el índice `activities_appointment_idx`) ya están en la migración inicial `0000_init`: no hay
migración aparte para la agenda.

1. Variables de §5 en el panel (pueden quedar vacías: la agenda funciona solo en el CRM).
2. Build y **Restart App** (DEPLOYMENT.md §6). La salida del build debe listar `/admin/agenda`,
   `/admin/agenda/[id]`, `/admin/agenda/google`, `/api/integrations/google-calendar/callback`,
   `/api/integrations/google-calendar/connect` y `/api/webhooks/google-calendar`.
3. Verificar fecha y dueño de `.next/BUILD_ID` y health.

---

## 7. Sincronización (tarea programada)

`npm run calendar:sync` hace **una pasada acotada y termina**: envía a Google las citas pendientes (hasta 50 filas), trae los cambios de Google de las conexiones que corresponden (hasta 20) y borra intentos de conexión vencidos. Es seguro correrla en paralelo (bloqueos con vencimiento y `SKIP LOCKED`). Sin variables de Google, termina sin hacer nada. Es independiente de `jobs:worker` (IA), que **no** hay que activar.

Al guardar o confirmar una cita, el CRM intenta enviarla a Google en el momento; si falla, queda "Pendiente" y la tarea la reintenta (con espera creciente de 30 s a 1 h, hasta 10 intentos; después "Error" con botón "Reintentar"). **Sin la tarea programada, los cambios hechos en Google nunca llegan al CRM y los reintentos no ocurren.**

**Activarla solo cuando las variables de §5 estén cargadas y la prueba interna de §10 haya salido bien.**

La tarea programada no hereda las variables del panel. Las copia `scripts/prepare-calendar-sync.sh` desde el proceso de esta aplicación (Passenger), no desde el primer proceso del usuario. **`GOOGLE_CALENDAR_TOKEN_KEY` tiene que ser la que usa la app:** con otra clave el worker no puede leer los tokens. El script no la genera ni la rota. Un problema de descifrado **nunca** borra tokens ni cambia el estado de una conexión (ver §8.4). Si ninguna conexión activa se puede descifrar, `calendar:sync` sale con error (código 1, aviso de Plesk) sin sincronizar ni modificar nada.

El valor efectivo es el del proceso. Next no lo pisa con `.env`. Si el proceso no lo tiene, se usa `.env.production` y, si tampoco está, `.env`. Si el proceso no lo tiene y esos dos archivos difieren, el script se detiene. `--fixture` es solo para pruebas locales: no usarlo en el servidor.

Hay que ejecutarlo **como root**, en bash, sin `bash -x`, pasando los datos del sitio por entorno: `CRM_SITE=/var/www/vhosts/<dominio>/<subdominio> CRM_SITE_USER=<usuario-del-sitio> CRM_PRIV=/var/www/vhosts/<dominio>/private CRM_APP_URL=https://<subdominio> bash scripts/prepare-calendar-sync.sh --check`. No imprime secretos ni los pasa como argumentos. Cada vez que cambie una variable de §5 en el panel: Restart App y repetir `--check` y `--apply`, porque el script lee el proceso ya reiniciado.

### 7.1 Comprobación (`--check`)

No reemplaza `onlinesalud-calendar-sync.env`. Crea un archivo temporal, lo lee con el usuario del sitio y lo borra.

```bash
bash scripts/prepare-calendar-sync.sh --check
```

Tiene que verse, sin valores secretos: `node: v24…`, `código: marcadores de la agenda ok`, `health: ok`, un solo `PID=… tipo=passenger` (o `tipo=appjs`) de esta app con `TOKEN_KEY=presente`, `GOOGLE_CALENDAR_TOKEN_KEY: 32 bytes`, `NEXT_PUBLIC_APP_URL=https://crm.onlinesalud.com.ar`, `GOOGLE_CALENDAR_ALLOWED_DOMAIN=onlinesalud.com.ar`, `GOOGLE_CALENDAR_PUSH_ENABLED=false`, `paso lectura_usuario`, las siete variables en `igual`, y al final `comprobación ok; no se reemplazó el archivo`.

**DETENERSE** si aparece `STOP:` (falta una variable obligatoria, la clave no decodifica a 32 bytes, la URL no es la de producción, push no es `false`, no hay proceso de esta app, o dos procesos de esta app no tienen la misma clave). Un `AVISO` de que `.env` difiere es esperable: se usa el proceso.

### 7.2 Reemplazo (`--apply`)

Repite la lectura del usuario del sitio y solo entonces reemplaza el archivo con `mv` en el mismo directorio. Si ya había un archivo, lo copia antes a `onlinesalud-calendar-sync.env.bak.<fecha>` (modo 600). También escribe el script de la tarea y, si no existe, el candado.

```bash
bash scripts/prepare-calendar-sync.sh --apply
```

Al final: `paso lectura_usuario`, las siete variables en `igual`, `paso reemplazo`, `env 600 <usuario-del-sitio>:psacln`, `wrapper 700 …` y `reemplazado`.

Quedan:

| Archivo | Modo | Uso |
|---------|------|-----|
| `/var/www/vhosts/<dominio>/private/onlinesalud-calendar-sync.env` | 600, usuario del sitio | Variables efectivas, con escape de bash (`%q`) |
| `/var/www/vhosts/<dominio>/private/onlinesalud-calendar-sync.sh` | 700, usuario del sitio | Una pasada de `calendar:sync` |
| `/var/www/vhosts/<dominio>/private/onlinesalud-calendar-sync.lock` | 600, usuario del sitio | Candado. No se trunca si ya existe |

El script de la tarea carga ese env, usa `NODE_ENV=production` y Node `/opt/plesk/node/24/bin`, y corre únicamente `npm run --silent calendar:sync` desde la carpeta de la app. No lleva `--accept-new-key`. Si otra pasada tiene el candado, sale con código 0 (Plesk no manda un falso aviso). Si `calendar:sync` falla, el código de salida es el de ese fallo.

### 7.3 Prueba manual

Una pasada, como usuario del sitio. Habla con Google: lee "Opciones de Salud CRM" y envía citas pendientes. No manda invitaciones ni WhatsApp y no importa eventos creados directo en Google. No usar `--accept-new-key`.

```bash
sudo -u <usuario-del-sitio> -H /bin/bash /var/www/vhosts/<dominio>/private/onlinesalud-calendar-sync.sh
echo "EXIT=$?"
```

Salida esperada, con `EXIT=0`: una línea de log `calendar.sync.done` y otra JSON, por ejemplo `{"pushed":{},"pulled":1,"applied":0,"fullResyncs":0}`. `pulled` es la conexión leída. `applied:0` significa que Google no traía un cambio de título, horario o lugar. En `/admin/agenda/google` la conexión tiene que seguir conectada.

**DETENERSE**, sin crear la tarea, si `EXIT` no es 0, si dice `Google Calendar no configurado` o `DATABASE_URL required`, si dice `GOOGLE_CALENDAR_TOKEN_KEY no descifra ningún token guardado`, o si aparece `calendar.pull_failed`, `calendar.push_failed` o `calendar.credentials_unreadable`. En el caso de la clave, corregir el archivo con `--apply` después de Restart App. No usar `--accept-new-key` para destrabarlo.

### 7.4 Tarea en Plesk

**Plesk → Sitios web y dominios → <dominio> → Tareas programadas → Agregar tarea:**

| Campo | Valor |
|-------|-------|
| Tipo | Ejecutar un comando |
| Usuario del sistema | `<usuario-del-sitio>` |
| Comando | `/bin/bash /var/www/vhosts/<dominio>/private/onlinesalud-calendar-sync.sh` |
| Ejecutar | Estilo cron: `* * * * *` (cada minuto) |
| Notificar | Solo en caso de error |
| Descripción | `Opciones de Salud CRM — sincronización Google Calendar` |

Usar **Ejecutar ahora** una vez. Si llega un mail de error, desactivar la tarea. No agregar otra entrada en `/etc/cron.d` si esta tarea corre. Para comprobar el minuto siguiente sin leer secretos: `stat -c '%y'` del archivo `.lock` tiene que avanzar. **Para pausar:** desactivar la tarea. Las citas siguen en el CRM; lo pendiente se envía al reactivarla.

---

## 8. Comportamiento que el operador tiene que conocer

### 8.1 Frecuencia

- CRM → Google: inmediato al guardar; si falla, la próxima pasada.
- Google → CRM: cada **5 minutos** por usuario (sincronización incremental con `syncToken`). Con push activo (§9) y un canal vigente, al instante, con un sondeo de respaldo cada **30 minutos**: **si una notificación se pierde, el cambio llega igual en la siguiente revisión** (Google advierte que las notificaciones no son 100 % confiables). Si el canal no se pudo crear o venció, vuelve a revisar cada 5 minutos. Si Google responde **410** (token de sincronización vencido), se hace una resincronización completa automática del calendario "Opciones de Salud CRM".
- Errores de lectura: espera creciente hasta 1 h por conexión.

### 8.2 Qué cambia Google en el CRM (y qué no)

Solo para eventos creados por el CRM en "Opciones de Salud CRM" (identificados por un ID de evento determinístico): **fecha, hora, título, lugar y cancelación** de citas Confirmadas. Cada cambio queda en el historial de la cita ("Actualizada desde Google Calendar…").

Nunca: organización, responsable, contacto, oportunidad, tarea, notas, resultado ni estado Realizada/Ausente. **Los eventos personales y los creados directamente en Google no se importan** (ni siquiera los que alguien cree a mano dentro de "Opciones de Salud CRM"). Un evento convertido en recurrente o de día completo en Google **no** se convierte: la cita queda "Cambio no compatible en Google" hasta que alguien toque "Restaurar en Google desde el CRM".

### 8.3 Estados que ve el usuario

Solo CRM · Pendiente de sincronización · Sincronizado · Error de sincronización · Requiere reconexión · Cambio no compatible en Google. Nunca muestra "Sincronizado" sin la confirmación de Google.

### 8.4 Reconexión y rotación de la clave

- Revocación en la cuenta de Google, contraseña cambiada con revocación de sesiones, permiso de calendario quitado: la conexión pasa a **Requiere reconexión** y se borran los tokens; el historial del CRM queda. El usuario reconecta desde `/admin/agenda/google` y se reutiliza el mismo calendario "Opciones de Salud CRM" (nunca se duplica).
- Calendario "Opciones de Salud CRM" borrado en Google: las citas quedan "Requiere reconexión" con aviso; el usuario toca **"Crear de nuevo «Opciones de Salud CRM»"** en `/admin/agenda/google` y se reenvían las citas vigentes.
- **Revocación confirmada por Google** (Google responde `invalid_grant` al renovar, o el permiso de calendario ya no está): es lo único que pasa la conexión a "Requiere reconexión" y borra sus tokens.
- **Fallo local al descifrar** (clave distinta o datos dañados): **no** borra tokens, **no** cambia el estado de la conexión y **no** consume intentos. La conexión sigue "Conectada" con el aviso "El servidor no pudo leer las credenciales de Google guardadas (error de configuración del servidor)…"; sus citas muestran ese error y quedan pendientes. Las demás conexiones siguen sincronizando. Se reintenta cada 5 minutos y se resuelve sola cuando la clave vuelve a ser la correcta. Lo mismo vale para el envío inmediato de la app y la consulta de disponibilidad ("No pudimos consultar").
- **Rotación deliberada de `GOOGLE_CALENDAR_TOKEN_KEY`** (único caso para `--accept-new-key`):
  1. Cambiar la variable en el panel, Restart App y regenerar el archivo con `bash scripts/prepare-calendar-sync.sh --apply` (§7.2).
  2. Informe, **no modifica nada** (no sincroniza):
     ```bash
     sudo -u "$SITE_USER" -H bash -c 'set -a; . /var/www/vhosts/<dominio>/private/onlinesalud-calendar-sync.env; set +a; export NODE_ENV=production PATH=/opt/plesk/node/24/bin:$PATH; cd /var/www/vhosts/<dominio>/<subdominio> && npm run --silent calendar:sync -- --accept-new-key'
     ```
     Muestra: conexiones activas, cuántas se descifran con la clave actual y la lista de las **no descifrables** (email de Google e id de conexión).
  3. Si esa lista es la esperada (en una rotación, todas las conectadas antes del cambio), repetir el comando agregando `--confirm=<cantidad de no descifrables>`. Si la cantidad no coincide en ese momento, no cambia nada.
  - **Qué modifica**, solo en esas conexiones: `status` → `NEEDS_RECONNECT`; `refresh_token_sealed`, `access_token_sealed` y `access_token_expires_at` → vacíos (eran ilegibles); `last_error` → "La clave de cifrado del servidor se rotó…". Recalcula el estado visible de sus citas ("Requiere reconexión").
  - **Qué no modifica:** no borra conexiones ni citas; conserva cuenta de Google (`google_sub`, email), calendario "Opciones de Salud CRM" (`calendar_id`), citas, bandeja de envíos pendientes, historial y los eventos ya creados en Google; no toca las conexiones que sí se descifran. No revoca el permiso en Google (el token no se puede leer); el canal push viejo vence solo.
  - Cada usuario afectado toca **Reconectar Google Calendar**: se reutiliza el mismo calendario y se envía lo pendiente.
  - **Si la clave correcta era la anterior, no confirmar:** restaurarla en el panel, Restart App y volver a correr `--apply` (§7.2); todo vuelve a funcionar sin reconectar. Nunca usar el flag para "destrabar" una tarea que se niega a correr.

### 8.5 Conflictos de edición

- Dos personas editando la misma cita en el CRM: la segunda recibe "La cita cambió mientras la editabas" (control de versión); nada se mezcla.
- Un cambio llegado desde Google también sube la versión: un formulario abierto antes no puede pisarlo.
- Cambio de **título, horario o lugar** en Google mientras la cita tiene cambios del CRM sin enviar, o ya está cerrada: prevalece el CRM y el valor descartado de Google queda en el historial ("Conflicto con Google (prevaleció el CRM)"). Un cambio en Google solo de recordatorios, invitados, notas o color **no** es un conflicto y no se registra como tal (se compara contra el último título/horario/lugar acordado entre ambos lados).
- **Cada actualización modifica solo los campos que administra el CRM.** El CRM lee el evento actual de Google, reemplaza título, inicio, fin (con zona de Buenos Aires), lugar, estado del evento, la primera línea de la descripción ("Tipo · Estado — Opciones de Salud CRM") y sus propiedades privadas (`crmAppointmentId`, `crmVersion`), y lo reescribe con `If-Match`. Si el evento cambia en Google entre la lectura y la escritura, Google rechaza la escritura (412) y el CRM vuelve a leer: nunca pisa a ciegas.
- **Se conservan tal cual:** recordatorios propios del evento, invitados agregados en Google, el resto de la descripción (si el usuario borró o reescribió la línea del CRM, la descripción completa queda como la dejó), color, disponibilidad (ocupado/libre), visibilidad, adjuntos, videollamada y propiedades de otras apps. Los eventos nuevos se crean con las notificaciones predeterminadas del calendario "Opciones de Salud CRM".
- **El CRM nunca agrega invitados** y todas sus escrituras (crear, actualizar, cancelar) van con `sendUpdates=none`: Google no envía avisos a nadie, ni siquiera a invitados que el usuario haya agregado a mano.
- Excepciones explícitas: "Restaurar en Google desde el CRM" quita la recurrencia o el "día completo" (es lo que se restaura); una cancelación en el CRM cancela el evento.

### 8.6 Desconexión de usuarios

Desconectar (por el usuario) revoca el permiso en Google (si el token se puede leer) y borra los tokens; las citas y su historial quedan en el CRM y los eventos ya creados quedan en Google. Si se da de baja a un usuario del CRM, conviene que antes desconecte Google; si no, revocar el acceso de la app desde la consola de Workspace (Seguridad → Controles de API → acceso de apps → Opciones de Salud CRM) o al suspender la cuenta.

---

## 9. Notificaciones push (opcional, después)

Sin push la agenda es consistente (sondeo cada 5 min). Push solo acelera Google → CRM.

1. Requisitos: `NEXT_PUBLIC_APP_URL` con `https://` y certificado válido (no autofirmado). Endpoint: **`https://crm.onlinesalud.com.ar/api/webhooks/google-calendar`**. No hay que verificar el dominio en otra consola.
2. `robots.txt` del sitio bloquea `/api/` para `*`. Google entrega las notificaciones con el agente `APIs-Google`, que **ignora** la regla `*`: no cambiar nada. **No** agregar un grupo `User-agent: APIs-Google` con `Disallow: /api/`, porque cortaría las notificaciones.
3. `GOOGLE_CALENDAR_PUSH_ENABLED=true` en el panel y en el archivo de §7.1; Restart App.
4. En la siguiente pasada de cada conexión se crea un canal (vence a los 7 días; se renueva solo 24 h antes, Google no los renueva). La página `/admin/agenda/google` muestra "Cambios desde Google: Aviso inmediato activo".
5. El webhook responde siempre 204, no tiene cuerpo, valida id de canal + token secreto (guardado como hash) + id de recurso y solo agenda una sincronización. No necesita reglas de firewall nuevas (tráfico HTTPS entrante normal).
6. Para volver atrás: `GOOGLE_CALENDAR_PUSH_ENABLED=false` (los canales vencen solos; las notificaciones de canales viejos se ignoran).

---

## 10. Prueba interna (después del deploy)

Con usuarios internos y **sin clientes reales** (la cita puede tener contacto de prueba o ninguno):

1. **Sin Google:** Agenda → Nueva cita (reunión interna, sin contacto) → queda "Propuesta · Solo CRM". Confirmar → "Solo CRM" (el responsable no conectó Google).
2. **Conectar:** el usuario de prueba entra a `/admin/agenda/google` → "Conectar Google Calendar" → elige su cuenta `@onlinesalud.com.ar` → vuelve con "Google Calendar conectado". En Google Calendar aparece el calendario **"Opciones de Salud CRM"** (uno solo).
3. Probar el rechazo: intentar conectar con una cuenta personal `@gmail.com`. Con la app Interna, Google mismo la rechaza; si llegara al CRM, muestra "Solo se pueden conectar cuentas de Google Workspace del dominio de Opciones de Salud." y no guarda nada.
4. **CRM → Google:** crear una cita, confirmarla → en segundos "Sincronizado"; el evento aparece en "Opciones de Salud CRM" con título, lugar, tipo/estado y el enlace al CRM (que pide login). **No** debe contener notas, contacto, teléfono, propiedad, comisión ni enlaces de fichas. No llegan invitaciones a nadie.
5. Reprogramar en el CRM → el evento se mueve. Cancelar en el CRM → el evento desaparece de Google; la cita queda Cancelada con historial.
5b. **Conservación de campos de Google (pendiente de QA real; las pruebas automáticas usan Google simulado):** en un evento sincronizado, agregar en Google un recordatorio propio (p. ej. 90 min), un invitado interno de prueba (otro usuario `@onlinesalud.com.ar`, nunca un cliente), una línea propia al final de la descripción y un color. Esperar la siguiente pasada; luego en el CRM reprogramar y, después, cambiar el título. Verificar en Google que el evento se movió y cambió de título, y que recordatorio, invitado, línea propia y color siguen; que la primera línea de la descripción refleja el tipo/estado; que el invitado de prueba **no** recibió ningún correo por esos cambios; y que el historial de la cita **no** muestra "Conflicto con Google".
6. **Google → CRM** (con la tarea activa): mover el horario de otro evento confirmado en Google → en ≤ 5 min el CRM muestra el nuevo horario y el historial "Actualizada desde Google Calendar". Borrar el evento en Google → la cita queda Cancelada, con "Cancelación: Cancelada desde Google Calendar".
7. Crear un evento personal en el calendario principal → **no** aparece en el CRM.
8. **Disponibilidad (opcional):** "Compartir mi disponibilidad" → al confirmar una cita, el panel "Antes de confirmar" dice "Libre" u "Ocupado"; nunca muestra detalles. Es solo un aviso.
9. **Permisos:** con un usuario Agente, abrir por URL una cita de otro (`/admin/agenda/<id>`) → "no encontrado".
10. **Desconectar** → la cita sigue en el CRM con su historial; "Conectar" de nuevo reutiliza el mismo calendario.
11. Al terminar, cancelar las citas de prueba (no hay borrado desde la interfaz).

Si algo falla: revisar el log de la app (`calendar.*`, sin tokens) y el estado de la conexión en `/admin/agenda/google` (coordinación ve el estado del equipo, sin acceso a calendarios).
