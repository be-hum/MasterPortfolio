import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export type EncryptedMasterEnvelope = {
  mp_enc: 1;
  alg: "AES-256-GCM";
  user_id: string;
  iv: string;
  tag: string;
  ciphertext: string;
};

/** Decode a 32-byte base64/hex key, or hash arbitrary passphrase text to 32 bytes via SHA-256. */
export function normalizeAesKey(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, "hex");
  const b64 = Buffer.from(trimmed, "base64");
  if (b64.length === 32 && b64.toString("base64").replace(/=+$/, "") === trimmed.replace(/=+$/, "")) {
    return b64;
  }
  return createHash("sha256").update(trimmed, "utf8").digest();
}

function aadFor(userId: string): Buffer {
  return Buffer.from(`master-record:v1:${userId}`, "utf8");
}

/** Encrypt plaintext Master Record JSON using AES-256-GCM bound to user_id via AAD. */
export function encryptMasterRecord(plaintext: string, rawKey: string, userId: string): string {
  const key = normalizeAesKey(rawKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aadFor(userId));
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: EncryptedMasterEnvelope = {
    mp_enc: 1,
    alg: "AES-256-GCM",
    user_id: userId,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
  };
  return JSON.stringify(envelope, null, 2) + "\n";
}

export function isEncryptedEnvelope(data: unknown): data is EncryptedMasterEnvelope {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const d = data as Record<string, unknown>;
  return d.mp_enc === 1
    && d.alg === "AES-256-GCM"
    && typeof d.user_id === "string"
    && typeof d.iv === "string"
    && typeof d.tag === "string"
    && typeof d.ciphertext === "string";
}

/** Decrypt an AES-256-GCM envelope back to plaintext UTF-8 JSON. */
export function decryptMasterRecord(envelope: EncryptedMasterEnvelope, rawKey: string, expectedUserId: string): string {
  if (envelope.user_id !== expectedUserId) {
    throw new Error(`암호화된 Master Record의 user_id(${envelope.user_id})가 요청 사용자(${expectedUserId})와 일치하지 않습니다.`);
  }
  const key = normalizeAesKey(rawKey);
  const iv = Buffer.from(envelope.iv, "base64");
  const tag = Buffer.from(envelope.tag, "base64");
  const ciphertext = Buffer.from(envelope.ciphertext, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(aadFor(expectedUserId));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
