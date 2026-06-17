// Vercel serverless function: generic CORS proxy for custom RSS/Atom feeds and
// feed auto-discovery (HTML pages). Reached at /feed via the rewrite in
// vercel.json. Reuses the exact same handler as the Express server (server.js)
// and the Vite dev server (vite.config.js), so the SSRF guard, redirect
// re-validation and 5 MB response cap are identical across all three.
//
// feedProxyMiddleware reads the target from `?url=` on req.url, so the function
// path prefix (/api/feed) is irrelevant to it.
const { feedProxyMiddleware } = require("../feedProxy.js");

module.exports = (req, res) => feedProxyMiddleware(req, res);
