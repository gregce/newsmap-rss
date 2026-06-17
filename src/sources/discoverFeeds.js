import { proxyFetchText } from './CustomRSS.js';

/**
 * @typedef DiscoveredFeed
 * @prop {string} url   - absolute feed URL
 * @prop {string} title - best-effort display title
 * @prop {"rss"|"atom"|"xml"} type
 */

/**
 * @typedef DiscoverResult
 * @prop {DiscoveredFeed[]} feeds
 * @prop {string} [message] - friendly message when nothing was found
 */

const COMMON_PATHS = [
  "/feed",
  "/rss",
  "/rss.xml",
  "/feed.xml",
  "/atom.xml",
  "/index.xml",
  "/feed/",
  "/?feed=rss2",
];

/**
 * Resolve a pasted address (site URL *or* feed URL) into one or more feeds.
 *
 * Resolution order:
 *   1. Direct feed detection (root element is <rss>/<feed>/<rdf>).
 *   2. <link rel="alternate" type="application/rss+xml|atom+xml"> autodiscovery.
 *   3. Common-path probing (/feed, /rss.xml, ...).
 *
 * All network access goes through the generic proxy.
 *
 * @param {string} siteUrl
 * @param {string} [proxyBase] optional user-supplied proxy override
 * @returns {Promise<DiscoverResult>}
 */
export async function discoverFeeds(siteUrl, proxyBase) {
  const url = normalizeUrl(siteUrl);
  if (!url) {
    return { feeds: [], message: "Please enter a valid web address." };
  }

  let text;
  try {
    text = await proxyFetchText(url, proxyBase);
  } catch (e) {
    return { feeds: [], message: `Couldn't reach that address (${e.message}).` };
  }

  // 1. Is the pasted URL itself a feed?
  const sniff = sniffFeed(text);
  if (sniff) {
    return { feeds: [{ url, title: sniff.title || hostnameOf(url), type: sniff.type }] };
  }

  // 2. <link> autodiscovery from the HTML head.
  const linkFeeds = parseLinkFeeds(text, url);
  if (linkFeeds.length > 0) {
    return { feeds: dedupe(linkFeeds) };
  }

  // 3. Common-path fallback.
  const probed = await probeCommonPaths(url, proxyBase);
  if (probed.length > 0) {
    return { feeds: dedupe(probed) };
  }

  return {
    feeds: [],
    message: "No feed found — paste the RSS URL directly.",
  };
}

/**
 * Detect whether a response body is itself a feed; return its type + title.
 * @param {string} text
 * @returns {{ type: "rss"|"atom"|"xml", title: string } | null}
 */
function sniffFeed(text) {
  if (!text) return null;

  // Cheap pre-check before invoking the parser.
  const head = text.slice(0, 1000).toLowerCase();
  if (!/<rss|<feed|<rdf/.test(head)) {
    // Could still be a feed served with leading whitespace/comments; try parse.
    if (!/<\?xml/.test(head)) return null;
  }

  let doc;
  try {
    doc = (new DOMParser()).parseFromString(text, "text/xml");
  } catch (e) {
    return null;
  }
  if (doc.getElementsByTagName("parsererror")[0]) return null;

  const root = (doc.documentElement && doc.documentElement.nodeName || "").toLowerCase();

  if (root === "feed") {
    return { type: "atom", title: feedTitle(doc) };
  }
  if (root === "rss" || root.endsWith(":rss") || root === "rdf" || root.endsWith(":rdf")) {
    return { type: "rss", title: feedTitle(doc) };
  }
  return null;
}

/** Best-effort feed/channel title. */
function feedTitle(doc) {
  const channel = doc.getElementsByTagName("channel")[0];
  if (channel) {
    const t = directChildText(channel, "title");
    if (t) return t;
  }
  const t = doc.getElementsByTagName("title")[0];
  return t ? (t.textContent || "").trim() : "";
}

function directChildText(parent, tagName) {
  for (const child of Array.from(parent.children || [])) {
    if (child.nodeName.toLowerCase() === tagName.toLowerCase()) {
      return (child.textContent || "").trim();
    }
  }
  return "";
}

/**
 * Parse <link rel="alternate" type="application/(rss|atom)+xml"> from HTML.
 * @param {string} html
 * @param {string} pageUrl
 * @returns {DiscoveredFeed[]}
 */
function parseLinkFeeds(html, pageUrl) {
  let doc;
  try {
    doc = (new DOMParser()).parseFromString(html, "text/html");
  } catch (e) {
    return [];
  }

  const pageTitle = (doc.getElementsByTagName("title")[0] || {}).textContent || "";

  const results = [];
  const links = Array.from(doc.getElementsByTagName("link"));
  for (const link of links) {
    const rel = (link.getAttribute("rel") || "").toLowerCase();
    const type = (link.getAttribute("type") || "").toLowerCase();
    const href = link.getAttribute("href");

    if (!href) continue;
    if (!rel.includes("alternate")) continue;

    let kind = null;
    if (type.includes("rss")) kind = "rss";
    else if (type.includes("atom")) kind = "atom";
    else if (type === "application/xml" || type === "text/xml") kind = "xml";

    if (!kind) continue;

    const abs = resolve(href, pageUrl);
    if (!abs) continue;

    const title = (link.getAttribute("title") || pageTitle || hostnameOf(abs)).trim();
    results.push({ url: abs, title, type: kind });
  }

  return results;
}

/**
 * Probe conventional feed paths and keep the ones that return a valid feed.
 * @param {string} baseUrl
 * @param {string} [proxyBase]
 * @returns {Promise<DiscoveredFeed[]>}
 */
async function probeCommonPaths(baseUrl, proxyBase) {
  const origin = originOf(baseUrl);
  if (!origin) return [];

  const candidates = COMMON_PATHS.map(p => resolve(p, origin)).filter(Boolean);

  const settled = await Promise.allSettled(
    candidates.map(async (candidate) => {
      const body = await proxyFetchText(candidate, proxyBase);
      const sniff = sniffFeed(body);
      if (!sniff) throw new Error("not a feed");
      return { url: candidate, title: sniff.title || hostnameOf(candidate), type: sniff.type };
    })
  );

  return settled
    .filter(r => r.status === "fulfilled")
    .map(r => r.value);
}

/* ------------------------------ helpers ------------------------------ */

function normalizeUrl(input) {
  if (!input) return "";
  let s = input.trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) {
    s = "https://" + s;
  }
  try {
    return new URL(s).href;
  } catch (e) {
    return "";
  }
}

function resolve(href, base) {
  try {
    return new URL(href, base).href;
  } catch (e) {
    return "";
  }
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch (e) {
    return "";
  }
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname;
  } catch (e) {
    return url;
  }
}

/**
 * Normalize a feed URL for dedupe: lowercase host, drop a trailing slash on the
 * path, keep the query. Collapses `/feed` and `/feed/` (the same feed) while
 * keeping `/?feed=rss2` distinct.
 */
function feedKey(url) {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/$/, "");
    return (u.host + path + u.search).toLowerCase();
  } catch (e) {
    return url;
  }
}

function dedupe(feeds) {
  const seen = new Set();
  const out = [];
  for (const f of feeds) {
    const key = feedKey(f.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}
