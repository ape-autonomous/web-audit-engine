import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { audit } from "../src/audit.js";
import { checkUrl, isPublicIp, startProxy } from "../src/ssrf.js";

test("private and reserved addresses are rejected", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::"]) assert.equal(isPublicIp(ip), false, ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"]) assert.equal(isPublicIp(ip), true, ip);
});

test("tricky URLs are rejected before a browser starts", async () => {
  for (const u of ["http://127.0.0.1/", "http://localhost/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "file:///etc/passwd", "ftp://example.com/",
    "http://user:pw@example.com/", "http://example.com:8080/", "javascript:alert(1)", "nope"]) await assert.rejects(checkUrl(u), undefined, u);
});

test("the proxy refuses loopback even if asked directly", async () => {
  const p = await startProxy();
  const code = await new Promise((ok) => http.get({ host: "127.0.0.1", port: p.port, path: "http://127.0.0.1:80/" }, (r) => { r.resume(); ok(r.statusCode); }));
  p.close();
  assert.equal(code, 403);
});

test("a page cannot reach internal services through subresources or redirects", async () => {
  let hits = 0;
  const secret = http.createServer((_, r) => { hits++; r.end("secret"); }).listen(0, "127.0.0.1");
  await new Promise((ok) => secret.once("listening", ok));
  const sp = secret.address().port;
  const site = http.createServer((q, r) => {
    if (q.url === "/jump") return r.writeHead(302, { location: `http://127.0.0.1:${sp}/jump` }).end();
    r.setHeader("content-type", "text/html");
    r.end(`<html><head><title>t</title></head><body><h1>Hi</h1><img src="http://127.0.0.1:${sp}/a.png"><img src="/jump"><iframe src="http://127.0.0.1:${sp}/f"></iframe><script>fetch("http://[::1]:${sp}/x").catch(()=>{})</script></body></html>`);
  }).listen(0, "localhost");
  await new Promise((ok) => site.once("listening", ok));
  try {
    const r = await audit(`http://localhost:${site.address().port}/`, { allow: new Set(["localhost"]) });
    assert.equal(hits, 0, "the internal service was reached");
    assert.ok(r.blockedHosts.includes("127.0.0.1"));
    const ids = r.violations.map((v) => v.id);
    assert.ok(ids.includes("image-alt") && ids.includes("html-has-lang"), ids.join());
    assert.equal(typeof r.scores.performance, "number");
  } finally { secret.close(); site.closeAllConnections(); site.close(); }
});