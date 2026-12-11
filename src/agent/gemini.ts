import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Stage } from "./agents.js";
import { AgentError, type AgentReply } from "./bridge.js";
import type { FiveHour, TokenUsage } from "./usage.js";

export const GEMINI_FAST_MODEL = "gemini-2.5-flash";
export const GEMINI_JUDGE_MODEL = "gemini-2.5-pro";

const FAST_STAGES: ReadonlySet<Stage> = new Set(["scope", "triage", "extract", "keywords"]);

export function geminiModelForStage(stage: Stage, custom?: { fast?: string; judge?: string }): string {
  return FAST_STAGES.has(stage) ? (custom?.fast || GEMINI_FAST_MODEL) : (custom?.judge || GEMINI_JUDGE_MODEL);
}

export function geminiKeyPath(env: Record<string, string | undefined> = process.env): string {
  if (env.MP_GEMINI_KEY_FILE?.trim()) return env.MP_GEMINI_KEY_FILE.trim();
  const home = env.MP_HOME_DIR?.trim() || join(homedir(), ".masterportfolio");
  return join(home, "gemini-key");
}

export function loadGeminiApiKey(env: Record<string, string | undefined> = process.env): string | null {
  const fromEnv = env.GEMINI_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  const file = geminiKeyPath(env);
  if (!existsSync(file)) return null;
  try {
    const v = readFileSync(file, "utf8").trim();
    return v || null;
  } catch {
    return null;
  }
}

export function saveGeminiApiKey(rawKey: string, env: Record<string, string | undefined> = process.env): boolean {
  const file = geminiKeyPath(env);
  const k = rawKey.trim();
  if (!k) {
    try { rmSync(file, { force: true }); } catch { /* ignore */ }
    return false;
  }
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { chmodSync(dir, 0o700); } catch { /* ignore */ }
  writeFileSync(file, k + "\n", { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* ignore */ }
  return true;
}

export class GeminiApiBridge {
  deniedPermissions = 0;
  fiveHour: FiveHour | null = null;
  private apiKey: string | null;
  private fetchFn: typeof fetch;
  private sessionSeq = 0;

  constructor(
    private model: string,
    private opts: { apiKey?: string | null; fetchFn?: typeof fetch; log?: (line: string) => void } = {},
  ) {
    this.apiKey = opts.apiKey ?? loadGeminiApiKey();
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  async start(): Promise<void> {
    if (!this.apiKey) {
      throw new AgentError("auth", "Gemini API 키가 설정되어 있지 않습니다. 설정에서 Google AI Studio API 키를 입력하세요.");
    }
  }

  async newSession(): Promise<string> {
    if (!this.apiKey) throw new AgentError("auth", "Gemini API 키가 설정되어 있지 않습니다.");
    return `gemini-${++this.sessionSeq}`;
  }

  async prompt(sessionId: string, text: string, timeoutMs: number): Promise<AgentReply> {
    if (!this.apiKey) return { ok: false, kind: "auth", detail: "Gemini API 키가 설정되어 있지 않습니다." };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    try {
      const res = await this.fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text }] }],
          generationConfig: { temperature: 0.2 },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const bodyText = await res.text();
      let json: Record<string, unknown> = {};
      try { json = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {}; } catch { /* ignore */ }

      if (!res.ok) {
        const errObj = (json.error ?? {}) as { status?: string; message?: string };
        const msg = errObj.message || bodyText.slice(0, 200) || `HTTP ${res.status}`;
        const status = errObj.status || "";
        if (res.status === 429 || status === "RESOURCE_EXHAUSTED" || /quota|rate.?limit/i.test(msg)) {
          return { ok: false, kind: "rate_limit", detail: msg };
        }
        if (res.status === 401 || res.status === 403 || status === "UNAUTHENTICATED" || status === "PERMISSION_DENIED" || /API[_ ]key/i.test(msg)) {
          return { ok: false, kind: "auth", detail: msg };
        }
        return { ok: false, kind: "other", detail: `Gemini API 오류 (${res.status}): ${msg}` };
      }

      const candidates = Array.isArray(json.candidates) ? json.candidates as Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }> : [];
      const parts = candidates[0]?.content?.parts ?? [];
      const replyText = parts.map((p) => p.text ?? "").join("");
      if (!replyText) {
        const reason = candidates[0]?.finishReason || "empty";
        return { ok: false, kind: "other", detail: `Gemini 응답이 비어 있습니다 (${reason})` };
      }

      const u = (json.usageMetadata ?? {}) as {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        cachedContentTokenCount?: number;
        totalTokenCount?: number;
      };
      const usage: TokenUsage | undefined = typeof u.promptTokenCount === "number" || typeof u.candidatesTokenCount === "number"
        ? {
            inputTokens: u.promptTokenCount ?? 0,
            outputTokens: u.candidatesTokenCount ?? 0,
            cachedReadTokens: u.cachedContentTokenCount ?? 0,
            cachedWriteTokens: 0,
            totalTokens: u.totalTokenCount ?? ((u.promptTokenCount ?? 0) + (u.candidatesTokenCount ?? 0)),
          }
        : undefined;
      this.opts.log?.(`[prompt] session=${sessionId} model=${this.model} chars=${replyText.length}`);
      return usage ? { ok: true, text: replyText, usage } : { ok: true, text: replyText };
    } catch (e) {
      if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
        return { ok: false, kind: "timeout", detail: `${timeoutMs}ms 초과` };
      }
      return { ok: false, kind: "other", detail: e instanceof Error ? e.message : String(e) };
    }
  }

  async stop(): Promise<void> {}
}
