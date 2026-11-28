# Automatizaciones de tareas

Las tareas manuales se crean desde el CRM con `tasks.source = MANUAL`.

## Activas: al entrar a una etapa

Cuando una oportunidad **entra** a una etapa (`services/pipeline.ts`, dentro de la misma
transacción del cambio), se crea una tarea con `source = AUTOMATION`, asignada al vendedor de la
oportunidad. Las reglas están en `src/features/leads/stage-automations.ts`:

| Etapa | Tarea | Tipo | Vence |
|---|---|---|---|
| Cotizado | Seguimiento de la cotización enviada | FOLLOW_UP | 48 h |
| Documentación | Pedir y revisar la documentación para el alta | DOCUMENTATION | 24 h |
| Enviado a la prepaga | Consultar el estado del alta en la prepaga | FOLLOW_UP | 72 h |
| Alta aprobada | Enviar bienvenida y datos de la credencial | EMAIL | 24 h |

No se duplica: si la oportunidad ya tiene una tarea pendiente o en curso del mismo tipo, no se crea
otra. Nuevo, Contactado y Perdido no crean tareas.

## Asistente IA

Cuando la IA termina de calificar un lead (edades, ingreso, zona, prepaga de interés) crea una
tarea `QUOTE` "Preparar cotización — lead calificado por la IA" (`source = AI`) y deriva la
conversación a una persona.

## Posibles reglas futuras

1. Lead nuevo sin contactar en X horas → llamar.
2. Cotización sin respuesta en X días → enviar plantilla de seguimiento.
3. Alta aprobada → enviar email de bienvenida automáticamente (hoy es una tarea).
