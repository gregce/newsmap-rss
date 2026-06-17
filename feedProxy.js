/**
 * Generic CORS proxy for arbitrary RSS/Atom feeds and HTML pages.
 *
 * Shared between the production Express server (`server.js`) and the Vite dev
 * server (`vite.config.js`) so the "/feed?url=" endpoint behaves identically in
 * both. Written as CommonJS so it can be `require`d from either context.
 *
 * Security: this is an SSRF-sensitive surface (it fetches a user-supplied URL on
 * the server), so we only allow http/https, reject requests whose host resolves
 * to a private/loopback/link-local address, and cap the response size.
 */

const dns = require("dns").promises;
const net = require("net");

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB cap
const FETCH_TIMEOUT = 15 * 1000; // 15 s

/**
 * @param {string} ip
 * @returns {boolean} true if the IP is private/loopback/link-local/reserved
 */
function isPrivateIP(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // loopback
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // link-local 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true; // loopback / unspecified
    if (lower.startsWith("fe80")) return true; // link-local
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // unique local
    // IPv4-mapped IPv6 (::ffff:a.b.c.d)
    const mapped = lower.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIP(mapped[1]);
    return false;
  }

  return false;
}

/**
 * Validate a target URL and confirm none of its resolved addresses are private.
 * @param {string} rawUrl
 * @returns {Promise<URL>} the parsed URL when allowed
 * @throws {Error} with a `.statusCode` when the target is rejected
 */
async function assertAllowedTarget(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch (e) {
    const err = new Error("Invalid url");
    err.statusCode = 400;
    throw err;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    const err = new Error("Only http and https are allowed");
    err.statusCode = 400;
    throw err;
  }

  const host = url.hostname;

  // Reject obvious local names early.
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    const err = new Error("Target host is not allowed");
    err.statusCode = 403;
    throw err;
  }

  // If it's a literal IP, check it directly; otherwise resolve and check all.
  let addresses;
  if (net.isIP(host)) {
    addresses = [host];
  } else {
    try {
      const records = await dns.lookup(host, { all: true });
      addresses = records.map(r => r.address);
    } catch (e) {
      const err = new Error("Could not resolve host");
      err.statusCode = 502;
      throw err;
    }
  }

  if (addresses.length === 0 || addresses.some(isPrivateIP)) {
    const err = new Error("Target host is not allowed");
    err.statusCode = 403;
    throw err;
  }

  return url;
}

/**
 * Read a fetch Response body with a hard size cap.
 * @param {Response} response
 * @returns {Promise<Buffer>}
 */
async function readCapped(response) {
  const reader = response.body && response.body.getReader ? response.body.getReader() : null;

  if (!reader) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > MAX_BYTES) throw sizeError();
    return buf;
  }

  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) {
      try { await reader.cancel(); } catch (e) { /* ignore */ }
      throw sizeError();
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

function sizeError() {
  const err = new Error("Response too large");
  err.statusCode = 502;
  return err;
}

/**
 * Connect/Express compatible middleware handling GET /feed?url=<encoded url>.
 * Mounted at "/feed" in both servers, so `req.url` looks like "/?url=...".
 *
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 */
async function feedProxyMiddleware(req, res) {
  // Always advertise CORS so the browser can read the proxied body.
  res.setHeader("access-control-allow-origin", "*");

  let target;
  try {
    const parsed = new URL(req.url, "http://localhost");
    target = parsed.searchParams.get("url");
  } catch (e) {
    target = null;
  }

  if (!target) {
    res.statusCode = 400;
    res.setHeader("content-type", "text/plain");
    res.end("Missing url parameter");
    return;
  }

  let url;
  try {
    url = await assertAllowedTarget(target);
  } catch (e) {
    res.statusCode = e.statusCode || 400;
    res.setHeader("content-type", "text/plain");
    res.end(e.message || "Rejected");
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);

  try {
    const upstream = await fetchGuarded(url, controller.signal);

    const body = await readCapped(upstream);

    res.statusCode = upstream.status;

    // Harden the response so the proxy can never be used to execute attacker
    // HTML/JS in the app's own origin (it serves arbitrary remote pages for
    // feed auto-discovery). Consumers read the body via fetch().text(), so none
    // of this affects parsing — it only neutralises direct navigation/embedding.
    const upstreamType = (upstream.headers.get("content-type") || "").toLowerCase();
    res.setHeader("content-type", isFeedContentType(upstreamType)
      ? upstream.headers.get("content-type")
      : "text/plain; charset=utf-8");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-disposition", "attachment");
    res.setHeader("content-security-policy", "default-src 'none'; sandbox");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader("cache-control", "max-age=300");
    res.end(body);
  } catch (e) {
    res.statusCode = e.statusCode || 502;
    res.setHeader("content-type", "text/plain");
    res.end("Feed proxy error: " + (e.message || "fetch failed"));
  } finally {
    clearTimeout(timer);
  }
}

/** XML/feed content types that may be served through with their real type. */
function isFeedContentType(type) {
  return (
    type.includes("application/rss+xml") ||
    type.includes("application/atom+xml") ||
    type.includes("application/xml") ||
    type.includes("text/xml") ||
    type.includes("application/rdf+xml")
  );
}

/**
 * Fetch following redirects MANUALLY, re-running the SSRF guard on every hop so
 * a permitted public URL cannot 30x-redirect us to an internal target. (With
 * `redirect: "follow"` only the initial URL would be validated.)
 *
 * @param {URL} startUrl already-validated initial target
 * @param {AbortSignal} signal
 */
async function fetchGuarded(startUrl, signal) {
  const MAX_REDIRECTS = 5;
  const headers = {
    // A UA + generic Accept improves compatibility with feed hosts.
    "user-agent": "NewsMapJS-FeedProxy/1.0 (+https://github.com/ijmacd/newsmap-js)",
    "accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8",
  };

  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const resp = await fetch(current.href, { signal, redirect: "manual", headers });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get("location");
      if (!location) return resp; // nothing to follow; treat as final
      let next;
      try {
        next = new URL(location, current);
      } catch (e) {
        const err = new Error("Invalid redirect location");
        err.statusCode = 502;
        throw err;
      }
      // Re-validate the redirect target before following it.
      current = await assertAllowedTarget(next.href);
      continue;
    }

    return resp;
  }

  const err = new Error("Too many redirects");
  err.statusCode = 502;
  throw err;
}

module.exports = { feedProxyMiddleware, assertAllowedTarget, isPrivateIP, MAX_BYTES };
