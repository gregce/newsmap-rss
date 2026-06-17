import { urlize } from '../util';
import { getEnv } from '../env';

const env = getEnv();

/**
 * Base URL of the generic feed proxy. Mirrors how API_ROOT is wired for the
 * Google News source. Configurable via env (server-injected `FEED_PROXY_ROOT`)
 * or the Vite build-time `VITE_FEED_PROXY`, else same-origin `/feed`.
 */
export const FEED_PROXY_ROOT =
  (env && env['FEED_PROXY_ROOT']) ||
  import.meta.env.VITE_FEED_PROXY ||
  (typeof window !== "undefined" ? window.location.origin + "/feed" : "/feed");

/**
 * Build a proxied URL for a target. Supports our own `?url=` proxy as well as
 * user-supplied public CORS proxies. If `proxyBase` contains the `{url}`
 * placeholder it is substituted (encoded); otherwise `url=` is appended.
 *
 * @param {string} target
 * @param {string} [proxyBase]
 */
export function buildProxyUrl(target, proxyBase) {
  const base = proxyBase || FEED_PROXY_ROOT;
  if (base.includes("{url}")) {
    return base.replace("{url}", encodeURIComponent(target));
  }
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}url=${encodeURIComponent(target)}`;
}

/**
 * Fetch a URL through the generic proxy and return the raw text body.
 * @param {string} target
 * @param {string} [proxyBase]
 * @returns {Promise<string>}
 */
export async function proxyFetchText(target, proxyBase) {
  const res = await fetch(buildProxyUrl(target, proxyBase));
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Proxy returned ${res.status}${body ? `: ${body}` : ""}`);
  }
  return res.text();
}

/**
 * @typedef Feed
 * @prop {string} id
 * @prop {string} name
 * @prop {string} url
 * @prop {string} [colour]
 */

/**
 * Fetch and parse a custom RSS/Atom feed, returning the exact shape produced by
 * GoogleNewsRSS.getNews so the rest of the app can render it unchanged.
 *
 * @param {object} options
 * @param {Feed} options.feed
 * @param {string} [options.proxyBase]
 */
export async function getFeed({ feed, proxyBase }) {
  if (!feed || !feed.url) {
    throw new Error("Feed has no URL");
  }

  const text = await proxyFetchText(feed.url, proxyBase);
  const doc = (new DOMParser()).parseFromString(text, "text/xml");

  const parseError = doc.getElementsByTagName("parsererror")[0];
  if (parseError) {
    throw new Error("Could not parse feed (not valid XML)");
  }

  const root = (doc.documentElement && doc.documentElement.nodeName || "").toLowerCase();
  const isAtom = root === "feed";

  const parsed = isAtom ? parseAtom(doc, feed) : parseRss(doc, feed);

  return {
    title: parsed.title || feed.name,
    category: feed.id,
    articles: parsed.articles,
  };
}

/**
 * Adapter so a custom feed can be loaded with the same `{ category }` calling
 * convention as GoogleNewsRSS.getNews. The active board supplies the feed list.
 *
 * @param {object} options
 * @param {string} options.category - the feed id
 * @param {{ feeds: Feed[] }} options.board
 * @param {string} [options.proxyBase]
 */
export async function getNews({ category, board, proxyBase }) {
  const feed = board && board.feeds.find(f => f.id === category);
  if (!feed) {
    throw new Error(`No feed found for category "${category}"`);
  }
  return getFeed({ feed, proxyBase });
}

/**
 * Parse an RSS 2.0 / RSS 1.0 (RDF) document.
 * @param {Document} doc
 * @param {Feed} feed
 */
function parseRss(doc, feed) {
  const channel = doc.getElementsByTagName("channel")[0] || doc.documentElement;
  const title = firstChildText(channel, "title");

  const itemEls = Array.from(doc.getElementsByTagName("item"));
  const seen = new Set();
  const articles = [];

  itemEls.forEach((itemEl, index) => {
    const articleTitle = decodeHtml(firstText(itemEl, "title"));

    let url = firstText(itemEl, "link");
    // RSS <link> is usually text content, but some feeds use an href attribute
    // (e.g. atom:link inside an RSS channel). Fall back to that.
    if (!url) {
      const linkEl = itemEl.getElementsByTagName("link")[0];
      url = linkEl ? attr(linkEl, "href") : "";
    }
    url = resolveUrl(url, feed.url);

    let id = firstText(itemEl, "guid");
    if (!id) id = url;

    if (seen.has(id)) return;
    seen.add(id);

    let publishedAt = parseDate(
      firstText(itemEl, "pubDate") ||
      firstText(itemEl, "date") || // dc:date
      firstText(itemEl, "published") ||
      firstText(itemEl, "updated")
    );

    const description = firstText(itemEl, "description") || firstText(itemEl, "encoded");
    const imageURL = extractImage(itemEl, description, feed.url);

    articles.push(makeArticle({ id, title: articleTitle, url, publishedAt, imageURL, feed, index }));
  });

  return { title, articles };
}

/**
 * Parse an Atom document.
 * @param {Document} doc
 * @param {Feed} feed
 */
