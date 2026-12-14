import { isIP } from "node:net";
import { sha256String } from "../core/hash.js";

export type WebEntry = { url: string; title?: string; modifiedMs?: number; preloadedHtml?: string };
export type WebArticle = { url: string; title: string; text: string; hash: string; size: number; modifiedMs: number };

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_ARTICLES = 60;
const DEFAULT_CONCURRENCY = 4;
const MAX_ARTICLE_CHARS = 26_000;
const MIN_ARTICLE_CHARS = 120;

export const isWebUrl = (s: string): boolean => /^https?:\/\//i.test(s.trim());

/** 사설 IP, 루프백, 내부 호스트명을 차단해 SSRF를 방지한다. */
function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  const ver = isIP(h);
  if (ver === 4) {
    const [a, b] = h.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  } else if (ver === 6) {
    if (h === "::1" || h === "::" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("::ffff:127.") || h.startsWith("::ffff:10.") || h.startsWith("::ffff:192.168.")) {
      return true;
    }
  }
  return false;
}

/** 사용자 입력 웹 URL을 검증·정규화한다. 유효하지 않거나 내부망 주소면 null. */
export function normalizeWebUrl(raw: string): string | null {
  let s = raw.trim();
  if (s.length >= 2 && /^(["']).*\1$/s.test(s)) s = s.slice(1, -1).trim();
  if (!s || /\s/.test(s)) return null;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) {
    if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/:?#].*)?$/.test(s)) s = `https://${s}`;
    else return null;
  }
  let u: URL;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (isBlockedHost(u.hostname)) return null;
  u.hash = "";
  return u.href;
}

function decodeEntities(s: string): string {
  const named: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…",
  };
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&([a-zA-Z]+);/g, (m, name) => named[name.toLowerCase()] ?? m);
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function extractTagValue(block: string, tag: string): string | null {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? decodeEntities(m[1]).trim() : null;
}

export function parseRssOrAtom(xml: string, baseUrl: string): WebEntry[] {
  const out: WebEntry[] = [];
  const seen = new Set<string>();
  const add = (rawLink: string | null, title?: string | null, dateStr?: string | null) => {
    if (!rawLink) return;
    let resolved: string;
    try { resolved = new URL(rawLink.trim(), baseUrl).href; } catch { return; }
    const norm = normalizeWebUrl(resolved);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    const ms = dateStr ? Date.parse(dateStr) : NaN;
    out.push({
      url: norm,
      title: title ? stripTags(title) : undefined,
      modifiedMs: Number.isFinite(ms) ? ms : undefined,
    });
  };

  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const b = m[1];
    add(extractTagValue(b, "link") ?? extractTagValue(b, "guid"), extractTagValue(b, "title"), extractTagValue(b, "pubDate"));
  }
  for (const m of xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
    const b = m[1];
    const linkHref = b.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)?.[1]
      ?? b.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']alternate["']/i)?.[1]
      ?? b.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1]
      ?? extractTagValue(b, "id");
    add(linkHref ?? null, extractTagValue(b, "title"), extractTagValue(b, "published") ?? extractTagValue(b, "updated"));
  }
  return out;
}

