import { describe, expect, it } from "vitest";
import {
  discoverWebEntries,
  extractHtmlArticle,
  fetchWebArticles,
  normalizeWebUrl,
  parseRssOrAtom,
  parseSitemap,
} from "../../src/extractors/web.js";

describe("normalizeWebUrl", () => {
  it("normalizes valid public URLs and strips fragments", () => {
    expect(normalizeWebUrl("https://computudy-note.is-a.dev/#top")).toBe("https://computudy-note.is-a.dev/");
    expect(normalizeWebUrl("computudy-note.is-a.dev")).toBe("https://computudy-note.is-a.dev/");
    expect(normalizeWebUrl(' "https://example.com/posts/1" ')).toBe("https://example.com/posts/1");
  });

  it("blocks localhost, private IPv4/IPv6, link-local, credentials, and non-http schemes", () => {
    for (const bad of [
      "http://localhost:4317/",
      "http://127.0.0.1:8080/a",
      "http://10.0.0.5/",
      "http://192.168.1.10/",
      "http://172.16.0.1/",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]:3000/",
      "https://user:pass@example.com/",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "not a url",
    ]) {
      expect(normalizeWebUrl(bad)).toBeNull();
    }
  });
});

describe("parseRssOrAtom & parseSitemap", () => {
  it("parses RSS 2.0 items and resolves relative URLs", () => {
    const rss = `<?xml version="1.0"?><rss version="2.0"><channel>
      <item><title>Post &amp; One</title><link>/article/one</link><pubDate>Sun, 08 Nov 2026 00:00:00 GMT</pubDate></item>
      <item><title>Blocked Local</title><link>http://127.0.0.1/secret</link></item>
    </channel></rss>`;
    const items = parseRssOrAtom(rss, "https://computudy-note.is-a.dev/rss.xml");
    expect(items).toEqual([{
      url: "https://computudy-note.is-a.dev/article/one",
      title: "Post & One",
      modifiedMs: Date.parse("Sun, 08 Nov 2026 00:00:00 GMT"),
    }]);
  });

  it("parses Atom entries and sitemaps", () => {
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom">
      <entry><title>Atom Post</title><link rel="alternate" href="https://example.com/a1"/><updated>2026-05-01T00:00:00Z</updated></entry>
    </feed>`;
    expect(parseRssOrAtom(atom, "https://example.com/atom.xml")).toEqual([{
      url: "https://example.com/a1",
      title: "Atom Post",
      modifiedMs: Date.parse("2026-05-01T00:00:00Z"),
    }]);

    const sm = `<urlset><url><loc>https://example.com/</loc></url><url><loc>https://example.com/tag/ai</loc></url><url><loc>https://example.com/posts/p1</loc></url></urlset>`;
    expect(parseSitemap(sm, "https://example.com/sitemap.xml")).toEqual(["https://example.com/posts/p1"]);
  });
});

