# Plantillas de WhatsApp — Opciones de Salud

Fuera de la ventana de 24 h (cuando el cliente no escribió en el último día) WhatsApp solo
permite enviar **plantillas aprobadas por Meta**. El CRM trae cuatro, definidas en
`src/integrations/whatsapp/templates.ts`. Ninguna se envía hasta que su variable
`WHATSAPP_TPL_<CLAVE>_APPROVED=true` esté en el entorno del servidor.

## Cómo darlas de alta

1. **Meta Business Suite → WhatsApp Manager → Plantillas de mensajes → Crear plantilla.**
2. Usar el **nombre**, la **categoría** y el **idioma Español (ARG) — `es_AR`** de la tabla.
3. Tipo de variable: **Nombre** (named parameters), con los nombres exactos de la tabla
   (`nombre`, `prepaga`, `plan`, `valor`). Meta pide un ejemplo para cada una.
4. Copiar el cuerpo sugerido (se puede ajustar el texto, **no** los nombres de las variables).
5. Cuando Meta la muestre **Aprobada**, en Plesk agregar al entorno:
   `WHATSAPP_TPL_<CLAVE>_APPROVED=true` y reiniciar la app.
   Si en Meta se usó otro nombre, también `WHATSAPP_TPL_<CLAVE>_NAME=<nombre en Meta>`.
6. En el CRM: **Configuración → WhatsApp** muestra el estado de cada plantilla.

Si se cambia el texto de una plantilla aprobada, Meta la vuelve a revisar: dejar
`_APPROVED=false` hasta que vuelva a estar aprobada.

## Las cuatro plantillas

| Clave | Nombre en Meta | Categoría | Variables | Cuándo se usa |
|---|---|---|---|---|
| `PRIMER_CONTACTO` | `os_primer_contacto` | Utilidad | `nombre` | Primer mensaje a un lead nuevo (botón "Contactar por WhatsApp" en la oportunidad). |
| `COTIZACION` | `os_envio_cotizacion` | Utilidad | `nombre`, `prepaga`, `plan`, `valor` | Enviar la cotización cargada en la oportunidad. |
| `DOCUMENTACION` | `os_pedido_documentacion` | Utilidad | `nombre`, `prepaga` | Pedir la documentación para el alta. |
| `SEGUIMIENTO` | `os_seguimiento` | Utilidad (Meta puede reclasificarla como Marketing) | `nombre` | Retomar una conversación sin respuesta. |

Los valores salen de la oportunidad: `nombre` del contacto, `prepaga` y `plan` de la cotización,
`valor` del monto cotizado con formato `$ 185.000`. Si falta un dato, el CRM no inventa: usa
"la prepaga", "elegido" o "a confirmar".

## Cuerpos sugeridos

**os_primer_contacto**

> Hola, {{nombre}}. Te escribimos de Opciones de Salud por tu consulta sobre planes de salud.
>
> ¿Te parece si te pasamos opciones y valores por acá?

**os_envio_cotizacion**

> Hola, {{nombre}}. Te compartimos tu cotización de {{prepaga}} plan {{plan}}: {{valor}} por mes.
>
> Si querés avanzar o tenés dudas, respondé este mensaje.

**os_pedido_documentacion**

> Hola, {{nombre}}. Para avanzar con el alta en {{prepaga}} necesitamos tu documentación.
>
> Respondé este mensaje y te indicamos qué enviar.

**os_seguimiento**

> Hola, {{nombre}}. ¿Pudiste ver las opciones de cobertura que te enviamos?
>
> Quedamos atentos para ayudarte a elegir.

## Reglas

- Las plantillas nunca incluyen datos de salud (preexistencias) ni números de documento.
- Cada envío queda en la conversación y como actividad de la oportunidad.
- Un envío fallido se puede reintentar desde la bandeja: se reenvía la misma plantilla con los
  mismos valores.
- `WHATSAPP_MODE=mock` simula los envíos (no sale nada) y sirve para probar el flujo completo.
