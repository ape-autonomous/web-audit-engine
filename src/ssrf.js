// SSRF protection: every byte the browser requests goes through a local proxy that resolves the host itself,
// rejects private/reserved addresses and connects to the exact IP it validated (no DNS rebinding window).
import dns from "node:dns/promises";
import http from "node:http";
import net from "node:net";

const blocked = new net.BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]])
  blocked.addSubnet(ip, bits, "ipv4");

// Only global unicast IPv6 (2000::/3) is allowed, minus ranges that can embed or tunnel an IPv4 address.
const global6 = new net.BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const bad6 = new net.BlockList();
for (const [ip, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) bad6.addSubnet(ip, bits, "ipv6");

export function isPublicIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) return global6.check(ip, "ipv6") && !bad6.check(ip, "ipv6");
  return false;
}

export class BlockedError extends Error {}

export async function resolvePublic(hostname, allow = new Set()) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (allow.has(host)) return (await dns.lookup(host)).address;
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (!ips.length || !ips.every(isPublicIp)) throw new BlockedError(`address not allowed: ${host}`);
  return ips.find((i) => net.isIPv4(i)) ?? ips[0];
}

export async function checkUrl(raw, allow) {
  let u;
  try { u = new URL(raw); } catch { throw new BlockedError("invalid URL"); }
  if (!["http:", "https:"].includes(u.protocol)) throw new BlockedError("only http and https are allowed");
  if (u.username || u.password) throw new BlockedError("credentials in the URL are not allowed");
  if (!allow?.has(u.hostname) && u.port && !["80", "443"].includes(u.port)) throw new BlockedError("only ports 80 and 443 are allowed");
  await resolvePublic(u.hostname, allow);
  u.hash = "";
  return u.href;
}

export function startProxy({ allow = new Set() } = {}) {
  const log = [];
  const portOk = (host, port) => allow.has(host) || port === 80 || port === 443;
  const deny = (host) => log.push(host);
  const srv = http.createServer(async (req, res) => {
    let u;
    try {
      u = new URL(req.url);
      const port = Number(u.port || 80);
      if (u.protocol !== "http:" || !portOk(u.hostname, port)) throw new BlockedError("port");
      const ip = await resolvePublic(u.hostname, allow);
      const headers = { ...req.headers, host: u.host };
      delete headers["proxy-connection"];
      const up = http.request({ host: ip, port, method: req.method, path: u.pathname + u.search, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      res.on("close", () => up.destroy());
      req.pipe(up);
    } catch (e) {
      if (e instanceof BlockedError) deny(u?.hostname ?? "?");
      res.writeHead(e instanceof BlockedError ? 403 : 502).end();
    }
  });
  srv.on("connect", async (req, client, head) => {
    client.on("error", () => client.destroy());
    let host;
    try {
      const u = new URL(`https://${req.url}`);
      host = u.hostname;
      const port = Number(u.port || 443);
      if (!portOk(host, port)) throw new BlockedError("port");
      const ip = await resolvePublic(host, allow);
      const up = net.connect(port, ip, () => { client.write("HTTP/1.1 200 Connection Established\r\n\r\n"); up.write(head); up.pipe(client); client.pipe(up); });
      up.on("error", () => client.destroy());
      client.on("close", () => up.destroy());
    } catch (e) {
      if (e instanceof BlockedError) deny(host ?? "?");
      client.end(`HTTP/1.1 ${e instanceof BlockedError ? "403 Forbidden" : "502 Bad Gateway"}\r\n\r\n`);
    }
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ port: srv.address().port, blocked: log, close: () => { srv.closeAllConnections(); srv.close(); } })));
}