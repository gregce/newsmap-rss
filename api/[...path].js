// Vercel serverless function: Google News RSS proxy.
//
// The client fetches `${API_ROOT}${path}` where API_ROOT defaults to
// `<origin>/api`, so requests arrive here as `/api/rss/headlines/...`. This is
// the serverless equivalent of the `express-http-proxy` mount in server.js: we
// forward the path (minus the `/api` prefix) to https://news.google.com and
// return the body with permissive CORS + short caching.
//
// The literal `api/feed.js` takes routing precedence over this catch-all, so
// `/api/feed` is handled by the feed proxy, not here.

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

  // Strip the leading `/api` so `/api/rss/...` -> `/rss/...`.
  const path = req.url.replace(/^\/api/, "") || "/";
  const target = UPSTREAM + path;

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
