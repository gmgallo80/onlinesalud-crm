/** Initial email templates created per organization (editable in Configuración → Emails). */
export const DEFAULT_EMAIL_TEMPLATES = [
  {
    key: "cotizacion",
    name: "Envío de cotización",
    subject: "Tu cotización de {{prepaga}} — Opciones de Salud",
    body: `Hola {{nombre}}:

Gracias por tu consulta. Te compartimos la cotización que preparamos:

Prepaga: {{prepaga}}
Plan: {{plan}}
Valor mensual: {{valor}}

El valor puede variar según la fecha de alta y las actualizaciones de la prepaga. Si querés avanzar, respondé este email o escribime por WhatsApp.

Saludos,
{{vendedor}}
{{empresa}}`,
  },
  {
    key: "documentacion",
    name: "Pedido de documentación",
    subject: "Documentación para tu alta en {{prepaga}}",
    body: `Hola {{nombre}}:

Para avanzar con tu alta en {{prepaga}} necesitamos que nos envíes la documentación. Respondé este email con los archivos o escribime por WhatsApp y te indico qué necesitamos según tu caso.

Saludos,
{{vendedor}}
{{empresa}}`,
  },
  {
    key: "seguimiento",
    name: "Seguimiento",
    subject: "¿Pudiste ver las opciones de cobertura?",
    body: `Hola {{nombre}}:

Te escribo para saber si pudiste ver las opciones que te enviamos. Si tenés dudas o querés comparar otros planes, estoy para ayudarte.

Saludos,
{{vendedor}}
{{empresa}}`,
  },
  {
    key: "bienvenida",
    name: "Alta aprobada",
    subject: "¡Bienvenido/a a {{prepaga}}!",
    body: `Hola {{nombre}}:

¡Tu alta en {{prepaga}} fue aprobada! En los próximos días vas a recibir la información de tu credencial.

Gracias por confiar en Opciones de Salud. Cualquier consulta, estamos para ayudarte.

Saludos,
{{vendedor}}
{{empresa}}`,
  },
] as const;
