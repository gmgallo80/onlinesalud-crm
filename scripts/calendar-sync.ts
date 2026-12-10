/**
 * Google Calendar sync — one bounded pass, meant for a Plesk scheduled task
 * every minute:
 *   npm run calendar:sync
 *
 * Separate from `jobs:worker` (which processes AI assistant jobs). Without
 * GOOGLE_CALENDAR_* credentials it exits without doing anything. A normal pass
 * never discards tokens because of a decryption problem.
 *
 * Only after a deliberate rotation of GOOGLE_CALENDAR_TOKEN_KEY (no sync pass
 * in either mode):
 *   npm run calendar:sync -- --accept-new-key              report only, changes nothing
 *   npm run calendar:sync -- --accept-new-key --confirm=N  N = "no descifrables" from the report
 */
import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local" });

import { db, isDbConfigured } from "@/db";
import { logger } from "@/lib/logger";
import { acceptNewTokenKey, inspectTokenKey, runCalendarSyncOnce } from "@/services/calendar-worker";
import { googleDepsFromEnv } from "@/services/google-access";

async function acceptNewKey(tokenKey: string, confirmArg: string | undefined) {
  const report = await inspectTokenKey(db, tokenKey);
  console.log(`Conexiones activas: ${report.active}. Descifrables con la clave actual: ${report.readable}. No descifrables: ${report.unreadable.length}.`);
  for (const c of report.unreadable) console.log(`  - ${c.googleEmail ?? "(sin email)"} · conexión ${c.connectionId}`);
  if (!confirmArg) {
    console.log(
      [
        "No se modificó nada.",
        "Con --confirm=<no descifrables>, SOLO esas conexiones pasan a 'Requiere reconexión' y se descartan sus tokens cifrados ilegibles.",
        "Se conservan la conexión, la cuenta de Google, el calendario «Opciones de Salud CRM», las citas, el historial y los eventos ya creados en Google.",
        "El permiso en Google no se revoca (el token no se puede leer): cada usuario reconecta desde Agenda → Google Calendar.",
        "Si la clave correcta es la anterior, NO confirmar: restaurarla en el panel y en la tarea programada.",
      ].join("\n")
    );
    return;
  }
  const expected = Number(confirmArg.slice("--confirm=".length));
  if (!Number.isInteger(expected) || expected < 0) throw new Error("--confirm debe ser la cantidad de conexiones no descifrables del informe.");
  const changed = await acceptNewTokenKey(db, tokenKey, expected);
  logger.info("calendar.accept_new_key", { changed });
  console.log(`Listo: ${changed} conexión(es) pasaron a 'Requiere reconexión'. No se sincronizó nada en esta ejecución.`);
}

async function main() {
  if (!isDbConfigured()) {
    console.error("DATABASE_URL required");
    process.exit(1);
  }
  const deps = googleDepsFromEnv();
  if (!deps) {
    console.log("Google Calendar no configurado: nada que sincronizar.");
    return;
  }
  if (process.argv.includes("--accept-new-key")) {
    await acceptNewKey(deps.config.tokenKey, process.argv.find((a) => a.startsWith("--confirm=")));
    return;
  }
  const summary = await runCalendarSyncOnce(db, deps);
  logger.info("calendar.sync.done", summary);
  console.log(JSON.stringify(summary));
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : "calendar sync failed");
    process.exit(1);
  });