describe("discoverWebEntries & fetchWebArticles", () => {
  it("discovers RSS from blog home HTML and fetches clean article text", async () => {
    const htmlHome = `<html><head><title>My Blog</title><link rel="alternate" type="application/rss+xml" href="/rss.xml"/></head><body>Home</body></html>`;
    const rssXml = `<rss version="2.0"><channel><item><title>LEA Socket</title><link>https://blog.example/article/lea</link><pubDate>Mon, 26 Jun 2023 00:00:00 GMT</pubDate></item></channel></rss>`;
    const articleHtml = `<html><head><meta property="og:title" content="LEA Socket Chat"/></head><body><nav>Menu</nav><main><article><h1>LEA Socket Chat</h1><p>${"KCMVP LEA CTR encryption socket project details and benchmarks. ".repeat(5)}</p></article></main></body></html>`;

    const fetchFn = (async (url: string) => {
      if (url === "https://blog.example/") return new Response(htmlHome, { status: 200, headers: { "content-type": "text/html" } });
      if (url === "https://blog.example/rss.xml") return new Response(rssXml, { status: 200, headers: { "content-type": "application/rss+xml" } });
      if (url === "https://blog.example/article/lea") return new Response(articleHtml, { status: 200, headers: { "content-type": "text/html" } });
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const articles = await fetchWebArticles(["https://blog.example"], { fetchFn });
    expect(articles).toHaveLength(1);
    expect(articles[0]!.url).toBe("https://blog.example/article/lea");
    expect(articles[0]!.title).toBe("LEA Socket Chat");
    expect(articles[0]!.text).toContain("KCMVP LEA CTR encryption socket project");
    expect(articles[0]!.text).not.toContain("Menu");
    expect(articles[0]!.modifiedMs).toBe(Date.parse("Mon, 26 Jun 2023 00:00:00 GMT"));
  });

  it("treats a deep article URL as a single article even if it has an RSS link in head", async () => {
    const deepHtml = `<html><head><link rel="alternate" type="application/rss+xml" href="/rss.xml"/></head><body><article><h1>Deep</h1><p>${"Detailed writeup content here. ".repeat(8)}</p></article></body></html>`;
    let rssCalls = 0;
    const fetchFn = (async (url: string) => {
      if (url.endsWith("/rss.xml")) { rssCalls++; return new Response("", { status: 200 }); }
      return new Response(deepHtml, { status: 200, headers: { "content-type": "text/html" } });
    }) as typeof fetch;

    const entries = await discoverWebEntries("https://blog.example/article/deep-1", { fetchFn });
    expect(rssCalls).toBe(0);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.url).toBe("https://blog.example/article/deep-1");
  });
});

describe("extractHtmlArticle", () => {
  it("strips boilerplate tags and caps oversized pages", () => {
    const longBody = "<p>" + "x".repeat(30_000) + "</p>";
    const html = `<html><head><title>Big Page</title></head><body><header>NAV</header><script>alert(1)</script><article>${longBody}</article></body></html>`;
    const r = extractHtmlArticle(html, "https://example.com/big");
    expect(r.text).toContain("# Big Page");
    expect(r.text).not.toContain("NAV");
    expect(r.text).not.toContain("alert(1)");
    expect(r.text.length).toBeLessThan(27_000);
  });
});

import { afterEach, vi } from "vitest";
import { rm, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkTmp } from "../helpers/tmp.js";
import { defaultConfig, saveConfig } from "../../src/config/config.js";
import { runScan } from "../../src/commands/scan.js";
import { checkConsistency } from "../../src/store/reconcile.js";

const tmpDirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  delete process.env.MP_OUTPUT_DIR;
  await Promise.all(tmpDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("runScan with scanUrls", () => {
  it("extracts web articles into web file cards, keeps reconcile happy, and skips unchanged URLs on rescan", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const out = await mkTmp("mp-web-out-");
    tmpDirs.push(out);
    const c = defaultConfig({ university: { input: "", keywords: [] }, scanFolders: [], scanUrls: ["https://computudy-note.is-a.dev/"], agent: "claude" });
    const TSX = pathToFileURL(resolve("node_modules/tsx/dist/loader.mjs")).href;
    const FAKE = resolve("test/fake-agent/fake-agent.ts");
    c.agents.claude = { command: process.execPath, args: ["--import", TSX, FAKE], env: { FAKE_AGENT_SCENARIO: "ok", FAKE_AGENT_STATE: join(out, "calls") } };
    await saveConfig(out, c);
    process.env.MP_OUTPUT_DIR = out;

    const webFetcher = async () => [{
      url: "https://computudy-note.is-a.dev/article/eureka-project",
      title: "유레카 프로젝트",
      text: "# 유레카 프로젝트\n연락처 010-1234-5678 " + "블록암호 분석 경험 ".repeat(20),
      hash: "webhash-1",
      size: 512,
      modifiedMs: Date.UTC(2023, 5, 26),
    }];

    const r1 = await runScan({ yes: true, triage: false, webFetcher });
    expect(r1.code).toBe(0);
    expect(r1.report?.created).toHaveLength(1);
    const files = await readdir(join(out, "files"));
    expect(files).toHaveLength(1);
    const cardText = await readFile(join(out, "files", files[0]!), "utf8");
    expect(cardText).toContain("format: web");
    expect(cardText).toContain("source: https://computudy-note.is-a.dev/article/eureka-project");

    // reconcile must NOT flag web URLs as missing local files
    const recon = await checkConsistency(out);
    expect(recon.issues).toEqual([]);

    // second scan with unchanged hash creates 0 new cards
    const r2 = await runScan({ yes: true, triage: false, webFetcher });
    expect(r2.code).toBe(0);
    expect(r2.report?.created).toEqual([]);
  });
});
