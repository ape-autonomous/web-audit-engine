// Scorecard as a standalone HTML page and as a PDF. Everything that comes from the audited site is escaped.
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import { chromium } from "playwright-core";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const T = {
  en: { title: "Website audit", on: "Audited on", scores: "Scores out of 100 (mobile)", performance: "Performance", accessibility: "Accessibility", bestPractices: "Best practices", seo: "SEO",
    speed: "Speed on a mid-range phone", lcp: "Main content visible (LCP)", tbt: "Blocked while loading (TBT)", cls: "Layout shift (CLS)", weight: "Page weight", good: "good is", under: "under",
    a11y: "Accessibility problems found (WCAG 2.2 A and AA)", none: "The automated check found no problems.", el: "elements", more: "How to fix it", review: (n) => `${n} more checks need a person to review them.`,
    third: "Third-party services loaded before any consent", cookies: (n) => `Cookies set before accepting any banner: ${n}.`, noThird: "None of the services we look for was loaded.",
    foot: "Automated checks find only part of accessibility problems: this report is not a certificate of conformity or legal advice. Scores vary slightly between runs. Produced with Lighthouse and axe-core by an AI-assisted tool.",
    impact: { critical: "Critical", serious: "Serious", moderate: "Moderate", minor: "Minor" },
    kind: { tracking: "tracking", "tag-manager": "tag manager", "session-replay": "session recording", chat: "chat", "a11y-overlay": "accessibility overlay", "legal-vendor": "legal website vendor", "page-builder": "page builder" } },
  es: { title: "Auditoría web", on: "Auditada el", scores: "Notas sobre 100 (en móvil)", performance: "Velocidad", accessibility: "Accesibilidad", bestPractices: "Buenas prácticas", seo: "SEO",
    speed: "Velocidad en un móvil de gama media", lcp: "Contenido principal visible (LCP)", tbt: "Bloqueo durante la carga (TBT)", cls: "Saltos de la página (CLS)", weight: "Peso de la página", good: "lo bueno es", under: "menos de",
    a11y: "Problemas de accesibilidad (WCAG 2.2, niveles A y AA)", none: "La revisión automática no ha encontrado problemas.", el: "elementos", more: "Cómo arreglarlo (en inglés)", review: (n) => `Hay ${n} comprobaciones más que debe revisar una persona.`,
    third: "Servicios de terceros cargados antes de dar el consentimiento", cookies: (n) => `Cookies creadas antes de aceptar ningún aviso: ${n}.`, noThird: "No se ha cargado ninguno de los servicios que buscamos.",
    foot: "Las revisiones automáticas solo detectan una parte de los problemas de accesibilidad: este informe no es un certificado de conformidad ni asesoramiento jurídico. Las notas varían un poco entre pruebas. Elaborado con Lighthouse y axe-core mediante una herramienta asistida por IA.",
    impact: { critical: "Crítico", serious: "Grave", moderate: "Moderado", minor: "Leve" },
    kind: { tracking: "seguimiento", "tag-manager": "gestor de etiquetas", "session-replay": "grabación de sesiones", chat: "chat", "a11y-overlay": "widget de accesibilidad", "legal-vendor": "proveedor de webs jurídicas", "page-builder": "maquetador" } },
};
const CSS = `*{box-sizing:border-box}body{margin:0;font:15px/1.55 system-ui,"Segoe UI",sans-serif;color:#1c2430;background:#fff}main{max-width:820px;margin:0 auto;padding:32px 24px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:18px;margin:30px 0 10px}.sub{color:#55606f;margin:0;overflow-wrap:anywhere}.scores{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.score{border:1px solid #d5dbe3;border-top:5px solid var(--c);border-radius:6px;padding:12px}.score b{display:block;font-size:34px;line-height:1.1}.score span{font-size:13px;color:#55606f}
table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #e3e8ee;padding:8px 6px 8px 0;vertical-align:top}td:nth-child(2){font-weight:600;white-space:nowrap}td:nth-child(3){color:#55606f}
.v{border-bottom:1px solid #e3e8ee;padding:12px 0;break-inside:avoid}.v p{margin:0 0 4px}.tag{font-size:12px;font-weight:700;color:var(--c)}code{font:12px/1.45 Consolas,monospace;background:#f3f5f8;padding:2px 5px;border-radius:4px;overflow-wrap:anywhere;display:inline-block;max-width:100%}
a{color:#0b5cad}footer{margin-top:32px;font-size:12.5px;color:#55606f}@media(max-width:560px){.scores{grid-template-columns:1fr 1fr}}`;

