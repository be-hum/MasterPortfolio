import { afterEach, describe, expect, it } from "vitest";
import { EventEmitter } from "node:events";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { checkEnvironment, createAgentLoginRunner, createClaudeLoginRunner } from "../../src/setup/check.js";
import { saveConfig, defaultConfig } from "../../src/config/config.js";
import { mkTmp } from "../helpers/tmp.js";

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });

describe("checkEnvironment", () => {
  it("reports missing setup", async () => {
    const items = await checkEnvironment(null, { skipAgent: true });
    expect(items).toContainEqual({ ok: false, label: "설정 없음", fix: "`mp init`을 실행하세요" });
  });
  it("reports ok items for output and scan folders", async () => {
    const d = await mkTmp("mp-chk-"); dirs.push(d);
    const docs = join(d, "docs"); await mkdir(docs);
    await saveConfig(d, defaultConfig({ university: { input: "", keywords: [] }, scanFolders: [docs], agent: "claude" }));
    const items = await checkEnvironment(d, { skipAgent: true });
    expect(items).toContainEqual({ ok: true, label: `결과 폴더 쓰기 가능: ${d}` });
    expect(items).toContainEqual({ ok: true, label: `읽기 가능: ${docs}` });
    expect(items.some((i) => i.label.startsWith("에이전트"))).toBe(false);
  });
});

describe("createClaudeLoginRunner", () => {
  it("falls back to bundled claude-agent-acp --cli auth login when global claude is not installed", async () => {
    const calls: Array<{ file: string; args: readonly string[] }> = [];
    const fakeChild = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding: () => {} }),
      stderr: Object.assign(new EventEmitter(), { setEncoding: () => {} }),
      exitCode: null as number | null,
      signalCode: null,
      kill: () => true,
    });
    const r = createClaudeLoginRunner({
      versionFn: async () => null,
      spawnFn: ((file: string, args: readonly string[]) => {
        calls.push({ file, args });
        return fakeChild;
      }) as never,
    });
    const res = await r.start();
    expect(res.started).toBe(true);
    expect(res.running).toBe(true);
    expect(res.agent).toBe("claude");
    expect(calls).toHaveLength(1);
    const cmdStr = calls[0]!.args.join(" ");
    expect(cmdStr).toContain("--cli");
    expect(cmdStr).toContain("auth");
    expect(cmdStr).toContain("login");
    expect(cmdStr).toContain("--claudeai");
    fakeChild.exitCode = 0;
    fakeChild.emit("close", 0);
  });

  it("captures OAuth URL, opens browser once, and finishes on exit 0", async () => {
    const opened: string[] = [];
    const fakeChild = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding: () => {} }),
      stderr: Object.assign(new EventEmitter(), { setEncoding: () => {} }),
      exitCode: null as number | null,
      signalCode: null,
      kill: () => true,
    });
    const r = createClaudeLoginRunner({
      versionFn: async () => "2.1.0 (Claude Code)",
      open: (u) => { opened.push(u); return true; },
      spawnFn: (() => fakeChild) as never,
    });
    const started = await r.start();
    expect(started.started).toBe(true);
    expect(started.running).toBe(true);

    fakeChild.stdout.emit("data", "Open: https://claude.ai/oauth/authorize?code=123\n");
    expect(opened).toEqual(["https://claude.ai/oauth/authorize?code=123"]);
    expect(r.status().url).toBe("https://claude.ai/oauth/authorize?code=123");

    fakeChild.exitCode = 0;
    fakeChild.emit("close", 0);
    expect(r.status()).toEqual({ running: false, agent: "claude", url: "https://claude.ai/oauth/authorize?code=123", code: 0, error: null });
  });

  it("supports codex CLI login when installed", async () => {
    const calls: Array<{ file: string; args: readonly string[] }> = [];
    const fakeChild = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding: () => {} }),
      stderr: Object.assign(new EventEmitter(), { setEncoding: () => {} }),
      exitCode: null as number | null,
      signalCode: null,
      kill: () => true,
    });
    const r = createAgentLoginRunner({
      versionFn: async (ag) => (ag === "codex" ? "codex-cli 0.50.0" : null),
      spawnFn: ((file: string, args: readonly string[]) => {
        calls.push({ file, args });
        return fakeChild;
      }) as never,
    });
    const started = await r.start("codex");
    expect(started.started).toBe(true);
    expect(started.agent).toBe("codex");
    expect(calls[0]!.args.join(" ")).toContain("login");
    fakeChild.exitCode = 0;
    fakeChild.emit("close", 0);
    expect(r.status().code).toBe(0);
  });

  it("avoids duplicate browser launch when CLI prints Opening browser, and forwards submitted OAuth code to stdin", async () => {
    const opened: string[] = [];
    const written: string[] = [];
    const fakeChild = Object.assign(new EventEmitter(), {
      stdin: { writable: true, write: (s: string) => { written.push(s); return true; } },
      stdout: Object.assign(new EventEmitter(), { setEncoding: () => {} }),
      stderr: Object.assign(new EventEmitter(), { setEncoding: () => {} }),
      exitCode: null as number | null,
      signalCode: null,
      kill: () => true,
    });
    const r = createAgentLoginRunner({
      versionFn: async () => "2.1.330 (Claude Code)",
      open: (u) => { opened.push(u); return true; },
      spawnFn: (() => fakeChild) as never,
    });
    await r.start("claude");
    fakeChild.stdout.emit("data", "Opening browser to sign in…\nhttps://claude.ai/oauth/authorize?z-test\nPaste code here if prompted > ");
    expect(opened).toEqual([]);
    expect(r.status().url).toBe("https://claude.ai/oauth/authorize?z-test");
    expect(r.status().needsCode).toBe(true);
    expect(r.submitCode("  my-auth-code  ")).toBe(true);
    expect(written).toEqual(["my-auth-code\n"]);
    fakeChild.exitCode = 0;
    fakeChild.emit("close", 0);
    expect(r.status().needsCode).toBeUndefined();
  });
});
