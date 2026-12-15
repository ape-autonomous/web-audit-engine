// POST /api/v1/audit {url, lang?} -> 202 {job_id, status_url}; GET /api/v1/audit/:id; GET /r/:slug(.pdf)
// In-memory queue for the demo. The Queue interface (push/get) is what a Redis-backed version replaces.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import Fastify from "fastify";
import { renderHtml, renderPdf } from "./report.js";
import { BlockedError, checkUrl } from "./ssrf.js";

const WORKER = fileURLToPath(new URL("./audit.js", import.meta.url));
const runWorker = (url, lang) => new Promise((ok, ko) =>
  execFile(process.execPath, [WORKER, url, lang], { timeout: 90_000, maxBuffer: 20e6 }, (e, out, err) => (e ? ko(new Error(err || "the audit did not finish in time")) : ok(JSON.parse(out)))));

export class Queue {
  constructor(run, concurrency = 2, max = 50) { Object.assign(this, { run, concurrency, max, active: 0, high: [], low: [], jobs: new Map() }); }
  push(url, lang, priority = "high") {
    if (this.high.length + this.low.length >= this.max) return null;
    const job = { id: randomBytes(12).toString("hex"), url, lang, status: "queued", created: Date.now() };
    this.jobs.set(job.id, job);
    this[priority].push(job);
    this.next();
    return job;
  }
  next() {
    while (this.active < this.concurrency) {
      const job = this.high.shift() ?? this.low.shift(); // live requests always go before batch work
      if (!job) return;
      this.active++;
      job.status = "running";
      this.run(job.url, job.lang).then((r) => Object.assign(job, { status: "completed", result: r, slug: randomBytes(16).toString("hex") }), (e) => Object.assign(job, { status: "failed", error: e.message }))
        .finally(() => { this.active--; this.next(); });
    }
  }
}

export function build({ run = runWorker, perHour = 3, allow, trustProxy = false, concurrency = 2 } = {}) {
  const app = Fastify({ bodyLimit: 10_000, trustProxy });
  const q = new Queue(run, concurrency);
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [ip, ts] of hits) if (ts.every((t) => now - t > 3600e3)) hits.delete(ip);
    for (const [id, j] of q.jobs) if (now - j.created > 24 * 3600e3) q.jobs.delete(id);
  }, 600e3).unref();
  app.addHook("onClose", async () => clearInterval(sweep));

  app.post("/api/v1/audit", { schema: { body: { type: "object", required: ["url"], additionalProperties: false, properties: { url: { type: "string", maxLength: 2000 }, lang: { enum: ["es", "en"] } } } } }, async (req, rep) => {
    let url;
    try { url = await checkUrl(req.body.url, allow); } catch (e) { return rep.code(400).send({ error: e instanceof BlockedError ? e.message : "the address could not be resolved" }); }
    const recent = (hits.get(req.ip) ?? []).filter((t) => Date.now() - t < 3600e3);
    if (recent.length >= perHour) return rep.code(429).header("retry-after", Math.ceil((3600e3 - (Date.now() - recent[0])) / 1000)).send({ error: "hourly limit reached" });
    const job = q.push(url, req.body.lang ?? "en");
    if (!job) return rep.code(503).header("retry-after", 60).send({ error: "queue full" });
    hits.set(req.ip, [...recent, Date.now()]);
    return rep.code(202).send({ job_id: job.id, status_url: `/api/v1/audit/${job.id}` });
  });
  app.get("/api/v1/audit/:id", async (req, rep) => {
    const j = q.jobs.get(req.params.id);
    if (!j) return rep.code(404).send({ error: "unknown job" });
    return { job_id: j.id, status: j.status, ...(j.error && { error: j.error }), ...(j.slug && { scores: j.result.scores, violations: j.result.violations.length, report_url: `/r/${j.slug}`, pdf_url: `/r/${j.slug}.pdf` }) };
  });
  app.get("/r/:file", async (req, rep) => {
    const m = /^([0-9a-f]{32})(\.pdf)?$/.exec(req.params.file);
    const j = m && [...q.jobs.values()].find((x) => x.slug === m[1]);
    if (!j) return rep.code(404).send({ error: "unknown report" });
    const html = renderHtml(j.result, j.lang);
    rep.header("x-robots-tag", "noindex").header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'");
    if (!m[2]) return rep.type("text/html; charset=utf-8").send(html);
    return rep.type("application/pdf").send((j.pdf ??= await renderPdf(html)));
  });
  return app;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const app = build({ trustProxy: process.env.TRUST_PROXY ? "127.0.0.1" : false });
  console.log(await app.listen({ host: "127.0.0.1", port: Number(process.env.PORT ?? 8787) }));
}