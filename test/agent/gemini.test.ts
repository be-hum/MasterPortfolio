import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GEMINI_FAST_MODEL,
  GEMINI_JUDGE_MODEL,
  GeminiApiBridge,
  geminiKeyPath,
  geminiModelForStage,
  loadGeminiApiKey,
  saveGeminiApiKey,
} from "../../src/agent/gemini.js";

const tmpDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("geminiModelForStage", () => {
  it("uses flash for cheap stages and pro for judge/group/review", () => {
    expect(geminiModelForStage("scope")).toBe(GEMINI_FAST_MODEL);
    expect(geminiModelForStage("triage")).toBe(GEMINI_FAST_MODEL);
    expect(geminiModelForStage("extract")).toBe(GEMINI_FAST_MODEL);
    expect(geminiModelForStage("keywords")).toBe(GEMINI_FAST_MODEL);
    expect(geminiModelForStage("judge")).toBe(GEMINI_JUDGE_MODEL);
    expect(geminiModelForStage("group")).toBe(GEMINI_JUDGE_MODEL);
    expect(geminiModelForStage("review")).toBe(GEMINI_JUDGE_MODEL);
    expect(geminiModelForStage("extract", { fast: "custom-flash", judge: "custom-pro" })).toBe("custom-flash");
    expect(geminiModelForStage("judge", { fast: "custom-flash", judge: "custom-pro" })).toBe("custom-pro");
  });
});

describe("gemini key storage", () => {
  it("saves, loads, and clears the key file without exposing env overrides", () => {
    const dir = mkdtempSync(join(tmpdir(), "mp-gem-"));
    tmpDirs.push(dir);
    const env = { MP_HOME_DIR: dir };
    expect(loadGeminiApiKey(env)).toBeNull();
    expect(saveGeminiApiKey("  AIza-test-123  ", env)).toBe(true);
    const keyFile = geminiKeyPath(env);
    expect(readFileSync(keyFile, "utf8").trim()).toBe("AIza-test-123");
    if (process.platform !== "win32") {
      expect(statSync(keyFile).mode & 0o777).toBe(0o600);
    }
    expect(loadGeminiApiKey(env)).toBe("AIza-test-123");
    expect(loadGeminiApiKey({ ...env, GEMINI_API_KEY: "env-override" })).toBe("env-override");
    expect(saveGeminiApiKey("", env)).toBe(false);
    expect(loadGeminiApiKey(env)).toBeNull();
  });
});

describe("GeminiApiBridge", () => {
  it("fails start with auth error when key is missing", async () => {
    const b = new GeminiApiBridge(GEMINI_FAST_MODEL, { apiKey: null });
    await expect(b.start()).rejects.toMatchObject({ kind: "auth" });
  });

  it("returns reply text and normalized usage on 200 OK", async () => {
    let seenHeaders: Record<string, string> = {};
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      seenHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "hello " }, { text: "gemini" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, cachedContentTokenCount: 2, totalTokenCount: 17 },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const b = new GeminiApiBridge(GEMINI_FAST_MODEL, { apiKey: "AIza-secret", fetchFn });
    await b.start();
    const s = await b.newSession();
    const res = await b.prompt(s, "hi", 5000);
    expect(seenHeaders["x-goog-api-key"]).toBe("AIza-secret");
    expect(res).toEqual({
      ok: true,
      text: "hello gemini",
      usage: { inputTokens: 10, outputTokens: 5, cachedReadTokens: 2, cachedWriteTokens: 0, totalTokens: 17 },
    });
  });

  it("maps 429 rate limits and 401/403 auth failures", async () => {
    const b = new GeminiApiBridge(GEMINI_FAST_MODEL, {
      apiKey: "bad-key",
      fetchFn: (async () => new Response(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } }), { status: 429 })) as typeof fetch,
    });
    expect(await b.prompt("s1", "hi", 5000)).toEqual({ ok: false, kind: "rate_limit", detail: "Quota exceeded" });

    const bAuth = new GeminiApiBridge(GEMINI_FAST_MODEL, {
      apiKey: "bad-key",
      fetchFn: (async () => new Response(JSON.stringify({ error: { status: "PERMISSION_DENIED", message: "API key not valid" } }), { status: 403 })) as typeof fetch,
    });
    expect(await bAuth.prompt("s1", "hi", 5000)).toEqual({ ok: false, kind: "auth", detail: "API key not valid" });
  });

  it("maps AbortError/TimeoutError to timeout", async () => {
    const b = new GeminiApiBridge(GEMINI_FAST_MODEL, {
      apiKey: "AIza-secret",
      fetchFn: (async () => {
        const err = new Error("timed out");
        err.name = "TimeoutError";
        throw err;
      }) as typeof fetch,
    });
    expect(await b.prompt("s1", "hi", 123)).toEqual({ ok: false, kind: "timeout", detail: "123ms 초과" });
  });
});
