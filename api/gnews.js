// Vercel serverless function: Google News RSS proxy.
//
// Reached via the `/api/(.*)` rewrite in vercel.json, which forwards the
// original path as the `gpath` query param (rewrites handle multi-segment
// paths, which a zero-config `/api/[...slug].js` catch-all does not). The
// rest of the query string (Google's own hl/gl/ceid params) is preserved by
// the rewrite, so we strip `gpath` and forward everything else.
//
// This is the serverless equivalent of the `express-http-proxy` mount in
// server.js. The literal `api/feed.js` is matched by the filesystem before
// this rewrite fires, so the custom-feed proxy is unaffected.

const UPSTREAM = "https://news.google.com";

module.exports = async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("content-type", "text/plain");
    res.end("Method not allowed");
    return;
  }

  const parsed = new URL(req.url, "http://localhost");
  const gpath = (parsed.searchParams.get("gpath") || "").replace(/^\/+/, "");
  parsed.searchParams.delete("gpath");
  const qs = parsed.searchParams.toString();
  const target = `${UPSTREAM}/${gpath}${qs ? "?" + qs : ""}`;

  try {
    const upstream = await fetch(target, {
      method: "GET",
      headers: {
        // Mirror the Vite dev proxy: present as a same-site News request.
        referer: UPSTREAM + "/",
        "user-agent": req.headers["user-agent"] || "newsmap-rss",
        accept: req.headers["accept"] || "*/*",
      },
      redirect: "follow",
    });

    const body = Buffer.from(await upstream.arrayBuffer());

    res.statusCode = upstream.status;
    const type = upstream.headers.get("content-type");
    if (type) res.setHeader("content-type", type);
    res.setHeader("cache-control", "max-age=300");
    res.end(body);
  } catch (e) {
    res.statusCode = 502;
    res.setHeader("content-type", "text/plain");
    res.end("Upstream fetch failed: " + (e && e.message ? e.message : String(e)));
  }
};
