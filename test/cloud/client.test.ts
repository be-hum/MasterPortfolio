import { describe, it, expect, afterEach, vi } from "vitest";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { mkTmp } from "../helpers/tmp.js";
import { seedCards } from "../helpers/cards.js";
import { runGroup } from "../../src/commands/group.js";
import { runReview } from "../../src/commands/review.js";
import { loadDotEnv, parseDotEnv } from "../../src/cloud/env.js";
import {
  downloadMasterRecord,
  isValidUserId,
  resolveCloudConfig,
  uploadMasterRecord,
  type CloudConfig,
} from "../../src/cloud/client.js";
import { decryptMasterRecord, encryptMasterRecord, isEncryptedEnvelope } from "../../src/cloud/crypto.js";
import { buildMasterRecordJson } from "../../src/cloud/masterRecord.js";
import { runSync } from "../../src/commands/cloud.js";

const SAMPLE_CFG: CloudConfig = {
  apiBaseUrl: "https://example.execute-api.us-east-1.amazonaws.com",
  apiKey: "test-secret-key",
  bucket: "test-bucket",
  userId: "user-01",
  region: "us-east-1",
  autoSync: true,
};

describe("cloud env & validation", () => {
  afterEach(() => { vi.restoreAllMocks(); delete process.env.MP_OUTPUT_DIR; });

  it("parses .env files and does not overwrite existing env vars", async () => {
    const dir = await mkTmp("mp-env-");
    try {
      const envFile = join(dir, ".env");
      await writeFile(envFile, '# comment\nMP_USER_ID="alice"\nMP_API_KEY=\'k-123\'\nAWS_REGION=us-east-1\n');
      expect(parseDotEnv("A=1\n#B=2\nC='hello'")).toEqual({ A: "1", C: "hello" });

      const target: Record<string, string | undefined> = { MP_USER_ID: "preset" };
      loadDotEnv(envFile, target);
      expect(target.MP_USER_ID).toBe("preset");
      expect(target.MP_API_KEY).toBe("k-123");
      expect(target.AWS_REGION).toBe("us-east-1");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects path traversal and invalid user_id values", () => {
    expect(isValidUserId("kmu-proj-03")).toBe(true);
    expect(isValidUserId("user.name_1")).toBe(true);
    expect(isValidUserId("../other")).toBe(false);
    expect(isValidUserId("a/b")).toBe(false);
    expect(isValidUserId("-bad")).toBe(false);
    expect(isValidUserId("")).toBe(false);

    expect(resolveCloudConfig({})).toBeNull();
    expect(() => resolveCloudConfig({
      MP_API_BASE_URL: "https://api.example.com/",
      MP_API_KEY: "secret",
      MP_USER_ID: "../evil",
    })).toThrow();
  });
});

describe("cloud client & CLI commands", () => {
  afterEach(() => { vi.restoreAllMocks(); delete process.env.MP_OUTPUT_DIR; });

  it("uploads and downloads master-record.json via S3 Presigned URLs", async () => {
    const calls: { url: string; method?: string; headers?: Record<string, string>; body?: unknown }[] = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method, headers: init?.headers as Record<string, string>, body: init?.body });
      if (url.endsWith("/sync/presigned-url")) {
        const req = JSON.parse(String(init?.body));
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

    const up = await uploadMasterRecord(SAMPLE_CFG, '{"schema_version":1}', undefined, mockFetch);
    expect(up.key).toBe("users/user-01/master-record.json");
    expect(calls[0].headers?.["x-api-key"]).toBe("test-secret-key");
    expect(calls[1].method).toBe("PUT");

    const dl = await downloadMasterRecord(SAMPLE_CFG, "other-user", mockFetch);
    expect(dl.key).toBe("users/other-user/master-record.json");
    expect((dl.data as { total_experiences: number }).total_experiences).toBe(2);
  });

  it("runSync pushes local master-record.json and pulls remote copy", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const out = await mkTmp("mp-sync-");
    process.env.MP_OUTPUT_DIR = out;
    let stored = "";
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/sync/presigned-url")) {
        const req = JSON.parse(String(init?.body));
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
      await seedCards(out, [{ title: "보고서", period: "2025-03 ~ 2025-06" }], "group-one");
      await runGroup({ yes: true });
      await runReview({ yes: true, io: { show: () => {}, answer: async () => "팀장", decideMany: async (items) => ({ adopted: new Set(items.map((i) => i.rel)), excluded: new Set() }) } });

      const env = { MP_API_BASE_URL: SAMPLE_CFG.apiBaseUrl, MP_API_KEY: SAMPLE_CFG.apiKey, MP_USER_ID: "u1" };
      expect(await runSync({ env, fetchFn: mockFetch })).toBe(0);
      expect(JSON.parse(stored).total_experiences).toBe(1);

      const pulledFile = join(out, "pulled.json");
      expect(await runSync({ pull: true, output: pulledFile, env, fetchFn: mockFetch })).toBe(0);
      expect(JSON.parse(await readFile(pulledFile, "utf8")).total_experiences).toBe(1);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("encrypts with AES-256-GCM bound to user_id and masks PII in buildMasterRecordJson", async () => {
    const key = Buffer.alloc(32, 7).toString("base64");
    const enc = encryptMasterRecord('{"hello":"world"}', key, "user-01");
    const envObj = JSON.parse(enc);
    expect(isEncryptedEnvelope(envObj)).toBe(true);
    expect(envObj.ciphertext).not.toContain("world");
    expect(decryptMasterRecord(envObj, key, "user-01")).toBe('{"hello":"world"}');
    expect(() => decryptMasterRecord(envObj, key, "other-user")).toThrow();

    let s3Stored = "";
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/sync/presigned-url")) {
        const req = JSON.parse(String(init?.body));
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
    expect(up.encrypted).toBe(true);
    expect(JSON.parse(s3Stored).mp_enc).toBe(1);
    const dl = await downloadMasterRecord(encCfg, undefined, mockFetch);
    expect(dl.encrypted).toBe(true);
    expect(dl.data).toEqual({ secret: "data" });

    const json = buildMasterRecordJson([{
      rel: "experiences/a.md",
      path: "/tmp/a.md",
      raw: "",
      body: "",
      hash: "h",
      edited: false,
      star: { s: "연락처 010-1234-5678", t: "t", a: "a", r: "r" },
      fm: {
        schema_version: 1,
        kind: "experience",
        title: "프로젝트 010-9999-8888",
        type: "보고서",
        period: "2026-01",
        org: null,
        role: null,
        team_size: 1,
        contribution: "직접 수행",
        category: "프로젝트",
        keywords: [],
        outcome_keywords: [],
        skills: [],
        metrics: [],
        value: "상",
        value_reason: null,
        evidence: [],
        in_resume: "미반영",
        review: "adopted",
        questions: [],
        pending_apply: false,
        reviewed_at: null,
        agent: "claude",
        generated_at: "2026-12-02T00:00:00Z",
      },
    }], new Map(), "user-01");
    expect(json.groups[0].items[0].title).toBe("프로젝트 [전화번호]");
    expect(json.groups[0].items[0].star?.s).toBe("연락처 [전화번호]");
  });
});