function parseAtom(doc, feed) {
  const feedEl = doc.documentElement;
  const title = firstChildText(feedEl, "title");

  const entryEls = Array.from(doc.getElementsByTagName("entry"));
  const seen = new Set();
  const articles = [];

  entryEls.forEach((entryEl, index) => {
    const articleTitle = decodeHtml(firstText(entryEl, "title"));

    const url = resolveUrl(atomLink(entryEl), feed.url);

    let id = firstText(entryEl, "id");
    if (!id) id = url;

    if (seen.has(id)) return;
    seen.add(id);

    const publishedAt = parseDate(
      firstText(entryEl, "published") ||
      firstText(entryEl, "updated")
    );

    const content = firstText(entryEl, "content") || firstText(entryEl, "summary");
    const imageURL = extractImage(entryEl, content, feed.url);

    articles.push(makeArticle({ id, title: articleTitle, url, publishedAt, imageURL, feed, index }));
  });

  return { title, articles };
}

/**
 * Assemble a contract-shaped article. Synthesises a descending timestamp for
 * items missing a date so `time` weighting degrades gracefully (feed order is
 * preserved: earlier items render larger / fresher).
 */
function makeArticle({ id, title, url, publishedAt, imageURL, feed, index }) {
  if (!publishedAt) {
    publishedAt = new Date(Date.now() - index * 60 * 1000).toISOString();
  }

  return {
    id,
    title,
    url,
    publishedAt,
    sources: [{
      id: urlize(feed.name || "feed"),
      name: feed.name || "",
      title,
      url,
    }],
    imageURL: imageURL || "",
  };
}

/**
 * Pick the best link href from an Atom entry: prefer rel="alternate" (or no
 * rel), preferring text/html types.
 * @param {Element} entryEl
 */
function atomLink(entryEl) {
  const links = Array.from(entryEl.getElementsByTagName("link"));
  if (links.length === 0) return "";

  const score = (el) => {
    const rel = attr(el, "rel");
    const type = attr(el, "type");
    let s = 0;
    if (!rel || rel === "alternate") s += 2;
    if (type === "text/html" || !type) s += 1;
    return s;
  };

  let best = links[0];
  let bestScore = -1;
  for (const el of links) {
    const s = score(el);
    if (s > bestScore) { bestScore = s; best = el; }
  }
  return attr(best, "href") || best.textContent || "";
}

/**
 * Find an image URL from an item/entry element. Checks enclosure, media:* and
 * finally the first <img> in the supplied HTML content string.
 * @param {Element} el
 * @param {string} htmlContent
 * @param {string} baseUrl
 */
function extractImage(el, htmlContent, baseUrl) {
  // <enclosure type="image/*" url="...">
  const enclosures = Array.from(el.getElementsByTagName("enclosure"));
  for (const enc of enclosures) {
    const type = attr(enc, "type");
    const url = attr(enc, "url");
    if (url && (!type || type.startsWith("image/"))) {
      return resolveUrl(url, baseUrl);
    }
  }

  // <media:content url="..."> / <media:thumbnail url="...">
  const mediaContent = el.getElementsByTagName("media:content")[0];
  if (mediaContent) {
    const type = attr(mediaContent, "type");
    const medium = attr(mediaContent, "medium");
    const url = attr(mediaContent, "url");
    if (url && (!type || type.startsWith("image/")) && (!medium || medium === "image")) {
      return resolveUrl(url, baseUrl);
    }
  }

  const mediaThumb = el.getElementsByTagName("media:thumbnail")[0];
  if (mediaThumb) {
    const url = attr(mediaThumb, "url");
    if (url) return resolveUrl(url, baseUrl);
  }

  // First <img> in the HTML description/content.
  if (htmlContent) {
    const m = /<img[^>]+src=["']([^"']+)["']/i.exec(htmlContent);
    if (m) return resolveUrl(m[1], baseUrl);
  }

  return "";
}

/* ---------------------------- small helpers ---------------------------- */

/** First descendant element text with the given tag name. */
function firstText(parent, tagName) {
  const el = parent.getElementsByTagName(tagName)[0];
  return el ? (el.textContent || "").trim() : "";
}

/** First *direct child* element text (used for channel/feed titles). */
function firstChildText(parent, tagName) {
  if (!parent) return "";
  for (const child of Array.from(parent.children || [])) {
    if (child.nodeName.toLowerCase() === tagName.toLowerCase()) {
      return decodeHtml((child.textContent || "").trim());
    }
  }
  return decodeHtml(firstText(parent, tagName));
}

/** Read an attribute value safely. */
function attr(el, name) {
  if (!el || !el.attributes) return "";
  const a = el.attributes.getNamedItem(name);
  return a ? (a.textContent || a.value || "") : "";
}

/** Parse a date string to ISO, returning "" when missing/invalid. */
function parseDate(str) {
  if (!str) return "";
  const d = new Date(str);
  if (isNaN(d.getTime())) return "";
  return d.toISOString();
}

/** Resolve a possibly-relative URL against the feed URL. */
function resolveUrl(url, base) {
  if (!url) return "";
  try {
    return new URL(url.trim(), base).href;
  } catch (e) {
    return url.trim();
  }
}

/** Decode the handful of HTML entities feeds commonly double-encode. */
function decodeHtml(str) {
  if (!str) return "";
  const map = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#039;': "'",
    '&apos;': "'",
  };
  return str.replace(/&amp;|&lt;|&gt;|&quot;|&#039;|&apos;/g, m => map[m]);
}
