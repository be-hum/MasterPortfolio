import { isValidUserId, type ChatbotConfig } from "./config.js";

export type ChatMessage = { role: "user" | "assistant"; text: string };
export type ChatMode = "fast" | "reasoning";

export type ChatResponse = {
  reply: string;
  model_id: string;
  cache_point_enabled: boolean;
  stop_reason: string | null;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    cacheReadInputTokens: number;
    cacheWriteInputTokens: number;
  };
};

export type FetchLike = typeof fetch;

/** Call API Gateway POST /chat/jd backed by S3 Master Record + Amazon Bedrock Converse. */
export async function chatWithJdBot(
  cfg: ChatbotConfig,
  params: {
    userId?: string;
    jdText?: string;
    question?: string;
    messages?: ChatMessage[];
    mode?: ChatMode;
  },
  fetchFn: FetchLike = fetch,
): Promise<ChatResponse> {
  const targetUser = (params.userId ?? cfg.userId).trim();
  if (!isValidUserId(targetUser)) {
    throw new Error("유효하지 않은 user_id입니다 (영문·숫자·._-, 최대 64자, '..' 불가).");
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers["x-api-key"] = cfg.apiKey;
  const res = await fetchFn(`${cfg.apiBaseUrl}/chat/jd`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      user_id: targetUser,
      jd_text: params.jdText,
      question: params.question,
      messages: params.messages,
      mode: params.mode ?? "fast",
    }),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error(`API 응답 JSON 파싱 실패 (${res.status}): ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const detail = typeof json.detail === "string" ? `: ${json.detail}` : "";
    const msg = typeof json.error === "string" ? json.error : `HTTP ${res.status}`;
    throw new Error(`${msg}${detail}`);
  }
  return json as ChatResponse;
}
