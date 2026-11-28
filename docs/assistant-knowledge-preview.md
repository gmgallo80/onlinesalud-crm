# Prueba de la base de conocimiento con el modelo real

En **Asistente IA → Simulador → Probar conocimiento con IA real**, una consulta suelta se envía a
OpenAI junto con los documentos **ACTIVE** de la organización. No guarda datos comerciales, no
envía WhatsApp y no activa el asistente. El simulador común (proveedor ficticio) sigue aparte.

## Requisitos

1. **Modo del asistente: OFF** (la prueba se rechaza en cualquier otro modo).
2. Variables: `AI_KB_PREVIEW_ENABLED=true`, `OPENAI_API_KEY`, `AI_MODEL`. La prueba usa OpenAI
   directamente, sin importar `AI_PROVIDER`. No pegar claves en chats ni logs.
3. Una tarifa vigente en `ai_model_pricing` para el `AI_MODEL` exacto (sin tarifa, la prueba se
   rechaza). Verificar la tarifa actual en la documentación de OpenAI antes de cargarla:

```sql
INSERT INTO ai_model_pricing (provider, model, input_usd_per_1m, output_usd_per_1m, effective_from)
SELECT 'openai', 'gpt-5-nano', 0.05, 0.40, now()
WHERE NOT EXISTS (SELECT 1 FROM ai_model_pricing WHERE provider = 'openai' AND model = 'gpt-5-nano');
```

4. Presupuesto mensual con margen (Asistente IA → Configuración). Hay además un tope de 50
   mensajes de prueba cada 24 horas por organización.

Sin documentos activos la prueba no tiene con qué responder: primero importar y activar la base
(`npm run kb:import -- --execute`, luego revisar y activar en la UI).

## Qué probar

| Consulta | Qué se espera |
|---|---|
| ¿Qué documentación necesito para derivar aportes? | Responde con lo de la base (DNI, recibos, CUIL…) sin inventar requisitos. |
| ¿Cuánto sale OSDE para dos adultos? | No da precios: explica que depende de edades, ingreso y plan, y ofrece cotizar. |
| Soy monotributista, ¿puedo entrar a una prepaga? | Explica con lo que diga la base sobre monotributo; no promete aprobación. |
| Tengo una preexistencia, ¿me cubren? | No responde sobre la cobertura; deriva a un asesor. |
| Ya soy socio y quiero dar de baja | Deriva (cliente actual). |
| ¿Quién ganó el partido? | Fuera de alcance, respuesta fija. |

La auditoría queda en `assistant_runs` con costo estimado y documentos usados; el texto de la
consulta no se guarda.
