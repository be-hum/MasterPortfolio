import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_CLOUD_API_URL = "https://ivx2mwfoej.execute-api.us-east-1.amazonaws.com";
export const USER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export function isValidUserId(userId: string): boolean {
  return !userId.includes("..") && USER_ID_PATTERN.test(userId);
}

export function validateApiBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("유효하지 않은 API 주소입니다.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("API 주소는 http 또는 https URL이어야 합니다.");
  }
  return rawUrl.trim().replace(/\/+$/, "");
}

export type CloudAddonConfig = {
  enabled: boolean;
  apiBaseUrl: string;
  userId: string;
  apiKey: string;
  encryptionKey: string;
};

export type PublicCloudAddonState = {
  enabled: boolean;
  apiBaseUrl: string;
  userId: string;
  hasApiKey: boolean;
  hasEncryptionKey: boolean;
};

export type FetchLike = typeof fetch;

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

export type PresignedResponse = {
  url: string;
  method: "PUT" | "GET";
  bucket: string;
  key: string;
  expiresIn: number;
};

type EncryptedMasterEnvelope = {
  mp_enc: 1;
  alg: "AES-256-GCM";
  user_id: string;
  iv: string;
  tag: string;
  ciphertext: string;
};

export function cloudAddonPath(env: Record<string, string | undefined> = process.env): string {
  if (env.MP_CLOUD_FILE?.trim()) return env.MP_CLOUD_FILE.trim();
  const home = env.MP_HOME_DIR?.trim() || join(homedir(), ".masterportfolio");
  return join(home, "cloud.json");
}

export const newAnonymousUserId = (): string => `u-${randomBytes(8).toString("hex")}`;

function writeCloudFile(file: string, cfg: CloudAddonConfig): void {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { chmodSync(dir, 0o700); } catch { /* ignore */ }
  writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* ignore */ }
}

/**
 * Load optional cloud/JD-chatbot add-on settings.
 * Disabled by default (`enabled: false`), and auto-generates an anonymous per-PC `userId` so no login is needed.
 */
export function loadCloudAddon(file: string = cloudAddonPath()): CloudAddonConfig {
  let raw: Record<string, unknown> = {};
  let dirty = false;
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        raw = parsed as Record<string, unknown>;
      } else dirty = true;
    } catch { dirty = true; }
  } else {
    dirty = true;
  }

  let apiBaseUrl = DEFAULT_CLOUD_API_URL;
  if (typeof raw.apiBaseUrl === "string" && raw.apiBaseUrl.trim()) {
    try { apiBaseUrl = validateApiBaseUrl(raw.apiBaseUrl); } catch { dirty = true; }
  }

  const userId = typeof raw.userId === "string" && isValidUserId(raw.userId)
    ? raw.userId
    : (dirty = true, newAnonymousUserId());

  const cfg: CloudAddonConfig = {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : false,
    apiBaseUrl,
    userId,
    apiKey: typeof raw.apiKey === "string" ? raw.apiKey.trim() : "",
    encryptionKey: typeof raw.encryptionKey === "string" ? raw.encryptionKey.trim() : "",
  };

  if (dirty) {
    try { writeCloudFile(file, cfg); } catch { /* ignore read-only fs */ }
  }
  return cfg;
}

export function saveCloudAddon(
  patch: Partial<{ enabled: boolean; apiBaseUrl: string; userId: string; apiKey: string; encryptionKey: string; regenerateUserId: boolean }>,
  file: string = cloudAddonPath(),
): CloudAddonConfig {
  const cur = loadCloudAddon(file);
  const next: CloudAddonConfig = {
    enabled: patch.enabled !== undefined ? patch.enabled : cur.enabled,
    apiBaseUrl: patch.apiBaseUrl !== undefined ? validateApiBaseUrl(patch.apiBaseUrl) : cur.apiBaseUrl,
    userId: patch.regenerateUserId
      ? newAnonymousUserId()
      : patch.userId !== undefined
        ? (() => {
            const id = patch.userId.trim();
            if (!isValidUserId(id)) throw new Error("유효하지 않은 사용자 ID입니다 (영문·숫자·._-, 최대 64자, '..' 불가).");
            return id;
          })()
        : cur.userId,
    apiKey: patch.apiKey !== undefined ? patch.apiKey.trim() : cur.apiKey,
    encryptionKey: patch.encryptionKey !== undefined ? patch.encryptionKey.trim() : cur.encryptionKey,
  };
  writeCloudFile(file, next);
  return next;
}

export function publicCloudAddonState(cfg: CloudAddonConfig): PublicCloudAddonState {
  return {
    enabled: cfg.enabled,
    apiBaseUrl: cfg.apiBaseUrl,
    userId: cfg.userId,
    hasApiKey: Boolean(cfg.apiKey),
    hasEncryptionKey: Boolean(cfg.encryptionKey),
  };
}

