"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const SOUND_KEY = "onbroker.newLeadSound";

function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    setTimeout(() => ctx.close().catch(() => undefined), 600);
  } catch {
    /* audio not available */
  }
}

/**
 * Refreshes the server-rendered board every `intervalMs` while the tab is visible,
 * so moves by other sellers show up without reloading. Optional sound when
 * `newCount` grows (a new opportunity arrived).
 */
export function LiveRefresh({ newCount, intervalMs = 30_000 }: { newCount: number; intervalMs?: number }) {
  const router = useRouter();
  const prev = useRef(newCount);
  const [sound, setSound] = useState(false);

  useEffect(() => {
    try {
      setSound(window.localStorage.getItem(SOUND_KEY) === "1");
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    if (newCount > prev.current && sound) beep();
    prev.current = newCount;
  }, [newCount, sound]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [router, intervalMs]);

  return (
    <button
      type="button"
      onClick={() => {
        const next = !sound;
        setSound(next);
        try {
          window.localStorage.setItem(SOUND_KEY, next ? "1" : "0");
        } catch {
          /* storage unavailable */
        }
        if (next) beep();
      }}
      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-3 text-sm"
      title="Aviso sonoro cuando entra una oportunidad nueva"
      aria-pressed={sound}
    >
      {sound ? "🔔 Aviso sonoro" : "🔕 Aviso sonoro"}
    </button>
  );
}
