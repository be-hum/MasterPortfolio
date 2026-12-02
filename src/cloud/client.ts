import { z } from "zod";
import { loadDotEnv } from "./env.js";
import { decryptMasterRecord, encryptMasterRecord, isEncryptedEnvelope } from "./crypto.js";

export const USER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export function isValidUserId(userId: string): boolean {
  return !userId.includes("..") && USER_ID_PATTERN.test(userId);
}

export const CloudConfigSchema = z.object({
  apiBaseUrl: z.string().url().transform((s) => s.replace(/\/+$/, "")),
  apiKey: z.string().min(1),
  bucket: z.string().min(1).optional(),
  userId: z.string().refine(isValidUserId, "Invalid MP_USER_ID (1-64 chars of [a-zA-Z0-9._-], no '..')"),
  region: z.string().min(1).default("us-east-1"),
  autoSync: z.boolean().default(true),
  encryptionKey: z.string().min(1).optional(),
});

export type CloudConfig = z.infer<typeof CloudConfigSchema>;

export type PresignedResponse = {
  url: string;
  method: "PUT" | "GET";
  bucket: string;
  key: string;
  expiresIn: number;
};

export type FetchLike = typeof fetch;

/** Resolve cloud configuration from environment variables (and optional .env). Returns null if unconfigured. */
export function resolveCloudConfig(
  env: Record<string, string | undefined> = process.env,
  envPath?: string,
): CloudConfig | null {
  loadDotEnv(envPath, env);
  const apiBaseUrl = env.MP_API_BASE_URL?.trim();
  const apiKey = env.MP_API_KEY?.trim();
  const userId = env.MP_USER_ID?.trim();
  if (!apiBaseUrl || !apiKey || !userId) return null;
  return CloudConfigSchema.parse({
    apiBaseUrl,
    apiKey,
    bucket: env.MP_S3_BUCKET?.trim() || undefined,
    userId,
    region: env.AWS_REGION?.trim() || "us-east-1",
    autoSync: env.MP_CLOUD_AUTO_SYNC !== "0",
    encryptionKey: env.MP_ENCRYPTION_KEY?.trim() || undefined,
  });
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
  const res = await fetchFn(`${cfg.apiBaseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": cfg.apiKey,
    },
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
