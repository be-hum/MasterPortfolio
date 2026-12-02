import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const USER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export type ChatbotConfig = {
  apiBaseUrl: string;
  apiKey: string;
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

/** Resolve and validate chatbot runtime config from env (and optional .env). */
export function resolveChatbotConfig(
  env: Record<string, string | undefined> = process.env,
  envPath?: string,
): ChatbotConfig | null {
  loadDotEnv(envPath, env);
  const rawUrl = env.MP_API_BASE_URL?.trim();
  const apiKey = env.MP_API_KEY?.trim();
  const userId = env.MP_USER_ID?.trim();
  if (!rawUrl || !apiKey || !userId) return null;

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
