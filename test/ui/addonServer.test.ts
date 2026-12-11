import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { mkTmp } from "../helpers/tmp.js";
import { seedCards } from "../helpers/cards.js";
import { runGroup } from "../../src/commands/group.js";
import { runReview } from "../../src/commands/review.js";
import { startUiServer } from "../../src/ui/server.js";
import { DEFAULT_CLOUD_API_URL } from "../../src/addon/cloud.js";

const TOKEN = "t".repeat(64);
const dirs: string[] = [];
const closers: (() => Promise<void>)[] = [];

describe("mp ui server optional cloud/jd-chat addon", () => {
  beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
  afterEach(async () => {
    vi.restoreAllMocks();
    delete process.env.MP_OUTPUT_DIR;
    await Promise.all(closers.splice(0).map((c) => c()));
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("starts disabled with auto-generated anonymous userId; toggles ON without login and syncs/chats", async () => {
    const out = await mkTmp("mp-addon-ui-");
    const addonDir = await mkTmp("mp-addon-cfg-");
    const addonFile = join(addonDir, "cloud.json");
    dirs.push(out, addonDir);
    process.env.MP_OUTPUT_DIR = out;

    await seedCards(out, [{ title: "보고서", period: "2025-03 ~ 2025-06" }], "group-one");
    await runGroup({ yes: true });
    await runReview({
      yes: true,
      io: { show: () => {}, answer: async () => "팀장", decideMany: async (items) => ({ adopted: new Set(items.map((i) => i.rel)), excluded: new Set() }) },
    });

    let uploadedBody = "";
    const seenAuthHeaders: Array<string | undefined> = [];
    const addonFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url.endsWith("/sync/presigned-url")) {
        seenAuthHeaders.push(headers["x-api-key"]);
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
        uploadedBody = String(init.body);
        return new Response("", { status: 200 });
      }
      if (url === "https://s3.example.com/presigned" && init?.method === "GET") {
        return new Response(uploadedBody, { status: 200 });
      }
      if (url.endsWith("/chat/jd")) {
        seenAuthHeaders.push(headers["x-api-key"]);
        return new Response(JSON.stringify({
          reply: "JD 분석 결과",
          model_id: "us.amazon.nova-lite-v1:0",
          cache_point_enabled: true,
          stop_reason: "end_turn",
          usage: { inputTokens: 20, outputTokens: 100, totalTokens: 120, cacheReadInputTokens: 0, cacheWriteInputTokens: 900 },
        }), { status: 200 });
      }
      return new Response("err", { status: 500 });
    }) as typeof fetch;

    const srv = await startUiServer({
      out,
      token: TOKEN,
      cliPath: "unused.js",
      html: (t) => `<!doctype html>${t}`,
      setupDeps: { addonFile, addonFetch },
    });
    closers.push(srv.close);

    const call = async (method: string, path: string, body?: unknown) => {
      const r = await fetch(`http://127.0.0.1:${srv.port}${path}`, {
        method,
        headers: { "x-mp-token": TOKEN, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, json: await r.json() as any };
    };

    // 1. Initially disabled by default, with anonymous userId & default public API URL
    const st0 = await call("GET", "/api/addon/cloud");
    expect(st0.status).toBe(200);
    expect(st0.json.enabled).toBe(false);
    expect(st0.json.apiBaseUrl).toBe(DEFAULT_CLOUD_API_URL);
    expect(st0.json.userId).toMatch(/^u-[0-9a-f]{16}$/);
    const anonId = st0.json.userId as string;

    // 2. Sync and chat refuse (409) while disabled
    expect((await call("POST", "/api/addon/s3-sync", { action: "upload" })).status).toBe(409);
    expect((await call("POST", "/api/addon/jd-chat", { jdText: "백엔드" })).status).toBe(409);

    // 3. Toggle ON without login / API key
    const on = await call("POST", "/api/addon/cloud", { enabled: true });
    expect(on.status).toBe(200);
    expect(on.json.enabled).toBe(true);
    expect(on.json.userId).toBe(anonId);

    // 4. S3 upload & download work with no x-api-key
    const up = await call("POST", "/api/addon/s3-sync", { action: "upload" });
    expect(up.status).toBe(200);
    expect(up.json.key).toBe(`users/${anonId}/master-record.json`);
    expect(JSON.parse(uploadedBody).total_experiences).toBe(1);

    const dl = await call("POST", "/api/addon/s3-sync", { action: "download" });
    expect(dl.status).toBe(200);
    expect(JSON.parse(await readFile(join(out, "master-record.json"), "utf8")).total_experiences).toBe(1);

    // 5. JD chat with syncFirst syncs and calls Bedrock
    const chat = await call("POST", "/api/addon/jd-chat", { jdText: "AWS 서버리스 채용", mode: "fast", syncFirst: true });
    expect(chat.status).toBe(200);
    expect(chat.json.reply).toBe("JD 분석 결과");
    expect(chat.json.syncedKey).toBe(`users/${anonId}/master-record.json`);
    expect(seenAuthHeaders.every((h) => h === undefined)).toBe(true);

    // 6. Secret keys are never leaked in GET /api/addon/cloud
    await call("POST", "/api/addon/cloud", { apiKey: "my-secret-key", encryptionKey: "enc-secret" });
    const st1 = await call("GET", "/api/addon/cloud");
    expect(st1.json.hasApiKey).toBe(true);
    expect(st1.json.hasEncryptionKey).toBe(true);
    expect(JSON.stringify(st1.json)).not.toContain("my-secret-key");
    expect(JSON.stringify(st1.json)).not.toContain("enc-secret");

    // 7. Rejects invalid userId
    expect((await call("POST", "/api/addon/cloud", { userId: "../evil" })).status).toBe(400);
  });
});