export function parseSitemap(xml: string, baseUrl: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
    const raw = extractTagValue(m[1], "loc");
    if (!raw) continue;
    let resolved: string;
    try { resolved = new URL(raw.trim(), baseUrl).href; } catch { continue; }
    const norm = normalizeWebUrl(resolved);
    if (!norm || seen.has(norm)) continue;
    const path = new URL(norm).pathname;
    if (path === "/" || /^\/(tag|tags|category|categories|about|rss\.xml|feed\.xml|sitemap\.xml)(\/|$)/i.test(path)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

export function extractHtmlArticle(
  html: string,
  url: string,
  fallbackTitle?: string,
  fallbackDateMs?: number,
): { title: string; text: string; modifiedMs: number } {
  const metaContent = (attr: string, name: string): string | null => {
    const re1 = new RegExp(`<meta\\b[^>]*${attr}=["']${name}["'][^>]*content=["']([^"']+)["']`, "i");
    const re2 = new RegExp(`<meta\\b[^>]*content=["']([^"']+)["'][^>]*${attr}=["']${name}["']`, "i");
    const m = html.match(re1) ?? html.match(re2);
    return m ? decodeEntities(m[1]).trim() : null;
  };
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const title = (metaContent("property", "og:title") ?? (h1 ? stripTags(h1) : null) ?? (titleTag ? stripTags(titleTag) : null) ?? fallbackTitle ?? url).trim();

  const dateRaw = metaContent("property", "article:published_time")
    ?? metaContent("name", "date")
    ?? html.match(/<time\b[^>]*datetime=["']([^"']+)["']/i)?.[1];
  const parsedDate = dateRaw ? Date.parse(dateRaw) : NaN;
  const modifiedMs = Number.isFinite(parsedDate) ? parsedDate : (fallbackDateMs ?? Date.now());

  const articles = [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)].map((m) => m[1]);
  const mainBlock = articles.length === 1 ? articles[0]
    : (html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]
      ?? html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1]
      ?? html);

  const cleaned = mainBlock
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|pre|blockquote|section)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const lines = decodeEntities(cleaned)
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  let bodyText = lines.join("\n");
  if (bodyText.length > MAX_ARTICLE_CHARS) {
    bodyText = `${bodyText.slice(0, 20_000)}\n...\n${bodyText.slice(-5_000)}`;
  }
  const text = `# ${title}\nURL: ${url}\n\n${bodyText}`;
  return { title, text, modifiedMs };
}

