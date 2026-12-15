// Acceptance run: N concurrent audits through the real API. node bench.js url1 url2 ...
import os from "node:os";
import { build } from "./src/server.js";
const app = build({ perHour: 99 });
const base = await app.listen({ host: "127.0.0.1", port: 0 });
const free0 = os.freemem(); let low = free0;
const mem = setInterval(() => (low = Math.min(low, os.freemem())), 250);
const t0 = Date.now();
const bad = await fetch(base + "/api/v1/audit", { method: "POST", headers: { "content-type": "application/json" }, body: '{"url":"http://127.0.0.1/"}' });
console.log("SSRF http://127.0.0.1/ ->", bad.status);
await Promise.all(process.argv.slice(2).map(async (url) => {
  const j = await (await fetch(base + "/api/v1/audit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) })).json();
  let s; do { await new Promise((r) => setTimeout(r, 500)); s = await (await fetch(base + j.status_url)).json(); } while (["queued", "running"].includes(s.status));
  const sec = ((Date.now() - t0) / 1000).toFixed(0);
  const pdf = s.pdf_url ? (await (await fetch(base + s.pdf_url)).arrayBuffer()).byteLength : 0;
  console.log(`${sec}s`, url, s.status, s.error ?? JSON.stringify(s.scores), "violations", s.violations, "pdf", pdf);
}));
clearInterval(mem);
console.log("peak extra RAM (MB):", Math.round((free0 - low) / 1048576));
await app.close();
