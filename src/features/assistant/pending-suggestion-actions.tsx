"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { decideSuggestionAction } from "@/features/assistant/actions";

export function PendingSuggestionActions({
  suggestionId,
}: {
  suggestionId: string;
}) {
  const [pending, start] = useTransition();
  const [edit, setEdit] = useState(false);
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  function act(decision: "USED" | "EDITED" | "DISCARDED") {
    start(async () => {
      const res = await decideSuggestionAction({
        suggestionId,
        decision,
        editedBody: decision === "EDITED" ? body : undefined,
      });
      setMsg(res.ok ? "Listo" : res.error);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={pending} onClick={() => act("USED")}>
        Usar
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => setEdit((v) => !v)}
      >
        Editar
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => act("DISCARDED")}
      >
        Descartar
      </Button>
      {edit && (
        <div className="w-full space-y-2">
          <textarea
            className="w-full rounded-md border border-input px-2 py-1 text-sm"
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Texto editado"
          />
          <Button size="sm" disabled={pending} onClick={() => act("EDITED")}>
            Guardar edición
          </Button>
        </div>
      )}
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </div>
  );
}
