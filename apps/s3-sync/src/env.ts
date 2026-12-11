import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ENV = resolve(dirname(fileURLToPath(import.meta.url)), "../../.env");

/** Parse dotenv text into key-value pairs, stripping optional quotes and comments. */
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

/**
 * Load .env values into target env without overwriting existing keys.
 * Skips automatic loading under node --test unless MP_ENV_FILE is explicitly passed.
 */
export function loadDotEnv(
  envPath?: string,
  target: Record<string, string | undefined> = process.env,
): Record<string, string> {
  if (!envPath && (process.env.NODE_TEST_CONTEXT || target.NODE_TEST_CONTEXT) && !target.MP_ENV_FILE && !process.env.MP_ENV_FILE) {
    return {};
  }
  const cwdEnv = resolve(process.cwd(), ".env");
  const file = envPath ?? target.MP_ENV_FILE ?? (existsSync(cwdEnv) ? cwdEnv : PKG_ENV);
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