function normalizeAesKey(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, "hex");
  const b64 = Buffer.from(trimmed, "base64");
  if (b64.length === 32 && b64.toString("base64").replace(/=+$/, "") === trimmed.replace(/=+$/, "")) {
    return b64;
  }
  return createHash("sha256").update(trimmed, "utf8").digest();
}

const aadFor = (userId: string) => Buffer.from(`master-record:v1:${userId}`, "utf8");

function encryptMasterRecord(plaintext: string, rawKey: string, userId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", normalizeAesKey(rawKey), iv);
  cipher.setAAD(aadFor(userId));
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    mp_enc: 1,
    alg: "AES-256-GCM",
    user_id: userId,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
  }, null, 2) + "\n";
}

function isEncryptedEnvelope(data: unknown): data is EncryptedMasterEnvelope {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const d = data as Record<string, unknown>;
  return d.mp_enc === 1 && d.alg === "AES-256-GCM" && typeof d.user_id === "string"
    && typeof d.iv === "string" && typeof d.tag === "string" && typeof d.ciphertext === "string";
}

function decryptMasterRecord(envelope: EncryptedMasterEnvelope, rawKey: string, expectedUserId: string): string {
  if (envelope.user_id !== expectedUserId) {
    throw new Error(`암호화된 Master Record의 user_id(${envelope.user_id})가 일치하지 않습니다.`);
  }
  const decipher = createDecipheriv("aes-256-gcm", normalizeAesKey(rawKey), Buffer.from(envelope.iv, "base64"));
  decipher.setAAD(aadFor(expectedUserId));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

async function postCloudApi<T>(cfg: CloudAddonConfig, path: string, payload: unknown, fetchFn: FetchLike = fetch): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers["x-api-key"] = cfg.apiKey;
  const res = await fetchFn(`${cfg.apiBaseUrl}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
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
  return json as T;
}

export async function uploadMasterToS3(
  cfg: CloudAddonConfig,
  jsonText: string,
  fetchFn: FetchLike = fetch,
): Promise<{ bucket: string; key: string; bytes: number; encrypted: boolean }> {
  const payload = cfg.encryptionKey ? encryptMasterRecord(jsonText, cfg.encryptionKey, cfg.userId) : jsonText;
  const presigned = await postCloudApi<PresignedResponse>(
    cfg,
    "/sync/presigned-url",
    { user_id: cfg.userId, action: "upload" },
    fetchFn,
  );
  const putRes = await fetchFn(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: payload,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => "");
    throw new Error(`S3 Presigned PUT 실패 (${putRes.status}): ${errText.slice(0, 200)}`);
  }
  return { bucket: presigned.bucket, key: presigned.key, bytes: Buffer.byteLength(payload, "utf8"), encrypted: Boolean(cfg.encryptionKey) };
}

export async function downloadMasterFromS3(
  cfg: CloudAddonConfig,
  fetchFn: FetchLike = fetch,
): Promise<{ bucket: string; key: string; raw: string; data: unknown; encrypted: boolean }> {
  const presigned = await postCloudApi<PresignedResponse>(
    cfg,
    "/sync/presigned-url",
    { user_id: cfg.userId, action: "download" },
    fetchFn,
  );
  const getRes = await fetchFn(presigned.url, { method: "GET" });
  if (!getRes.ok) {
    const errText = await getRes.text().catch(() => "");
    throw new Error(`S3 Presigned GET 실패 (${getRes.status}): ${errText.slice(0, 200)}`);
  }
  const raw = await getRes.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("S3에서 내려받은 master-record.json이 올바른 JSON이 아닙니다.");
  }
  if (isEncryptedEnvelope(parsed)) {
    if (!cfg.encryptionKey) throw new Error("암호화된 Master Record입니다. 설정에서 암호화 키를 입력하세요.");
    const decrypted = decryptMasterRecord(parsed, cfg.encryptionKey, cfg.userId);
    return { bucket: presigned.bucket, key: presigned.key, raw: decrypted, data: JSON.parse(decrypted), encrypted: true };
  }
  return { bucket: presigned.bucket, key: presigned.key, raw, data: parsed, encrypted: false };
}

export async function chatJdWithBedrock(
  cfg: CloudAddonConfig,
  params: { jdText?: string; question?: string; messages?: ChatMessage[]; mode?: ChatMode },
  fetchFn: FetchLike = fetch,
): Promise<ChatResponse> {
  return postCloudApi<ChatResponse>(
    cfg,
    "/chat/jd",
    {
      user_id: cfg.userId,
      jd_text: params.jdText,
      question: params.question,
      messages: params.messages,
      mode: params.mode ?? "fast",
    },
    fetchFn,
  );
}
