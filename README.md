# web-audit-engine

Give it a URL and get a speed, accessibility and third-party report as JSON, a web page or a PDF (English or Spanish).

- **Lighthouse** (mobile, simulated slow 4G): performance, accessibility, best practices, SEO, LCP, TBT, CLS.
- **axe-core** through Playwright: WCAG 2.2 A and AA violations with the failing elements.
- **Third parties loaded before consent**: analytics, ad pixels, session recording, chat, accessibility overlays, website vendors.
- **API** with a queue: `POST /api/v1/audit` answers 202 at once, then you poll the status URL.

[Sample report (PDF)](docs/sample-report.pdf): one of our own pages, with the two problems it found.

## SSRF protection

A service that opens any URL a visitor types can be used to reach internal machines. Checking the URL once is not enough: the page can redirect, load subresources or change its DNS answer afterwards. Here **every request the browser makes** goes through a local proxy that resolves the host, rejects private and reserved addresses, and connects to the same IP it just checked. Chrome skips proxies for localhost by default, so `--proxy-bypass-list=<-loopback>` closes that gap too.

The tests start a real internal server and a hostile page that tries to reach it through an image, an iframe, a redirect and `fetch`. The internal server must receive zero requests.

## Run it

Needs Node 22+ and Chrome (or set `CHROME_PATH`).

```
npm install
npm test
node src/audit.js https://example.com en > result.json
node src/report.js result.json report en      # report.html + report.pdf
npm start                                     # API on 127.0.0.1:8787
node bench.js https://site-a.com https://site-b.com   # concurrent run through the API
```

## Measured, 15 December 2026

Five large law-firm home pages sent at once, two audits at a time, on a Windows desktop: four reports with PDF in 15 to 47 seconds. The fifth site answers 403 to automated browsers, so its job ends as `failed` with that reason.

## Limits

- The queue, rate limit and reports live in memory. For production, replace `Queue` with Redis and store results in a database.
- Memory has not been measured inside a capped Linux container yet.
- Automated checks find only part of accessibility problems. A clean report is not proof of WCAG conformity.
- Audit only sites you own or have permission to test at volume.

MIT licence. Built with AI assistance (Claude).