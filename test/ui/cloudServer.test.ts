import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { mkTmp } from "../helpers/tmp.js";
import { seedCards } from "../helpers/cards.js";
import { runGroup } from "../../src/commands/group.js";
import { runReview } from "../../src/commands/review.js";
import { startUiServer } from "../../src/ui/server.js";
import type { CloudConfig } from "../../src/cloud/client.js";

const TOKEN = "t".repeat(64);
const dirs: string[] = [];
const closers: (() => Promise<void>)[] = [];

const CFG: CloudConfig = {
  apiBaseUrl: "https://example.execute-api.us-east-1.amazonaws.com",
  apiKey: "super-secret-api-key",
  bucket: "kmu-proj-03-acp-master-record-730335373015",
  userId: "kmu-proj-03",
  region: "us-east-1",
  autoSync: true,
};

describe("mp ui server cloud routes", () => {
  beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
  afterEach(async () => {
    vi.restoreAllMocks();
    delete process.env.MP_OUTPUT_DIR;
    await Promise.all(closers.splice(0).map((c) => c()));
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("exposes /api/cloud/status without leaking apiKey and handles sync + chat validation", async () => {
    const out = await mkTmp("mp-cloud-ui-");
    dirs.push(out);
    process.env.MP_OUTPUT_DIR = out;
    await seedCards(out, [{ title: "보고서", period: "2025-03 ~ 2025-06" }], "group-one");
    await runGroup({ yes: true });
    await runReview({ yes: true, io: { show: () => {}, answer: async () => "팀장", decideMany: async (items) => ({ adopted: new Set(items.map((i) => i.rel)), excluded: new Set() }) } });

    let uploadedBody = "";
    const cloudFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/sync/presigned-url")) {
        const req = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({
          url: "https://s3.example.com/presigned",
          method: req.action === "upload" ? "PUT" : "GET",
          bucket: CFG.bucket,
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
        return new Response(JSON.stringify({
          reply: "JD 분석 결과",
          model_id: "us.amazon.nova-lite-v1:0",
          cache_point_enabled: true,
          stop_reason: "end_turn",
          usage: { inputTokens: 20, outputTokens: 100, totalTokens: 120, cacheReadInputTokens: 0, cacheWriteInputTokens: 1200 },
        }), { status: 200 });
      }
      return new Response("err", { status: 500 });
    }) as typeof fetch;

    const srv = await startUiServer({
      out,
      token: TOKEN,
      cliPath: "unused.js",
      html: (t) => `<!doctype html>${t}`,
      setupDeps: { cloudConfig: () => CFG, cloudFetch },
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

    const st = await call("GET", "/api/cloud/status");
    expect(st.status).toBe(200);
    expect(st.json).toEqual({ ok: true, configured: true, userId: "kmu-proj-03", bucket: CFG.bucket, region: "us-east-1" });
    expect(JSON.stringify(st.json)).not.toContain("super-secret-api-key");

    expect((await call("POST", "/api/cloud/sync", { action: "upload", userId: "../bad" })).status).toBe(400);
    expect((await call("POST", "/api/cloud/sync", { action: "delete" })).status).toBe(400);

    const up = await call("POST", "/api/cloud/sync", { action: "upload" });
    expect(up.status).toBe(200);
    expect(up.json.key).toBe("users/kmu-proj-03/master-record.json");
    expect(JSON.parse(uploadedBody).total_experiences).toBe(1);

    const dl = await call("POST", "/api/cloud/sync", { action: "download" });
    expect(dl.status).toBe(200);
    expect(JSON.parse(await readFile(join(out, "master-record.json"), "utf8")).total_experiences).toBe(1);

    expect((await call("POST", "/api/cloud/chat", { jdText: "백엔드 채용" })).status).toBe(404);
  });
});
