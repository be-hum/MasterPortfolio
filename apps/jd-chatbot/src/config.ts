import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const USER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
export const DEFAULT_API_BASE_URL = "https://ivx2mwfoej.execute-api.us-east-1.amazonaws.com";

export type ChatbotConfig = {
  apiBaseUrl: string;
  apiKey?: string;
  userId: string;
  region: string;
};

export function isValidUserId(userId: string): boolean {
  return !userId.includes("..") && USER_ID_PATTERN.test(userId);
}

/** Parse dotenv text into key-value pairs without overwriting already-set env vars. */
export function parseDotEnv(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const PKG_ENV = resolve(dirname(fileURLToPath(import.meta.url)), "../../.env");

export function loadDotEnv(
  envPath?: string,
  target: Record<string, string | undefined> = process.env,
): Record<string, string> {
  if (!envPath && (process.env.NODE_TEST_CONTEXT || target.NODE_TEST_CONTEXT) && !target.JD_ENV_FILE && !process.env.JD_ENV_FILE) {
    return {};
  }
  const cwdEnv = resolve(process.cwd(), ".env");
  const file = envPath ?? target.JD_ENV_FILE ?? (existsSync(cwdEnv) ? cwdEnv : PKG_ENV);
  try {
    const parsed = parseDotEnv(readFileSync(file, "utf8"));
    for (const [k, v] of Object.entries(parsed)) {
      if (target[k] === undefined) target[k] = v;
    }
    return parsed;
  } catch {
    return {};
  }
}

function cloudStorePath(env: Record<string, string | undefined> = process.env): string {
  if (env.MP_CLOUD_FILE?.trim()) return env.MP_CLOUD_FILE.trim();
  const home = env.MP_HOME_DIR?.trim() || join(homedir(), ".masterportfolio");
  return join(home, "cloud.json");
}

/** Load or generate a persistent per-PC anonymous user_id shared with MasterPortfolio / s3-sync. */
export function resolveOrCreateAnonymousUserId(env: Record<string, string | undefined> = process.env): {
  userId: string;
  apiBaseUrl?: string;
  apiKey?: string;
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
      // Ignore corrupt file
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
      // Non-fatal
    }
  }
  return {
    userId,
    apiBaseUrl: typeof data.apiBaseUrl === "string" && data.apiBaseUrl.trim() ? data.apiBaseUrl.trim() : undefined,
    apiKey: typeof data.apiKey === "string" && data.apiKey.trim() ? data.apiKey.trim() : undefined,
  };
}

/** Resolve and validate chatbot runtime config from env/.env or anonymous defaults (works without login). */
export function resolveChatbotConfig(
  env: Record<string, string | undefined> = process.env,
  envPath?: string,
): ChatbotConfig {
  loadDotEnv(envPath, env);
  const stored = resolveOrCreateAnonymousUserId(env);
  const rawUrl = env.MP_API_BASE_URL?.trim() || stored.apiBaseUrl || DEFAULT_API_BASE_URL;
  const apiKey = env.MP_API_KEY?.trim() || stored.apiKey || undefined;
  const userId = env.MP_USER_ID?.trim() || stored.userId;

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
    throw new Error("유효하지 않은 MP_USER_ID입니다 (영문·숫자·._-, 최대 64자, '..' 불가).");
  }
  return {
    apiBaseUrl: rawUrl.replace(/\/+$/, ""),
    apiKey,
    userId,
    region: env.AWS_REGION?.trim() || "us-east-1",
  };
}
