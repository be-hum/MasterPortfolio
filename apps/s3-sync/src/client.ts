import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { loadDotEnv } from "./env.js";
import { decryptMasterRecord, encryptMasterRecord, isEncryptedEnvelope } from "./crypto.js";

export const USER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
export const DEFAULT_API_BASE_URL = "https://ivx2mwfoej.execute-api.us-east-1.amazonaws.com";

export function isValidUserId(userId: string): boolean {
  return !userId.includes("..") && USER_ID_PATTERN.test(userId);
}

export type CloudConfig = {
  apiBaseUrl: string;
  apiKey?: string;
  bucket?: string;
  userId: string;
  region: string;
  encryptionKey?: string;
};

export type PresignedResponse = {
  url: string;
  method: "PUT" | "GET";
  bucket: string;
  key: string;
  expiresIn: number;
};

export type FetchLike = typeof fetch;

function cloudStorePath(env: Record<string, string | undefined> = process.env): string {
  if (env.MP_CLOUD_FILE?.trim()) return env.MP_CLOUD_FILE.trim();
  const home = env.MP_HOME_DIR?.trim() || join(homedir(), ".masterportfolio");
  return join(home, "cloud.json");
}

/** Load or generate a persistent per-PC anonymous user_id in ~/.masterportfolio/cloud.json. */
export function resolveOrCreateAnonymousUserId(env: Record<string, string | undefined> = process.env): {
  userId: string;
  apiBaseUrl?: string;
  apiKey?: string;
  encryptionKey?: string;
} {
  const file = cloudStorePath(env);
  let data: Record<string, unknown> = {};
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      // Ignore corrupt store and regenerate userId
    }
  }
  const existingId = typeof data.userId === "string" && isValidUserId(data.userId) ? data.userId : null;
  const userId = existingId ?? `u-${randomBytes(8).toString("hex")}`;
  if (!existingId) {
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, JSON.stringify({
        enabled: typeof data.enabled === "boolean" ? data.enabled : false,
        apiBaseUrl: typeof data.apiBaseUrl === "string" ? data.apiBaseUrl : DEFAULT_API_BASE_URL,
        userId,
        apiKey: typeof data.apiKey === "string" ? data.apiKey : "",
        encryptionKey: typeof data.encryptionKey === "string" ? data.encryptionKey : "",
      }, null, 2) + "\n", { mode: 0o600 });
    } catch {
      // Non-fatal if home dir is read-only
    }
  }
  return {
    userId,
    apiBaseUrl: typeof data.apiBaseUrl === "string" && data.apiBaseUrl.trim() ? data.apiBaseUrl.trim() : undefined,
    apiKey: typeof data.apiKey === "string" && data.apiKey.trim() ? data.apiKey.trim() : undefined,
    encryptionKey: typeof data.encryptionKey === "string" && data.encryptionKey.trim() ? data.encryptionKey.trim() : undefined,
  };
}

/**
 * Resolve S3 sync configuration from env/.env or anonymous defaults.
 * Requires no AWS account or login when using the default public endpoint.
 */
export function resolveCloudConfig(
  env: Record<string, string | undefined> = process.env,
  envPath?: string,
): CloudConfig {
  loadDotEnv(envPath, env);
  const stored = resolveOrCreateAnonymousUserId(env);
  const rawUrl = (env.MP_API_BASE_URL?.trim() || stored.apiBaseUrl || DEFAULT_API_BASE_URL);
  const apiKey = env.MP_API_KEY?.trim() || stored.apiKey || undefined;
  const userId = (env.MP_USER_ID?.trim() || stored.userId);

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error("유효하지 않은 MP_API_BASE_URL입니다.");
  }
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error("MP_API_BASE_URL은 http 또는 https URL이어야 합니다.");
  }
  if (!isValidUserId(userId)) {
    throw new Error("Invalid MP_USER_ID (1-64 chars of [a-zA-Z0-9._-], no '..')");
  }

  return {
    apiBaseUrl: rawUrl.replace(/\/+$/, ""),
    apiKey,
    bucket: env.MP_S3_BUCKET?.trim() || undefined,
    userId,
    region: env.AWS_REGION?.trim() || "us-east-1",
    encryptionKey: env.MP_ENCRYPTION_KEY?.trim() || stored.encryptionKey || undefined,
  };
}

function resolveUser(cfg: CloudConfig, userId?: string): string {
  const id = (userId ?? cfg.userId).trim();
  if (!isValidUserId(id)) throw new Error("유효하지 않은 user_id입니다 (영문·숫자·._-, 최대 64자, '..' 불가).");
  return id;
}

async function postApi<T>(
  cfg: CloudConfig,
  path: string,
  payload: unknown,
  fetchFn: FetchLike = fetch,
): Promise<T> {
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

/** Request a short-lived S3 Presigned URL (300s) from API Gateway. */
export async function requestPresignedUrl(
  cfg: CloudConfig,
  action: "upload" | "download",
  userId?: string,
  fetchFn: FetchLike = fetch,
): Promise<PresignedResponse> {
  return postApi<PresignedResponse>(
    cfg,
    "/sync/presigned-url",
    { user_id: resolveUser(cfg, userId), action },
    fetchFn,
  );
}

/** Upload Master Record JSON directly to S3 via Presigned PUT URL (AES-256-GCM encrypted when MP_ENCRYPTION_KEY is set). */
export async function uploadMasterRecord(
  cfg: CloudConfig,
  jsonText: string,
  userId?: string,
  fetchFn: FetchLike = fetch,
): Promise<{ bucket: string; key: string; bytes: number; encrypted: boolean }> {
  const targetUser = resolveUser(cfg, userId);
  const payload = cfg.encryptionKey ? encryptMasterRecord(jsonText, cfg.encryptionKey, targetUser) : jsonText;
  const presigned = await requestPresignedUrl(cfg, "upload", targetUser, fetchFn);
  const putRes = await fetchFn(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: payload,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => "");
    throw new Error(`S3 Presigned PUT 실패 (${putRes.status}): ${errText.slice(0, 200)}`);
  }
  return { bucket: presigned.bucket, key: presigned.key, bytes: Buffer.byteLength(payload, "utf8"), encrypted: !!cfg.encryptionKey };
}

/** Download Master Record JSON directly from S3 via Presigned GET URL (auto-decrypts AES-256-GCM envelopes). */
export async function downloadMasterRecord(
  cfg: CloudConfig,
  userId?: string,
  fetchFn: FetchLike = fetch,
): Promise<{ bucket: string; key: string; raw: string; data: unknown; encrypted: boolean }> {
  const targetUser = resolveUser(cfg, userId);
  const presigned = await requestPresignedUrl(cfg, "download", targetUser, fetchFn);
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
    if (!cfg.encryptionKey) {
      throw new Error("암호화된 Master Record입니다. `.env`에 MP_ENCRYPTION_KEY를 설정하세요.");
    }
    const decrypted = decryptMasterRecord(parsed, cfg.encryptionKey, targetUser);
    return { bucket: presigned.bucket, key: presigned.key, raw: decrypted, data: JSON.parse(decrypted), encrypted: true };
  }
  return { bucket: presigned.bucket, key: presigned.key, raw, data: parsed, encrypted: false };
}
