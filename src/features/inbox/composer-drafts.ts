"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type ComposerDraft = { text: string };

const STORAGE_PREFIX = "onlinesalud:inbox-drafts:v1:";
const MAX_DRAFTS = 50;

function storageKey(userId: string | null): string {
  return `${STORAGE_PREFIX}${userId ?? "anon"}`;
}

function readStore(key: string): Record<string, ComposerDraft> {
  try {
    const raw = window.sessionStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, ComposerDraft> = {};
    for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
      const d = v as Partial<ComposerDraft> | null;
      if (d && typeof d.text === "string") out[id] = { text: d.text };
    }
    return out;
  } catch {
    return {};
  }
}

function writeStore(key: string, drafts: Record<string, ComposerDraft>) {
  try {
    const entries = Object.entries(drafts).filter(([, d]) => d.text);
    window.sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(entries.slice(-MAX_DRAFTS))));
  } catch {
    // Storage full or disabled: drafts stay in memory for this page.
  }
}

/** Per-conversation composer drafts, kept across navigation in this tab. */
export function useComposerDrafts(userId: string | null) {
  const key = storageKey(userId);
  const [drafts, setDrafts] = useState<Record<string, ComposerDraft>>({});
  const [loaded, setLoaded] = useState(false);
  const latest = useRef(drafts);

  useEffect(() => {
    const stored = readStore(key);
    latest.current = stored;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage only exists after hydration
    setDrafts(stored);
    setLoaded(true);
  }, [key]);

  const update = useCallback(
    (conversationId: string, next: ComposerDraft | null) => {
      const copy = { ...latest.current };
      if (next && next.text) copy[conversationId] = next;
      else delete copy[conversationId];
      latest.current = copy;
      setDrafts(copy);
      writeStore(key, copy);
    },
    [key]
  );

  return { drafts, loaded, update, read: (id: string) => latest.current[id] };
}
