import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildJdChatPrompt, runJdChat } from "../../src/analyzer/jdChat.js";
import { saveConfig } from "../../src/config/config.js";
import { mkTmp } from "../helpers/tmp.js";
import { seedCards } from "../helpers/cards.js";
import { runGroup } from "../../src/commands/group.js";
import { runReview } from "../../src/commands/review.js";
import { loadConfig } from "../../src/config/config.js";

const FAKE = resolve("test/fake-agent/fake-agent.ts");
const TSX = pathToFileURL(resolve("node_modules/tsx/dist/loader.mjs")).href;
const dirs: string[] = [];

describe("jdChat (local ACP & Gemini)", () => {
  beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
  afterEach(async () => {
    vi.restoreAllMocks();
    delete process.env.MP_OUTPUT_DIR;
    await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("buildJdChatPrompt masks PII and isolates record/JD with nonces", () => {
    const prompt = buildJdChatPrompt({
      schema_version: 1,
      generated_at: "2026-12-14",
      total_experiences: 1,
      groups: [{
        category: "프로젝트",
        items: [{
          rel: "experiences/p1.md", title: "보안 소켓", category: "프로젝트", period: "2025-03",
          org: null, role: "팀장", team: null, contribution: "직접 수행", skills: ["C", "Linux"],
          metrics: [], star: null, evidence: [],
        }],
      }],
    }, {
      jdText: "담당자 연락처 010-1234-5678 / 백엔드 개발",
      question: "강조할 점 알려줘 010-9999-8888",
      messages: [{ role: "user", text: "이전 질문" }, { role: "assistant", text: "이전 답변" }],
    });

    expect(prompt).toContain("<MASTER_RECORD nonce=");
    expect(prompt).toContain("<JD_TEXT nonce=");
    expect(prompt).toContain("<USER_QUESTION nonce=");
    expect(prompt).toContain("보안 소켓");
    expect(prompt).not.toContain("010-1234-5678");
    expect(prompt).not.toContain("010-9999-8888");
    expect(prompt).toContain("지원자: 이전 질문");
    expect(prompt).toContain("코치: 이전 답변");
  });

  it("runJdChat runs locally via configured ACP agent with mode-specific model", async () => {
    const out = await mkTmp("mp-jd-acp-");
    dirs.push(out);
    process.env.MP_OUTPUT_DIR = out;

    await seedCards(out, [{ title: "보고서", period: "2025-03 ~ 2025-06" }], "group-one");
    await runGroup({ yes: true });
    await runReview({
      yes: true,
      io: { show: () => {}, answer: async () => "팀장", decideMany: async (items) => ({ adopted: new Set(items.map((i) => i.rel)), excluded: new Set() }) },
    });

    const cfg = await loadConfig(out);
    const logPath = join(out, "acp-jd.jsonl");
    cfg.agents.claude = {
      command: process.execPath,
      args: ["--import", TSX, FAKE],
      env: { FAKE_AGENT_SCENARIO: "garbage", FAKE_AGENT_LOG: logPath },
    };
    await saveConfig(out, cfg);

    const fast = await runJdChat(out, { jdText: "보안 엔지니어 채용", mode: "fast" });
    expect(fast.agent).toBe("claude");
    expect(fast.model).toBe(cfg.models.triage);
    expect(fast.experienceCount).toBe(1);
    expect(fast.reply.length).toBeGreaterThan(0);

    const deep = await runJdChat(out, { question: "후속 질문", messages: [{ role: "user", text: "hi" }], mode: "reasoning" });
    expect(deep.model).toBe(cfg.models.judge);

    const logLines = (await readFile(logPath, "utf8")).trim().split("\n").map((l) => JSON.parse(l) as { call?: number; text?: string; model?: string });
    const prompts = logLines.filter((l) => typeof l.call === "number");
    expect(prompts).toHaveLength(2);
    expect(prompts[0]!.model).toBe(cfg.models.triage);
    expect(prompts[1]!.model).toBe(cfg.models.judge);
    expect(prompts[0]!.text).toContain("<MASTER_RECORD");
  });
});
