# Asistente IA — Opciones de Salud

El asistente atiende consultas por WhatsApp sobre prepagas, **califica** al lead (edades del
grupo, tipo de ingreso, zona y prepaga de interés) y lo **deriva a un vendedor** con una tarea
"Preparar cotización". Nunca da precios, nunca promete coberturas y nunca trata datos de salud.

**La atención automática arranca apagada** (`aiMode = OFF`): no responde ni sugiere nada hasta
que un ADMIN o MANAGER la active en **Asistente IA → Configuración**.

## Modos

| Modo | Qué hace |
|---|---|
| `OFF` (por defecto) | No responde, no sugiere. Igual guarda lo que el cliente va contando (calificación) para el vendedor. |
| `SUGGESTIONS` | Propone respuestas en la bandeja; un humano decide si las envía. |
| `AUTO_AFTER_HOURS` | Responde solo fuera del horario de atención (Configuración → Horarios). |
| `TEST_ONLY` | Responde solo al teléfono de prueba configurado. |

Cualquier error de configuración o de proveedor cae en "no responder" (fail-closed). Hay
presupuesto mensual en USD con límite estricto y aviso, y el costo de cada corrida queda en
`assistant_runs`.

## Flujo de un mensaje

1. **Tipo de mensaje:** audio, imagen, documento, video, sticker → no llegan a la IA; se deriva.
2. **Clasificación** (`scope-classifier.ts`) en intenciones: `QUOTE`, `QUOTE_EXACT_PRICE`,
   `PLAN_INFO`, `FAQ_INSTITUTIONAL`, `COVERAGE`, `CONTACT`, `FOLLOW_UP`, `HUMAN_REQUEST`,
   `SENSITIVE_HEALTH`, `SENSITIVE_LEGAL`, `SENSITIVE_NEGOTIATION`, `EXISTING_CLIENT`,
   `PROMPT_INJECTION`, `OUT_OF_SCOPE_GENERAL`, `UNKNOWN`.
3. **Derivación inmediata** (sin pasar por el modelo) para `HUMAN_REQUEST`, `SENSITIVE_HEALTH`
   (preexistencias, embarazo, tratamientos), `SENSITIVE_LEGAL` (reclamos, Superintendencia,
   abogados), `SENSITIVE_NEGOTIATION` (descuentos, igualar ofertas) y `EXISTING_CLIENT`
   (ya es socio, bajas). La conversación queda marcada "necesita humano" con el motivo.
4. **Calificación determinista** para pedidos de cotización: pregunta de a un dato por vez, en
   este orden, y salta lo que el cliente ya dijo:
   1. edades del grupo ("yo 38, mi pareja 36 y un hijo de 4")
   2. tipo de ingreso (relación de dependencia, monotributo, autónomo, particular, servicio doméstico)
   3. zona
   4. prepaga de preferencia (o "sin preferencia")

   Con los cuatro datos: respuesta de cierre, derivación con motivo `QUOTE_QUALIFIED` y tarea
   `QUOTE` para el vendedor asignado (una sola, sin duplicar). Los datos se copian a la
   oportunidad **solo en campos vacíos** (lo que cargó el vendedor siempre gana) y se recalcula
   el score. Si piden el precio exacto, explica que depende de edades, ingreso y plan, y pide
   los datos: **nunca** da un número.
5. **Respuesta con el modelo** (resto de consultas en alcance) usando solo documentos `ACTIVE`
   de la base de conocimiento. Un control final bloquea respuestas con precios, descuentos o
   promesas de cobertura (`aiReplyLooksLikeForbiddenPrice`).

Fuera de alcance repetido o intentos de cambiarle las instrucciones: respuesta fija, sin modelo.

## Datos de salud

- Las preexistencias se cargan solo en el bloque restringido de la oportunidad (`lead_health_notes`).
- Ese bloque **nunca** se envía al modelo: la IA recibe solo los mensajes de la conversación y los
  documentos activos de la base. La tabla se lee únicamente en la ficha de la oportunidad y en su
  acción de guardado, ambas detrás del permiso `view_health_data`. (Si en el futuro se le pasa
  contexto del CRM al modelo, `crm-context.ts` ya define un contexto mínimo sin datos de salud.)
- Si el cliente cuenta algo de salud por WhatsApp, la IA no lo guarda como dato de calificación
  ni lo comenta: deriva a un vendedor.

## Base de conocimiento

- Categorías: políticas del asistente, FAQ, prepagas, documentación, aportes, institucional,
  contacto, zonas de cobertura.
- Cinco **políticas base** ("Política del asistente: alcance / precios y cotizaciones / datos de
  salud / clientes actuales y reclamos / derivación a un asesor").
- Contenido de la intranet (`gmgallo80/onlinesalud`, `content/`): `npm run kb:snapshot` arma
  `kb/intranet-snapshot.json` (143 documentos) solo con FAQ, prepagas, documentación y aportes,
  y excluye cotizadores, promociones, comisiones, cierres, aumentos, precios, patologías,
  semáforos, DDJJ, claves fiscales, descuentos, afinidad y penalizaciones.
- `npm run kb:import -- --execute` los carga como **borrador**. Hay que revisarlos y activarlos en
  Asistente IA → Base de conocimiento.
- Si la base activa supera 60.000 caracteres, al modelo van siempre las políticas base y, con el
  espacio restante, los documentos más relacionados con la consulta.

## Simulador y prueba real

- **Simulador** (Asistente IA → Simulador): conversación completa con proveedor ficticio, sin
  WhatsApp ni escrituras en el CRM. Muestra intención, datos extraídos, documentos usados y la
  decisión de derivación.
- **Prueba con el modelo real:** ver [`assistant-knowledge-preview.md`](./assistant-knowledge-preview.md).

## Proveedores

`AI_PROVIDER=mock | openai` (`AI_MODEL`, por defecto `gpt-5-nano`). En producción `mock` está
deshabilitado salvo `AI_ALLOW_MOCK_IN_PRODUCTION=true`. Un solo modelo económico, sin escalar a
modelos caros.