export function renderHtml(r, lang = "en") {
  const t = T[lang] ?? T.en, loc = lang === "es" ? "es-ES" : "en-GB";
  const n = (x, d = 1) => Number(x).toLocaleString(loc, { maximumFractionDigits: d });
  const color = (s) => (s == null ? "#8892a0" : s >= 90 ? "#11734b" : s >= 50 ? "#a35200" : "#b42318");
  const m = r.metrics, row = (k, v, g) => `<tr><td>${k}</td><td>${v}</td><td>${g ? `${t.good} ${g}` : ""}</td></tr>`;
  const sev = { critical: "#b42318", serious: "#b42318", moderate: "#a35200", minor: "#55606f" };
  const order = ["critical", "serious", "moderate", "minor"];
  return `<!DOCTYPE html><html lang="${lang === "es" ? "es" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t.title}: ${esc(new URL(r.url).hostname)}</title><style>${CSS}</style></head><body><main>
<h1>${t.title}: ${esc(new URL(r.url).hostname)}</h1><p class="sub">${esc(r.finalUrl)} · ${t.on} ${new Date(r.auditedAt).toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" })}</p>
<h2>${t.scores}</h2><div class="scores">${["performance", "accessibility", "bestPractices", "seo"].map((k) => `<div class="score" style="--c:${color(r.scores[k])}"><b>${r.scores[k] ?? "–"}</b><span>${t[k]}</span></div>`).join("")}</div>
<h2>${t.speed}</h2><table>${row(t.lcp, `${n(m.lcpMs / 1000)} s`, `${t.under} ${n(2.5)} s`)}${row(t.tbt, `${n(m.tbtMs, 0)} ms`, `${t.under} 200 ms`)}${row(t.cls, n(m.cls, 2), `${t.under} ${n(0.1)}`)}${row(t.weight, `${n(m.bytes / 1048576)} MB`)}</table>
<h2>${t.a11y}</h2>${r.violations.length ? [...r.violations].sort((a, b) => order.indexOf(a.impact) - order.indexOf(b.impact)).map((v) => `<div class="v"><p><span class="tag" style="--c:${sev[v.impact] ?? "#55606f"}">${t.impact[v.impact] ?? ""}</span> · <b>${esc(v.help)}</b> · ${v.count} ${t.el}</p>${v.examples.slice(0, 2).map((e) => `<p><code>${esc(e.html)}</code></p>`).join("")}<p><a href="${esc(v.helpUrl)}">${t.more}</a></p></div>`).join("") : `<p>${t.none}</p>`}${r.needsReview ? `<p>${t.review(r.needsReview)}</p>` : ""}
<h2>${t.third}</h2>${r.vendors.length ? `<ul>${r.vendors.map((v) => `<li>${esc(v.name)} (${t.kind[v.kind] ?? v.kind})</li>`).join("")}</ul>` : `<p>${t.noThird}</p>`}<p>${t.cookies(r.cookiesBeforeConsent)}</p>
<footer>${t.foot}</footer></main></body></html>`;
}

export async function renderPdf(html) {
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }), args: ["--disable-dev-shm-usage"] });
  try {
    const page = await (await browser.newContext({ javaScriptEnabled: false, offline: true })).newPage();
    await page.setContent(html);
    return await page.pdf({ format: "A4", margin: { top: "10mm", bottom: "12mm", left: "8mm", right: "8mm" }, printBackground: true });
  } finally { await browser.close(); }
}

// node src/report.js result.json out [es|en]  ->  out.html + out.pdf
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [, , src, out, lang = "en"] = process.argv;
  const html = renderHtml(JSON.parse(fs.readFileSync(src, "utf8").replace(/^\uFEFF/, "")), lang);
  fs.writeFileSync(`${out}.html`, html);
  fs.writeFileSync(`${out}.pdf`, await renderPdf(html));
}