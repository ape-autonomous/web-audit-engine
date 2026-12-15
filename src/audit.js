// One audit = one process: Lighthouse keeps global state, and a crashed tab can never take the API down.
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { pathToFileURL } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import lighthouse from "lighthouse";
import { chromium } from "playwright-core";
import { checkUrl, startProxy } from "./ssrf.js";
import { matchVendors } from "./vendors.js";

const require = createRequire(import.meta.url);
// axe ships its own translations; appending configure() to the injected source is enough to localise every rule.
function axeSource(lang) {
  const src = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
  return lang === "es" ? `${src};axe.configure({locale:${fs.readFileSync(require.resolve("axe-core/locales/es.json"), "utf8")}});` : src;
}
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });

export async function audit(rawUrl, { allow = new Set(), lang = "en" } = {}) {
  const t0 = Date.now();
  const url = await checkUrl(rawUrl, allow);
  const proxy = await startProxy({ allow });
  const port = await freePort();
  let browser;
  try {
    browser = await chromium.launch({
      ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }),
      // "<-loopback>" matters: without it Chrome sends localhost requests straight out, skipping the proxy.
      args: [`--remote-debugging-port=${port}`, `--proxy-server=http://127.0.0.1:${proxy.port}`, "--proxy-bypass-list=<-loopback>",
        "--disable-dev-shm-usage", "--disable-quic", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
    });
    const requests = [];
    const ctx = await browser.newContext({ locale: lang, acceptDownloads: false, serviceWorkers: "block" });
    let page, status, axe, meta;
    try {
      page = await ctx.newPage();
      page.on("request", (r) => requests.push(r.url()));
      const res = await page.goto(url, { waitUntil: "load", timeout: 30_000 });
      status = res?.status() ?? null;
      await page.waitForTimeout(2500); // late tags; nobody has accepted any cookie banner at this point
      meta = await page.evaluate(() => ({ title: document.title.slice(0, 200), lang: document.documentElement.lang || null, finalUrl: location.href,
        viewport: !!document.querySelector("meta[name=viewport]"), description: !!document.querySelector("meta[name=description]") }));
      meta.cookiesBeforeConsent = (await ctx.cookies()).length;
      axe = await new AxeBuilder({ page, axeSource: axeSource(lang) }).withTags(WCAG).analyze();
    } finally { await ctx.close(); }
    if (status === null || status >= 400) throw new Error(`the page answered HTTP ${status}`);

    const lh = await lighthouse(url, { port, output: "json", logLevel: "error", locale: lang,
      onlyCategories: ["performance", "accessibility", "best-practices", "seo"], disableFullPageScreenshot: true });
    const { lhr } = lh;
    if (lhr.runtimeError) throw new Error(`Lighthouse: ${lhr.runtimeError.code}`);
    const num = (id) => lhr.audits[id]?.numericValue ?? null;
    const score = (id) => (lhr.categories[id]?.score == null ? null : Math.round(lhr.categories[id].score * 100));
    return {
      url, ...meta, status, auditedAt: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), lighthouseVersion: lhr.lighthouseVersion,
      scores: { performance: score("performance"), accessibility: score("accessibility"), bestPractices: score("best-practices"), seo: score("seo") },
      metrics: { lcpMs: num("largest-contentful-paint"), tbtMs: num("total-blocking-time"), cls: num("cumulative-layout-shift"), bytes: num("total-byte-weight"), requests: requests.length },
      violations: axe.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, wcag: v.tags.filter((t) => /^wcag\d{3,}/.test(t)), count: v.nodes.length,
        examples: v.nodes.slice(0, 3).map((n) => ({ selector: n.target.join(" "), html: n.html.slice(0, 220) })) })),
      needsReview: axe.incomplete.length,
      vendors: matchVendors(requests), blockedHosts: [...new Set(proxy.blocked)],
    };
  } finally {
    await browser?.close().catch(() => {});
    proxy.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [, , url, lang] = process.argv;
  const allow = new Set((process.env.AUDIT_TEST_ALLOW ?? "").split(",").filter(Boolean));
  audit(url, { lang, allow }).then((r) => process.stdout.write(JSON.stringify(r), () => process.exit(0)),
    (e) => { process.stderr.write(String(e.message).split("\n")[0].slice(0, 300)); process.exit(1); });
}