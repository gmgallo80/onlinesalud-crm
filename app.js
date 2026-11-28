/**
 * Entry point for Plesk / Passenger Node.js hosting.
 * Next.js does not ship an app.js — this boots `next` in production.
 *
 * Plesk → Application Startup File: app.js
 * Requires: npm ci && npm run build (so .next exists)
 */
const { createServer } = require("http");
const { parse } = require("url");
const next = require("next");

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
