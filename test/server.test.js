import assert from "node:assert/strict";
import { test } from "node:test";
import { renderHtml } from "../src/report.js";
import { build } from "../src/server.js";

const result = { url: "https://example.com/", finalUrl: "https://example.com/", auditedAt: "2026-12-15T08:00:00Z", scores: { performance: 91, accessibility: 80, bestPractices: 100, seo: null },
  metrics: { lcpMs: 1800, tbtMs: 40, cls: 0.02, bytes: 900000 }, needsReview: 1, cookiesBeforeConsent: 2, vendors: [{ name: "Hotjar", kind: "session-replay" }],
  violations: [{ id: "x", impact: "critical", help: "<img src=x onerror=alert(1)>", helpUrl: "https://e.com", count: 1, examples: [{ selector: "a", html: "<script>alert(1)</script>" }] }] };
const post = (app, url, ip = "8.8.8.8") => app.inject({ method: "POST", url: "/api/v1/audit", payload: { url }, remoteAddress: ip });

test("queue flow: 202, poll, report and PDF", async () => {
  const app = build({ run: async () => result });
  const r = await post(app, "https://1.1.1.1/");
  assert.equal(r.statusCode, 202);
  await new Promise((ok) => setTimeout(ok, 20));
  const s = (await app.inject(r.json().status_url)).json();
  assert.equal(s.status, "completed");
  assert.match((await app.inject(s.report_url)).body, /Website audit/);
  assert.equal((await app.inject(s.pdf_url)).rawPayload.subarray(0, 5).toString(), "%PDF-");
  await app.close();
});

test("SSRF attempts get 400 and do not use up the quota; the 4th scan gets 429", async () => {
  const app = build({ run: async () => result });
  for (const u of ["http://127.0.0.1", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd", "x"]) assert.equal((await post(app, u)).statusCode, 400, u);
  for (let i = 0; i < 3; i++) assert.equal((await post(app, "https://1.1.1.1/")).statusCode, 202);
  assert.equal((await post(app, "https://1.1.1.1/")).statusCode, 429);
  assert.equal((await post(app, "https://1.1.1.1/", "8.8.4.4")).statusCode, 202);
  await app.close();
});

test("never more than 2 audits at once, and a failed one does not block the queue", async () => {
  let now = 0, peak = 0, n = 0;
  const app = build({ perHour: 99, run: async () => { peak = Math.max(peak, ++now); await new Promise((ok) => setTimeout(ok, 15)); now--; if (n++ === 0) throw new Error("boom"); return result; } });
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push((await post(app, "https://1.1.1.1/")).json().status_url);
  await new Promise((ok) => setTimeout(ok, 200));
  const st = await Promise.all(ids.map(async (i) => (await app.inject(i)).json().status));
  assert.equal(peak, 2);
  assert.equal(st.filter((s) => s === "completed").length, 4);
  assert.equal(st.filter((s) => s === "failed").length, 1);
  await app.close();
});

test("content from the audited site is escaped in the report", () => {
  for (const l of ["es", "en"]) assert.doesNotMatch(renderHtml(result, l), /<script|<img/);
});