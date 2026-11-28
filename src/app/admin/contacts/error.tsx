"use client";
export default function ContactError({ reset }: { reset: () => void }) {
  return <div role="alert" className="rounded-xl border bg-white p-8"><h2 className="text-lg font-semibold">No pudimos cargar esta información</h2><p className="my-3 text-sm text-slate-600">Revisá tu acceso y la conexión. Si el panel se acaba de actualizar, verificá que se hayan aplicado las migraciones.</p><button onClick={reset} className="rounded-lg bg-sky-700 px-4 py-2 text-white">Reintentar</button></div>;
}