async function safeFetchText(
  rawUrl: string,
  fetchFn: typeof fetch,
): Promise<{ url: string; contentType: string; body: string } | null> {
  const norm = normalizeWebUrl(rawUrl);
  if (!norm) return null;
  try {
    const res = await fetchFn(norm, {
      headers: {
        "User-Agent": "MasterPortfolio/0.4 (+https://github.com/be-hum/MasterPortfolio)",
        "Accept": "text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const finalUrl = normalizeWebUrl(res.url || norm);
    if (!finalUrl) return null;
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const body = await res.text();
    return { url: finalUrl, contentType, body };
  } catch {
    return null;
  }
}

function findRssHrefInHtml(html: string, baseUrl: string): string | null {
  for (const m of html.matchAll(/<link\b([^>]+)>/gi)) {
    const attrs = m[1];
    if (!/type=["']application\/(rss|atom)\+xml["']/i.test(attrs)) continue;
    const href = attrs.match(/href=["']([^"']+)["']/i)?.[1];
    if (href) {
      try { return normalizeWebUrl(new URL(href, baseUrl).href); } catch { /* ignore */ }
    }
  }
  return null;
}

function isBlogIndexPath(u: URL): boolean {
  const p = u.pathname.replace(/\/+$/, "") || "/";
  if (p === "/") return true;
  if (/^\/@(?:[^/]+)$/.test(p)) return true; // Velog / Medium profile root
  return /^\/(posts|articles|blog|notes)$/i.test(p);
}

/** 블로그 홈/RSS URL이면 글 목록을 펼치고, 개별 글 URL이면 그 글 1개만 반환한다. */
export async function discoverWebEntries(
  entryUrl: string,
  opts: { fetchFn?: typeof fetch; maxArticles?: number; log?: (s: string) => void } = {},
): Promise<WebEntry[]> {
  const fetchFn = opts.fetchFn ?? fetch;
  const maxArticles = opts.maxArticles ?? DEFAULT_MAX_ARTICLES;
  const norm = normalizeWebUrl(entryUrl);
  if (!norm) return [];

  const u = new URL(norm);
  // Velog 프로필(@handle)은 공식 RSS로 바로 변환 가능
  const velog = u.hostname === "velog.io" ? u.pathname.match(/^\/(@[^/]+)\/?$/) : null;
  if (velog) {
    const rssRes = await safeFetchText(`https://v2.velog.io/rss/${velog[1]}`, fetchFn);
    if (rssRes && /<(rss|feed)\b/i.test(rssRes.body)) {
      const entries = parseRssOrAtom(rssRes.body, rssRes.url).slice(0, maxArticles);
      if (entries.length) return entries;
    }
  }

  const first = await safeFetchText(norm, fetchFn);
  if (!first) { opts.log?.(`[web fetch failed] ${norm}`); return []; }

  const headChunk = first.body.slice(0, 2048);
  if (first.contentType.includes("xml") || /<(rss|feed)\b/i.test(headChunk)) {
    return parseRssOrAtom(first.body, first.url).slice(0, maxArticles);
  }
  if (/<urlset\b/i.test(headChunk)) {
    return parseSitemap(first.body, first.url).slice(0, maxArticles).map((url) => ({ url }));
  }

  // 블로그 메인/목록 페이지면 RSS/Atom/Sitemap에서 글 목록을 찾는다
  const finalU = new URL(first.url);
  if (isBlogIndexPath(finalU)) {
    const candidates = [
      findRssHrefInHtml(first.body, first.url),
      new URL("/rss.xml", finalU.origin).href,
      new URL("/feed.xml", finalU.origin).href,
      new URL("/atom.xml", finalU.origin).href,
      new URL("/rss", finalU.origin).href,
    ].filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i);

    for (const feedUrl of candidates) {
      const feed = await safeFetchText(feedUrl, fetchFn);
      if (!feed) continue;
      if (/<(rss|feed)\b/i.test(feed.body.slice(0, 2048))) {
        const items = parseRssOrAtom(feed.body, feed.url).slice(0, maxArticles);
        if (items.length) {
          opts.log?.(`[web feed] ${feed.url} articles=${items.length}`);
          return items;
        }
      }
    }
    const sm = await safeFetchText(new URL("/sitemap.xml", finalU.origin).href, fetchFn);
    if (sm && /<urlset\b/i.test(sm.body.slice(0, 2048))) {
      const items = parseSitemap(sm.body, sm.url).slice(0, maxArticles).map((url) => ({ url }));
      if (items.length) {
        opts.log?.(`[web sitemap] ${sm.url} articles=${items.length}`);
        return items;
      }
    }
  }

  return [{ url: first.url, preloadedHtml: first.body }];
}

export async function fetchWebArticles(
  entryUrls: string[],
  opts: { fetchFn?: typeof fetch; maxArticlesPerSite?: number; concurrency?: number; log?: (s: string) => void } = {},
): Promise<WebArticle[]> {
  const fetchFn = opts.fetchFn ?? fetch;
  const discovered: WebEntry[] = [];
  const seen = new Set<string>();
  for (const raw of entryUrls) {
    const list = await discoverWebEntries(raw, { fetchFn, maxArticles: opts.maxArticlesPerSite ?? DEFAULT_MAX_ARTICLES, log: opts.log });
    for (const e of list) {
      if (seen.has(e.url)) continue;
      seen.add(e.url);
      discovered.push(e);
    }
  }

  const out: WebArticle[] = [];
  const workers = Math.max(1, Math.min(opts.concurrency ?? DEFAULT_CONCURRENCY, discovered.length));
  let idx = 0;
  const worker = async () => {
    for (;;) {
      const i = idx++;
      if (i >= discovered.length) break;
      const e = discovered[i];
      const html = e.preloadedHtml ?? (await safeFetchText(e.url, fetchFn))?.body;
      if (!html) continue;
      const art = extractHtmlArticle(html, e.url, e.title, e.modifiedMs);
      if (art.text.length < MIN_ARTICLE_CHARS) continue;
      out.push({
        url: e.url,
        title: art.title,
        text: art.text,
        hash: sha256String(art.text),
        size: Buffer.byteLength(art.text, "utf8"),
        modifiedMs: art.modifiedMs,
      });
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  return out;
}
