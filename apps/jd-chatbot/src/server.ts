import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { chatWithJdBot, type ChatMessage, type ChatMode, type FetchLike } from "./client.js";
import { isValidUserId, resolveChatbotConfig, type ChatbotConfig } from "./config.js";
import { renderChatUi } from "./ui.js";

const MAX_BODY = 256 * 1024;

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const digest = (s: string) => createHash("sha256").update(s).digest();
const sameToken = (a: unknown, b: string) => typeof a === "string" && timingSafeEqual(digest(a), digest(b));

function send(res: ServerResponse, status: number, body: unknown, type = "application/json; charset=utf-8") {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'",
  });
  res.end(text);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        req.destroy();
        reject(new HttpError(413, "본문이 너무 큽니다(최대 256KB)."));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", resolve);
    req.on("error", reject);
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "JSON 형식이 아닙니다.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "요청 본문은 JSON 객체여야 합니다.");
  }
  return parsed as Record<string, unknown>;
}

const ALLOWED_CHAT_KEYS = new Set(["jdText", "question", "messages", "mode", "userId"]);

function validateChatPayload(raw: Record<string, unknown>): {
  jdText?: string;
  question?: string;
  messages?: ChatMessage[];
  mode?: ChatMode;
  userId?: string;
} {
  for (const k of Object.keys(raw)) {
    if (!ALLOWED_CHAT_KEYS.has(k)) throw new HttpError(400, `허용되지 않는 필드입니다: ${k}`);
  }
  let jdText: string | undefined;
  if (raw.jdText !== undefined) {
    if (typeof raw.jdText !== "string" || raw.jdText.length > 100_000) {
      throw new HttpError(400, "jdText는 100,000자 이하 문자열이어야 합니다.");
    }
    jdText = raw.jdText;
  }
  let question: string | undefined;
  if (raw.question !== undefined) {
    if (typeof raw.question !== "string" || raw.question.length > 20_000) {
      throw new HttpError(400, "question은 20,000자 이하 문자열이어야 합니다.");
    }
    question = raw.question;
  }
  let messages: ChatMessage[] | undefined;
  if (raw.messages !== undefined) {
    if (!Array.isArray(raw.messages) || raw.messages.length > 50) {
      throw new HttpError(400, "messages는 최대 50개의 배열이어야 합니다.");
    }
    messages = raw.messages.map((m) => {
      if (!m || typeof m !== "object" || Array.isArray(m)) throw new HttpError(400, "잘못된 message 항목입니다.");
      const item = m as Record<string, unknown>;
      if ((item.role !== "user" && item.role !== "assistant") || typeof item.text !== "string" || !item.text.trim() || item.text.length > 100_000) {
        throw new HttpError(400, "message의 role 또는 text가 올바르지 않습니다.");
      }
      return { role: item.role, text: item.text };
    });
  }
  let mode: ChatMode | undefined;
  if (raw.mode !== undefined) {
    if (raw.mode !== "fast" && raw.mode !== "reasoning") {
      throw new HttpError(400, "mode는 fast 또는 reasoning이어야 합니다.");
    }
    mode = raw.mode;
  }
  let userId: string | undefined;
  if (raw.userId !== undefined) {
    if (typeof raw.userId !== "string" || !isValidUserId(raw.userId)) {
      throw new HttpError(400, "유효하지 않은 userId입니다.");
    }
    userId = raw.userId;
  }
  if (!jdText?.trim() && !question?.trim() && (!messages || !messages.length)) {
    throw new HttpError(400, "jdText 또는 question을 입력하세요.");
  }
  return { jdText, question, messages, mode, userId };
}

export type ChatServerOptions = {
  port?: number;
  token?: string;
  config?: () => ChatbotConfig | null;
  fetchFn?: FetchLike;
};

/** Start standalone local JD Chatbot HTTP server bound strictly to 127.0.0.1. */
export async function startChatServer(opts: ChatServerOptions = {}): Promise<{ port: number; url: string; token: string; close(): Promise<void> }> {
  const token = opts.token ?? randomBytes(32).toString("hex");
  const getConfig = opts.config ?? (() => resolveChatbotConfig());
  let port = 0;

  const server = createServer((req, res) => {
    (async () => {
      const host = req.headers.host;
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
        throw new HttpError(403, "허용되지 않는 Host입니다.");
      }
      const method = req.method ?? "GET";
      const path = (req.url ?? "/").split("?")[0];

      if ((path === "/" || path === "/index.html") && method === "GET") {
        return send(res, 200, renderChatUi(token), "text/html; charset=utf-8");
      }
      if (path.startsWith("/api/")) {
        if (!sameToken(req.headers["x-jd-token"], token)) {
          throw new HttpError(401, "토큰이 올바르지 않습니다.");
        }
        if (path === "/api/status" && method === "GET") {
          const cfg = getConfig();
          return send(res, 200, cfg
            ? { ok: true, configured: true, userId: cfg.userId, region: cfg.region }
            : { ok: true, configured: false, userId: null, region: null });
        }
        if (path === "/api/chat" && method === "POST") {
          const cfg = getConfig();
          if (!cfg) throw new HttpError(400, ".env 설정(MP_API_BASE_URL, MP_API_KEY, MP_USER_ID)이 없습니다.");
          const payload = validateChatPayload(await readJsonBody(req));
          try {
            const reply = await chatWithJdBot(cfg, payload, opts.fetchFn);
            return send(res, 200, { ok: true, ...reply });
          } catch (e) {
            throw new HttpError(502, e instanceof Error ? e.message : String(e));
          }
        }
      }
      throw new HttpError(404, "없는 경로입니다.");
    })().catch((e) => {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof HttpError) send(res, e.status, { error: e.message });
      else send(res, 500, { error: `서버 오류: ${e instanceof Error ? e.message : String(e)}` });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? 0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;

  return {
    port,
    token,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}
