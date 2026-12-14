import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { rm } from "node:fs/promises";
import { mkTmp } from "../helpers/tmp.js";
import { seedCards } from "../helpers/cards.js";
import { runGroup } from "../../src/commands/group.js";
import { runReview } from "../../src/commands/review.js";
import { startUiServer } from "../../src/ui/server.js";

const TOKEN = "t".repeat(64);
const dirs: string[] = [];
const closers: (() => Promise<void>)[] = [];

describe("mp ui server local ACP/Gemini JD chat", () => {
  beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
  afterEach(async () => {
    vi.restoreAllMocks();
    delete process.env.MP_OUTPUT_DIR;
    await Promise.all(closers.splice(0).map((c) => c()));
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("handles POST /api/jd-chat locally without AWS/S3/Bedrock addon", async () => {
    const out = await mkTmp("mp-jd-ui-");
    dirs.push(out);
    process.env.MP_OUTPUT_DIR = out;

    await seedCards(out, [{ title: "보고서", period: "2025-03 ~ 2025-06" }], "group-one");
    await runGroup({ yes: true });
    await runReview({
      yes: true,
      io: { show: () => {}, answer: async () => "팀장", decideMany: async (items) => ({ adopted: new Set(items.map((i) => i.rel)), excluded: new Set() }) },
    });

    const seen: unknown[] = [];
    const srv = await startUiServer({
      out,
      token: TOKEN,
      cliPath: "unused.js",
      html: (t) => `<!doctype html>${t}`,
      setupDeps: {
        jdChat: async (_dir, req) => {
          seen.push(req);
          return {
            reply: "로컬 ACP 분석 응답",
            agent: "claude",
            model: "haiku",
            experienceCount: 1,
            usage: { inputTokens: 120, outputTokens: 80, cachedReadTokens: 0, cachedWriteTokens: 0, totalTokens: 200 },
          };
        },
      },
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

    // Old AWS cloud addon routes are removed
    expect((await call("GET", "/api/addon/cloud")).status).toBe(404);

    // Empty request returns 400
    expect((await call("POST", "/api/jd-chat", { jdText: "   " })).status).toBe(400);

    // Valid JD chat succeeds locally
    const res = await call("POST", "/api/jd-chat", { jdText: "백엔드 엔지니어 채용", mode: "fast" });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ ok: true, reply: "로컬 ACP 분석 응답", agent: "claude", model: "haiku", experienceCount: 1 });
    expect(seen).toHaveLength(1);
  });
});
