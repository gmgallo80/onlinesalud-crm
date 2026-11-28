/**
 * Entry point for Plesk / Passenger Node.js hosting.
 * Next.js does not ship an app.js — this boots `next` in production.
 *
 * Plesk → Application Startup File: app.js
 * Requires: npm ci && npm run build (so .next exists)
 */
const { createServer } = require("http");
const { spawnSync } = require("child_process");
const { writeFileSync } = require("fs");
const path = require("path");
const { parse } = require("url");
const next = require("next");

/**
 * One-off server setup with the app's own environment (Plesk only passes the
 * panel's variables to the app process, not to "Run Node.js commands").
 * Set RUN_SETUP_ON_START=true, restart, then remove it. Every step is
 * idempotent: migrations, first ADMIN + catalog + email templates, KB as DRAFT.
 * Output goes to .setup-last.log in the app root (keep the document root on
 * public/ so it is never served).
 */
function runSetupOnStart() {
  if (process.env.RUN_SETUP_ON_START !== "true") return;
  const bin = (name) => path.join(__dirname, "node_modules", ".bin", name);
  const steps = [
    ["migrate", bin("tsx"), ["scripts/migrate.ts"]],
    ["admin", bin("tsx"), ["scripts/create-admin.ts"]],
    ["kb", bin("tsx"), ["scripts/kb-import.ts", "--execute"]],
  ];
  // Passenger's PATH may not include node: the .bin shims use `#!/usr/bin/env node`.
  const env = { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH || ""}` };
  const lines = [`setup ${new Date().toISOString()}`];
  for (const [name, cmd, args] of steps) {
    const r = spawnSync(cmd, args, { cwd: __dirname, env, encoding: "utf8", timeout: 120_000 });
    const out = `${r.stdout || ""}${r.stderr || ""}`.replace(/postgres(ql)?:\/\/[^\s"']+/g, "postgresql://***");
    lines.push(`== ${name}: exit ${r.status}${r.error ? ` (${r.error.message})` : ""}`, out.trim());
    if (name === "migrate" && r.status !== 0) break;
  }
  try {
    writeFileSync(path.join(__dirname, ".setup-last.log"), `${lines.join("\n")}\n`);
  } catch (err) {
    console.error("[onlinesalud-crm] could not write .setup-last.log", err);
  }
  console.log(lines.join("\n"));
}

runSetupOnStart();

const port = Number(process.env.PORT) || 3000;
const hostname = process.env.HOSTNAME || "127.0.0.1";
const app = next({
  dev: false,
  hostname,
  port,
  dir: __dirname,
});
const handle = app.getRequestHandler();

app
  .prepare()
  .then(() => {
    createServer((req, res) => {
      const parsedUrl = parse(req.url, true);
      handle(req, res, parsedUrl);
    }).listen(port, hostname, () => {
      console.log(`[onlinesalud-crm] ready on http://${hostname}:${port}`);
    });
  })
  .catch((err) => {
    console.error("[onlinesalud-crm] failed to start", err);
    process.exit(1);
  });
