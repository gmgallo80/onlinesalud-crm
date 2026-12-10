# Email (SMTP) — Opciones de Salud CRM

Los vendedores envían emails desde la ficha de la oportunidad, a partir de plantillas editables.
Cada envío queda registrado en la oportunidad (pestaña de emails) y como actividad.

## Modos

| `EMAIL_MODE` | Qué pasa |
|---|---|
| `mock` (por defecto) | No sale nada. El email se guarda con estado **Simulado** y la actividad dice "modo prueba". Sirve para probar el circuito. |
| `smtp` | Envío real con nodemailer. Requiere `SMTP_HOST` y `EMAIL_FROM` (y `SMTP_PASSWORD` si hay `SMTP_USER`). Si falta algo, **cada envío falla a la vista** ("SMTP incompleto: falta …"); nunca se simula en silencio. |

Variables: `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_SECURE` (`true` solo para 465), `SMTP_USER`,
`SMTP_PASSWORD`, `EMAIL_FROM` (`Opciones de Salud <cotizaciones@onlinesalud.com.ar>`),
`EMAIL_REPLY_TO` (opcional; si no está, las respuestas van al email del vendedor). El estado se
ve en Configuración → Email. Cambiar variables requiere Restart App.

Los errores del servidor SMTP se guardan traducidos y sin datos sensibles ("El servidor SMTP
rechazó el usuario o la contraseña", "No se pudo conectar…").

## Plantillas

Configuración → **Plantillas de email**. Se crean cuatro al instalar (`admin:create` o seed):
Envío de cotización, Pedido de documentación, Seguimiento y Alta aprobada. Se pueden editar,
desactivar o agregar nuevas. Antes de enviar, el vendedor puede retocar asunto y texto.

Variables (`{{variable}}`):

| Variable | Valor |
|---|---|
| `nombre`, `apellido` | Del contacto |
| `prepaga`, `plan`, `valor` | De la cotización cargada en la oportunidad (`valor` con formato `$ 185.000`) |
| `vendedor`, `vendedor_email`, `vendedor_telefono` | De quien envía el email (o del vendedor asignado) |
| `empresa` | Nombre de la organización (Opciones de Salud) |

Si una variable no tiene dato, se avisa antes de enviar ("Variables sin dato: …").

## Reglas

- Nunca se incluyen datos de salud (preexistencias) en variables ni en plantillas.
- El destinatario es el email del contacto; si falta o es inválido, se puede cargar desde la misma ficha.
