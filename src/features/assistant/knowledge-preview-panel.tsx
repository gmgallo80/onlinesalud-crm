"use client";

import { useState, useTransition } from "react";
import { previewKnowledgeAction } from "./knowledge-preview-action";
import { PREVIEW_DAILY_LIMIT, PREVIEW_MAX_TURNS, type PreviewMessage } from "./preview-conversation";

export function KnowledgePreviewPanel() {
  const [text, setText] = useState("¿Qué es la derivación de aportes?");
  const [acknowledged, setAcknowledged] = useState(false);
  const [pending, start] = useTransition();
  const [output, setOutput] = useState<Awaited<ReturnType<typeof previewKnowledgeAction>> | null>(null);
  const [history, setHistory] = useState<PreviewMessage[]>([]);
  const full = history.length >= PREVIEW_MAX_TURNS * 2 || history.reduce((sum, m) => sum + m.content.length, 0) > 40000;

  function submit() {
    setOutput(null);
    start(async () => {
      try {
        const result = await previewKnowledgeAction({ text, acknowledged, history });
        setOutput(result);
        if (result.ok) {
          setHistory([...history, { role: "user", content: text }, { role: "assistant", content: result.result.text }]);
          setText("");
        }
      } catch {
        setOutput({ ok: false, error: "No se pudo completar la prueba." });
      }
    });
  }

  return (
    <section className="space-y-3 rounded-lg border bg-background p-5">
      <h2 className="text-lg font-semibold">Probar conocimiento con IA real</h2>
      <p className="text-sm text-muted-foreground">
        Evalúa una consulta con los documentos activos de la base de conocimiento.
        Funciona con el asistente en OFF. No envía WhatsApp ni crea contactos, oportunidades o tareas.
        Podés continuar la conversación. El historial se conserva en esta pantalla hasta iniciar otra conversación o recargarla.
      </p>
      <div role="log" aria-label="Conversación de prueba" className="space-y-3">
        {history.map((message, index) => <div key={index} className="rounded-md border p-3">
          <p className="text-sm font-semibold">{message.role === "user" ? "Vos" : "Asistente"}</p>
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>)}
      </div>
      <button className="rounded-md border px-4 py-2" disabled={pending} onClick={() => {
        setHistory([]); setText(""); setOutput(null);
      }}>Nueva conversación</button>
      {full && <p role="status">Llegaste al límite de esta conversación. Iniciá una nueva para seguir probando.</p>}
      <label className="block" htmlFor="kb-preview-text">{history.length ? "Tu respuesta" : "Consulta de ejemplo"}</label>
      <textarea id="kb-preview-text" className="min-h-28 w-full rounded-md border p-3" maxLength={4000}
        value={text} onChange={e => setText(e.target.value)} disabled={pending} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} disabled={pending} />
        Entiendo que se enviarán esta conversación y los documentos activos a OpenAI,
        y que la prueba consume crédito de la API. Usaré ejemplos sin datos personales de clientes.
      </label>
      <p className="text-xs text-muted-foreground">
        Hasta {PREVIEW_DAILY_LIMIT} mensajes cada 24 horas por organización, incluidos intentos fallidos, y hasta {PREVIEW_MAX_TURNS} intercambios por conversación.
        Nueva conversación no reinicia el consumo.
        Se aplica el presupuesto mensual configurado. Si falta el consumo, se conserva una estimación preventiva.
      </p>
      <button className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
        disabled={pending || full || !acknowledged || !text.trim()} onClick={submit}>
        {pending ? "Consultando…" : history.length ? "Enviar respuesta" : "Probar con modelo real"}
      </button>
      {output && !output.ok && <p role="alert">{output.error}</p>}
      {output?.ok && (
        <div role="status" className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Modelo: {output.result.model}. Documentos enviados: {output.result.documents.length}.
          </p>
          <details><summary>Ver documentos utilizados</summary>
            <ul>{output.result.documents.map(doc => <li key={doc.id}>{doc.title} · v{doc.version}</li>)}</ul>
          </details>
        </div>
      )}
    </section>
  );
}
