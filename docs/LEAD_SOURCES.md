# Fuentes de prospectos (webhooks)

Configuración → **Fuentes de prospectos** crea una fuente por origen (Elegimejor, Datex, Zapier/Meta…).
Cada una tiene su dirección y su clave:

```
POST https://<crm>/api/webhooks/leads/<fuente>
Authorization: Bearer <clave>        (o ?token=<clave>)
Content-Type: application/json       (también acepta formulario)
```

Campos (español o inglés):

| Campo | Alias | Notas |
|---|---|---|
| `telefono` | `phone`, `celular`, `whatsapp` | **Obligatorio** (8+ dígitos) |
| `nombre`, `apellido` | `firstName`, `lastName`, `nombre_completo`, `name` | El nombre completo se parte en nombre + apellido |
| `email` | `mail`, `correo` | |
| `edades` | `ages`, `edad` + `edad_conyuge` | `"42, 40, 8"` o lista; titular primero |
| `situacion` | `incomeType`, `condicion_laboral` | particular, relación de dependencia / derivación, monotributo, autónomo, doméstico |
| `provincia` | `zona`, `residencia`, `localidad` | |
| `prepaga` | `provider` | slug o id de la prepaga |
| `comentarios` | `mensaje`, `consulta` | |
| `pedido` | `externalId`, `id` | Queda en las observaciones |

Respuesta: `{"ok":true,"leadId":"…","newContact":true}`. Errores: 401 (clave), 400 (datos), 429 (más de 120 por minuto).

El contacto se deduplica por teléfono (se suma una oportunidad nueva). Si la fuente tiene vendedor por
defecto, la oportunidad entra asignada. La fuente aparece en los filtros del tablero y del cementerio.
