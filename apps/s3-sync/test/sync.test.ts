import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadDotEnv, parseDotEnv } from "../src/env.js";
import { decryptMasterRecord, encryptMasterRecord, isEncryptedEnvelope } from "../src/crypto.js";
import {
  DEFAULT_API_BASE_URL,
  downloadMasterRecord,
  isValidUserId,
  resolveCloudConfig,
  uploadMasterRecord,
  type CloudConfig,
} from "../src/client.js";
import { resolveLocalOutputDir, runSyncCli } from "../src/cli.js";

const SAMPLE_CFG: CloudConfig = {
  apiBaseUrl: "https://example.execute-api.us-east-1.amazonaws.com",
  apiKey: "test-secret-key",
  bucket: "test-bucket",
  userId: "user-01",
  region: "us-east-1",
};

describe("s3-sync standalone module", () => {
  it("parses .env files and does not overwrite existing env vars", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mp-s3-env-"));
    try {
      const envFile = join(dir, ".env");
      await writeFile(envFile, '# comment\nMP_USER_ID="alice"\nMP_API_KEY=\'k-123\'\nAWS_REGION=us-east-1\n');
      assert.deepEqual(parseDotEnv("A=1\n#B=2\nC='hello'"), { A: "1", C: "hello" });

      const target: Record<string, string | undefined> = { MP_USER_ID: "preset" };
      loadDotEnv(envFile, target);
      assert.equal(target.MP_USER_ID, "preset");
      assert.equal(target.MP_API_KEY, "k-123");
      assert.equal(target.AWS_REGION, "us-east-1");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("auto-generates anonymous user_id and uses default endpoint without .env or API key", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mp-s3-anon-"));
    try {
      const cloudFile = join(dir, "cloud.json");
      const cfg1 = resolveCloudConfig({ MP_CLOUD_FILE: cloudFile });
      assert.equal(cfg1.apiBaseUrl, DEFAULT_API_BASE_URL);
      assert.equal(cfg1.apiKey, undefined);
      assert.match(cfg1.userId, /^u-[0-9a-f]{16}$/);

      // Persists across calls on the same PC
      const cfg2 = resolveCloudConfig({ MP_CLOUD_FILE: cloudFile });
      assert.equal(cfg2.userId, cfg1.userId);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects path traversal, bad URLs, and invalid user_id values", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mp-s3-val-"));
    try {
      const cloudFile = join(dir, "cloud.json");
      assert.equal(isValidUserId("kmu-proj-03"), true);
      assert.equal(isValidUserId("user.name_1"), true);
      assert.equal(isValidUserId("../other"), false);
      assert.equal(isValidUserId("a/b"), false);
      assert.equal(isValidUserId("-bad"), false);
      assert.equal(isValidUserId(""), false);

      assert.throws(() => resolveCloudConfig({
        MP_CLOUD_FILE: cloudFile,
        MP_API_BASE_URL: "https://api.example.com/",
        MP_USER_ID: "../evil",
      }));
      assert.throws(() => resolveCloudConfig({
        MP_CLOUD_FILE: cloudFile,
        MP_API_BASE_URL: "ftp://api.example.com/",
        MP_USER_ID: "valid-user",
      }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("uploads and downloads master-record.json without API key when unconfigured", async () => {
    const calls: { url: string; method?: string; headers?: Record<string, string>; body?: unknown }[] = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method, headers: init?.headers as Record<string, string>, body: init?.body });
      if (url.endsWith("/sync/presigned-url")) {
        const req = JSON.parse(String(init?.body)) as { user_id: string; action: string };
        return new Response(JSON.stringify({
          url: `https://s3.example.com/users/${req.user_id}/master-record.json?sig=1`,
          method: req.action === "upload" ? "PUT" : "GET",
          bucket: "test-bucket",
          key: `users/${req.user_id}/master-record.json`,
          expiresIn: 300,
        }), { status: 200 });
      }
      if (url.startsWith("https://s3.example.com/") && init?.method === "PUT") {
        return new Response("", { status: 200 });
      }
      if (url.startsWith("https://s3.example.com/") && init?.method === "GET") {
        return new Response(JSON.stringify({ schema_version: 1, total_experiences: 2 }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const anonCfg: CloudConfig = { apiBaseUrl: SAMPLE_CFG.apiBaseUrl, userId: "u-anon123", region: "us-east-1" };
    const up = await uploadMasterRecord(anonCfg, '{"schema_version":1}', undefined, mockFetch);
    assert.equal(up.key, "users/u-anon123/master-record.json");
    assert.equal(calls[0].headers?.["x-api-key"], undefined);
    assert.equal(calls[1].method, "PUT");

    const dl = await downloadMasterRecord(SAMPLE_CFG, "other-user", mockFetch);
    assert.equal(dl.key, "users/other-user/master-record.json");
    assert.equal((dl.data as { total_experiences: number }).total_experiences, 2);
    assert.equal(calls[2].headers?.["x-api-key"], "test-secret-key");
  });

  it("encrypts with AES-256-GCM bound to user_id and rejects AAD mismatch", async () => {
    const key = Buffer.alloc(32, 7).toString("base64");
    const enc = encryptMasterRecord('{"hello":"world"}', key, "user-01");
    const envObj = JSON.parse(enc);
    assert.equal(isEncryptedEnvelope(envObj), true);
    assert.equal(envObj.ciphertext.includes("world"), false);
    assert.equal(decryptMasterRecord(envObj, key, "user-01"), '{"hello":"world"}');
    assert.throws(() => decryptMasterRecord(envObj, key, "other-user"));

    let s3Stored = "";
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/sync/presigned-url")) {
        const req = JSON.parse(String(init?.body)) as { user_id: string; action: string };
        return new Response(JSON.stringify({
          url: "https://s3.example.com/enc",
          method: req.action === "upload" ? "PUT" : "GET",
          bucket: "test-bucket",
          key: `users/${req.user_id}/master-record.json`,
          expiresIn: 300,
        }), { status: 200 });
      }
      if (url === "https://s3.example.com/enc" && init?.method === "PUT") {
        s3Stored = String(init.body);
        return new Response("", { status: 200 });
      }
      return new Response(s3Stored, { status: 200 });
    }) as typeof fetch;

    const encCfg = { ...SAMPLE_CFG, encryptionKey: key };
    const up = await uploadMasterRecord(encCfg, '{"secret":"data"}', undefined, mockFetch);
    assert.equal(up.encrypted, true);
    assert.equal(JSON.parse(s3Stored).mp_enc, 1);
    const dl = await downloadMasterRecord(encCfg, undefined, mockFetch);
    assert.equal(dl.encrypted, true);
    assert.deepEqual(dl.data, { secret: "data" });
  });

  it("runSyncCli resolves local output dir, uploads master-record.json, and pulls remote copy", async () => {
    const out = await mkdtemp(join(tmpdir(), "mp-s3-cli-"));
    const ptr = join(out, "pointer.json");
    const cloudFile = join(out, "cloud.json");
    let stored = "";
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/sync/presigned-url")) {
        const req = JSON.parse(String(init?.body)) as { user_id: string; action: string };
        return new Response(JSON.stringify({
          url: "https://s3.example.com/presigned",
          method: req.action === "upload" ? "PUT" : "GET",
          bucket: "test-bucket",
          key: `users/${req.user_id}/master-record.json`,
          expiresIn: 300,
        }), { status: 200 });
      }
      if (url === "https://s3.example.com/presigned" && init?.method === "PUT") {
        stored = String(init.body);
        return new Response("", { status: 200 });
      }
      if (url === "https://s3.example.com/presigned" && init?.method === "GET") {
        return new Response(stored, { status: 200 });
      }
      return new Response("bad", { status: 400 });
    }) as typeof fetch;

    try {
      await writeFile(ptr, JSON.stringify({ outputDir: out }));
      await writeFile(join(out, "master-record.json"), JSON.stringify({ schema_version: 1, total_experiences: 3 }));
      assert.equal(await resolveLocalOutputDir({ MP_POINTER_FILE: ptr }), out);

      const env = {
        MP_CLOUD_FILE: cloudFile,
        MP_POINTER_FILE: ptr,
      };
      assert.equal(await runSyncCli({ env, fetchFn: mockFetch }), 0);
      assert.equal(JSON.parse(stored).total_experiences, 3);

      const pulledFile = join(out, "pulled.json");
      assert.equal(await runSyncCli({ pull: true, output: pulledFile, env, fetchFn: mockFetch }), 0);
      assert.equal(JSON.parse(await readFile(pulledFile, "utf8")).total_experiences, 3);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
