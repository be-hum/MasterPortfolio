import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_API_BASE_URL, isValidUserId, loadDotEnv, parseDotEnv, resolveChatbotConfig, type ChatbotConfig } from "../src/config.js";
import { chatWithJdBot } from "../src/client.js";
import { startChatServer } from "../src/server.js";
import { runChatbotCli } from "../src/cli.js";

const CFG: ChatbotConfig = {
  apiBaseUrl: "https://example.execute-api.us-east-1.amazonaws.com",
  apiKey: "secret-api-key",
  userId: "kmu-proj-03",
  region: "us-east-1",
};

describe("jd-chatbot standalone app", () => {
  it("parses .env, auto-generates anonymous user_id without .env, and validates URL", () => {
    const dir = mkdtempSync(join(tmpdir(), "jd-chat-"));
    try {
      const envFile = join(dir, ".env");
      const cloudFile = join(dir, "cloud.json");
      writeFileSync(envFile, 'MP_API_BASE_URL=https://api.example.com/\nMP_API_KEY="k1"\nMP_USER_ID=alice\n');
      assert.deepEqual(parseDotEnv("A=1\n#B=2\nC='v'"), { A: "1", C: "v" });

      const target: Record<string, string | undefined> = { MP_USER_ID: "preset" };
      loadDotEnv(envFile, target);
      assert.equal(target.MP_USER_ID, "preset");
      assert.equal(target.MP_API_KEY, "k1");

      assert.equal(isValidUserId("kmu-proj-03"), true);
      assert.equal(isValidUserId("../evil"), false);

      const anonCfg = resolveChatbotConfig({ MP_CLOUD_FILE: cloudFile });
      assert.equal(anonCfg.apiBaseUrl, DEFAULT_API_BASE_URL);
      assert.equal(anonCfg.apiKey, undefined);
      assert.match(anonCfg.userId, /^u-[0-9a-f]{16}$/);
      assert.equal(resolveChatbotConfig({ MP_CLOUD_FILE: cloudFile }).userId, anonCfg.userId);

      assert.throws(() => resolveChatbotConfig({ MP_CLOUD_FILE: cloudFile, MP_API_BASE_URL: "ftp://bad", MP_USER_ID: "u1" }));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs multi-turn CLI chat loop without apiKey and forwards history", async () => {
    const payloads: unknown[] = [];
    const seenHeaders: Array<Record<string, string> | undefined> = [];
    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders.push(init?.headers as Record<string, string>);
      const body = JSON.parse(String(init?.body));
      payloads.push(body);
      return new Response(JSON.stringify({
        reply: `응답 #${payloads.length}`,
        model_id: "us.amazon.nova-lite-v1:0",
        cache_point_enabled: true,
        stop_reason: "end_turn",
        usage: { inputTokens: 20, outputTokens: 30, totalTokens: 50, cacheReadInputTokens: payloads.length > 1 ? 1000 : 0, cacheWriteInputTokens: payloads.length === 1 ? 1000 : 0 },
      }), { status: 200 });
    }) as typeof fetch;

    const dir = mkdtempSync(join(tmpdir(), "jd-chat-cli-"));
    try {
      const answers = ["클라우드 백엔드 JD", "면접 질문 1번 답안 작성해 줘", "/q"];
      const code = await runChatbotCli({
        env: { MP_CLOUD_FILE: join(dir, "cloud.json"), MP_API_BASE_URL: CFG.apiBaseUrl },
        fetchFn: mockFetch,
        askLine: async () => answers.shift() ?? null,
      });
      assert.equal(code, 0);
      assert.equal(payloads.length, 2);
      assert.equal(seenHeaders[0]?.["x-api-key"], undefined);
      assert.equal((payloads[1] as { messages: unknown[] }).messages.length, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces token auth, input validation, and hides apiKey in standalone web UI server", async () => {
    const mockFetch = (async () => new Response(JSON.stringify({
      reply: "JD 분석 결과",
      model_id: "us.amazon.nova-lite-v1:0",
      cache_point_enabled: true,
      stop_reason: "end_turn",
      usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30, cacheReadInputTokens: 0, cacheWriteInputTokens: 900 },
    }), { status: 200 })) as typeof fetch;

    const srv = await startChatServer({ config: () => CFG, fetchFn: mockFetch });
    try {
      const unauth = await fetch(`${srv.url}/api/status`);
      assert.equal(unauth.status, 401);

      const statusRes = await fetch(`${srv.url}/api/status`, { headers: { "x-jd-token": srv.token } });
      assert.equal(statusRes.status, 200);
      const statusJson = await statusRes.json() as Record<string, unknown>;
      assert.equal(statusJson.configured, true);
      assert.equal(JSON.stringify(statusJson).includes(CFG.apiKey!), false);

      const badRes = await fetch(`${srv.url}/api/chat`, {
        method: "POST",
        headers: { "x-jd-token": srv.token, "content-type": "application/json" },
        body: JSON.stringify({ jdText: "ok", extraField: 1 }),
      });
      assert.equal(badRes.status, 400);

      const chatRes = await fetch(`${srv.url}/api/chat`, {
        method: "POST",
        headers: { "x-jd-token": srv.token, "content-type": "application/json" },
        body: JSON.stringify({ jdText: "AWS 서버리스 JD", mode: "fast" }),
      });
      assert.equal(chatRes.status, 200);
      const chatJson = await chatRes.json() as { reply: string; usage: { cacheWriteInputTokens: number } };
      assert.equal(chatJson.reply, "JD 분석 결과");
      assert.equal(chatJson.usage.cacheWriteInputTokens, 900);
    } finally {
      await srv.close();
    }
  });

  it("rejects invalid user_id in chatWithJdBot", async () => {
    await assert.rejects(() => chatWithJdBot(CFG, { userId: "../bad", jdText: "JD" }));
  });
});
