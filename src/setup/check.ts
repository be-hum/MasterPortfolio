import { access, constants, readdir } from "node:fs/promises";
import { exec, execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { foreignConfigMessage } from "../core/paths.js";
import { loadConfig } from "../config/config.js";
import { AcpBridge, resolveSpawn } from "../agent/bridge.js";
import { DEFAULT_AGENTS, agentForStage, withLocalExecutable } from "../agent/agents.js";
import { GeminiApiBridge, geminiModelForStage, loadGeminiApiKey } from "../agent/gemini.js";
import { openBrowser } from "../ui/open.js";

const run = promisify(execFile);
const runShell = promisify(exec);

export type SupportedAgent = "claude" | "codex" | "gemini";
export type AgentProbe = { ok: true } | { ok: false; kind: string; label: string; fix: string };

/**
 * 에이전트 연결 확인: 분석 단계와 같은 설정(빠른 모델)으로 띄워 한 단어 답을 받는다(아주 적은 사용량).
 * 로그인이 풀렸으면 kind="auth".
 */
export async function probeAgent(config: Awaited<ReturnType<typeof loadConfig>>): Promise<AgentProbe> {
  if (config.agent === "gemini") {
    const key = loadGeminiApiKey();
    if (!key) return { ok: false, kind: "auth", label: "Gemini API 키가 설정돼 있지 않습니다", fix: "Google AI Studio API 키를 입력하세요" };
    const b = new GeminiApiBridge(geminiModelForStage("triage", { fast: config.models.geminiFast }), { apiKey: key });
    try {
      await b.start(); const s = await b.newSession();
      const r = await b.prompt(s, "연결 확인입니다. 'OK' 한 단어로만 답하세요.", 30_000);
      if (r.ok) return { ok: true };
      return { ok: false, kind: r.kind, label: `Gemini 응답 오류 (${r.kind}): ${r.detail}`,
        fix: r.kind === "auth" ? "유효한 Gemini API 키를 다시 입력하세요" : "네트워크 연결과 Gemini API 할당량을 확인하세요" };
    } catch (e) {
      return { ok: false, kind: "auth", label: e instanceof Error ? e.message : String(e), fix: "Gemini API 키를 확인하세요" };
    } finally { await b.stop(); }
  }
  ensureClaudeOnPath();
  let cfg = config.agents[config.agent] ? agentForStage(config, "triage") : null;
  if (!cfg) return { ok: false, kind: "config", label: `에이전트 설정 없음: ${config.agent}`, fix: "`mp init`을 다시 실행하세요" };
  if (cfg.command === "npx" && !cfg.env?.CLAUDE_CODE_EXECUTABLE && !cfg.env?.CODEX_PATH) {
    cfg = await withLocalExecutable(config.agent, cfg);
  }
  const b = new AcpBridge(cfg);
  try {
    await b.start(); const s = await b.newSession();
    const r = await b.prompt(s, "연결 확인입니다. 'OK' 한 단어로만 답하세요. 도구는 사용하지 마세요.", 120_000);
    if (r.ok) return { ok: true };
    const cliName = config.agent === "codex" ? "codex" : "claude";
    return { ok: false, kind: r.kind, label: `에이전트 응답 오류 (${r.kind}): ${r.detail}`,
      fix: r.kind === "auth" ? `${cliName} 로그인을 다시 진행하세요` : "에이전트 CLI와 ACP 어댑터 설치를 확인하세요" };
  } catch (e) {
    const kind = e instanceof Error && "kind" in e ? String((e as { kind: unknown }).kind) : "crash";
    return { ok: false, kind, label: `에이전트 실행 실패: ${e instanceof Error ? e.message : String(e)}`,
      fix: `${cfg.command} ${cfg.args.join(" ")} 명령이 동작하는지 확인하세요` };
  } finally { await b.stop(); }
}

/**
 * 오래 도는 백그라운드 서버는 시작할 때의 PATH를 그대로 가진다. 화면을 띄운 뒤 Claude/Codex CLI를 설치하면
 * (Windows는 레지스트리 PATH에만 추가됨) 서버가 못 찾으므로, 흔한 설치 위치와 현재 Node 실행 폴더를 PATH에 더한다.
 */
export function ensureClaudeOnPath(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): void {
  const home = homedir();
  const nodeDir = dirname(process.execPath);
  const dirs = platform === "win32"
    ? [
        nodeDir,
        join(home, ".local", "bin"),
        env.APPDATA ? join(env.APPDATA, "npm") : null,
        env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Programs", "claude") : null,
        env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "AnthropicClaude") : null,
      ]
    : [nodeDir, join(home, ".local", "bin"), join(home, ".claude", "local"), join(home, ".npm-global", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const sepC = platform === "win32" ? ";" : ":";
  const cur = (env[key] ?? "").split(sepC).filter(Boolean);
  const norm = (p: string) => (platform === "win32" ? p.toLowerCase().replace(/[\\/]+$/, "") : p.replace(/\/+$/, ""));
  const have = new Set(cur.map(norm));
  const add = dirs.filter((d): d is string => !!d && existsSync(d) && !have.has(norm(d)));
  if (add.length) env[key] = [...cur, ...add].join(sepC);
}

/** Claude Code / Codex CLI / Gemini API 설정 여부를 확인한다 */
export async function agentVersion(agent: SupportedAgent = "claude"): Promise<string | null> {
  if (agent === "gemini") {
    return loadGeminiApiKey() ? `Gemini API (${geminiModelForStage("triage")})` : null;
  }
  ensureClaudeOnPath();
  const bin = agent === "codex" ? "codex" : "claude";
  try {
    const { stdout } = process.platform === "win32"
      ? await runShell(`${bin} --version`, { windowsHide: true, timeout: 15_000 })
      : await run(bin, ["--version"], { windowsHide: true, timeout: 15_000 });
    const v = String(stdout).trim().split(/\r?\n/)[0];
    return v || null;
  } catch { return null; }
}

/** Claude Code CLI가 설치돼 있으면 버전 문자열, 없으면 null(처음 화면 11.7) */
export const claudeVersion = (): Promise<string | null> => agentVersion("claude");

export type ClaudeLoginStatus = { running: boolean; agent?: SupportedAgent; url: string | null; code: number | null; error: string | null; needsCode?: boolean };

/**
 * 에이전트(Claude / Codex) OAuth 브라우저 로그인을 백그라운드로 시작한다.
 * - Claude: 공식 `claude` CLI가 있으면 `claude auth login --claudeai`, 없으면 어댑터 내장 CLI(`--cli auth login --claudeai`) 사용
 * - Codex: 공식 `codex` CLI가 있으면 `codex login`, 없으면 `codex-acp`의 ACP `authenticate("chat-gpt")` 사용
 */
export function createAgentLoginRunner(deps: {
  open?: (url: string) => boolean;
  spawnFn?: typeof spawn;
  versionFn?: (agent: SupportedAgent) => Promise<string | null>;
  codexAcpAuth?: (timeoutMs: number) => Promise<void>;
  timeoutMs?: number;
} = {}) {
  let child: ChildProcess | null = null;
  let timer: NodeJS.Timeout | null = null;
  let acpBridge: AcpBridge | null = null;
  let state: ClaudeLoginStatus = { running: false, agent: "claude", url: null, code: null, error: null };

  const stop = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (child && child.exitCode === null && child.signalCode === null) {
      try { child.kill(); } catch { /* ignore */ }
    }
    child = null;
    const b = acpBridge;
    acpBridge = null;
    if (b) void b.stop().catch(() => {});
  };

  const start = async (agent: SupportedAgent = "claude"): Promise<ClaudeLoginStatus & { started: boolean }> => {
    if (agent === "gemini") {
      state = { running: false, agent, url: null, code: loadGeminiApiKey() ? 0 : 1, error: loadGeminiApiKey() ? null : "Gemini API 키를 먼저 저장하세요." };
      return { ...state, started: false };
    }
    if (state.running && (child || acpBridge)) return { ...state, started: false };
    ensureClaudeOnPath();
    const timeoutMs = deps.timeoutMs ?? 240_000;
    const ver = await (deps.versionFn ?? agentVersion)(agent);

    // Codex가 전역 설치되어 있지 않으면 codex-acp 내장 @openai/codex의 ACP authenticate("chat-gpt") 사용
    if (agent === "codex" && !ver) {
      state = { running: true, agent, url: null, code: null, error: null };
      const runAuth = deps.codexAcpAuth ?? (async (ms: number) => {
        const b = new AcpBridge(DEFAULT_AGENTS.codex);
        acpBridge = b;
        try {
          await b.start();
          await b.authenticate("chat-gpt", ms);
        } finally {
          if (acpBridge === b) acpBridge = null;
          await b.stop();
        }
      });
      void runAuth(timeoutMs).then(
        () => { state = { ...state, running: false, code: 0, error: null }; },
        (e) => { state = { ...state, running: false, code: 1, error: e instanceof Error ? e.message : String(e) }; },
      );
      return { ...state, started: true };
    }

    const plan = agent === "claude"
      ? (ver
          ? resolveSpawn("claude", ["auth", "login", "--claudeai"])
          : resolveSpawn(DEFAULT_AGENTS.claude.command, [...DEFAULT_AGENTS.claude.args, "--cli", "auth", "login", "--claudeai"]))
      : resolveSpawn("codex", ["login"]);

    const spawnFn = deps.spawnFn ?? spawn;
    const open = deps.open ?? openBrowser;
    state = { running: true, agent, url: null, code: null, error: null };
    const p = spawnFn(plan.file, plan.args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      shell: false,
      windowsVerbatimArguments: plan.windowsVerbatimArguments,
    });
    child = p;
    let opened = false;
    const onText = (chunk: string) => {
      // claude CLI가 자체적으로 브라우저를 연다고 출력하면 중복 탭을 띄우지 않고 URL만 기록한다
      if (/Opening browser/i.test(chunk)) opened = true;
      if (/Paste code/i.test(chunk)) state.needsCode = true;
      const m = chunk.match(/https:\/\/[^\s"'<>]+/);
      if (m && !state.url) {
        state.url = m[0];
        if (!opened) { opened = true; open(m[0]); }
      }
    };
    p.stdout?.setEncoding("utf8");
    p.stderr?.setEncoding("utf8");
    p.stdout?.on("data", onText);
    p.stderr?.on("data", onText);
    p.once("error", (e) => {
      if (timer) { clearTimeout(timer); timer = null; }
      child = null;
      state = { ...state, running: false, code: 1, error: e.message };
    });
    p.once("close", (code) => {
      if (timer) { clearTimeout(timer); timer = null; }
      child = null;
      const next: ClaudeLoginStatus = { running: false, agent, url: state.url, code: code ?? 1, error: code === 0 ? null : (state.error ?? `종료 코드 ${code ?? 1}`) };
      state = next;
    });
    timer = setTimeout(() => {
      if (child) {
        state.error = "로그인 대기 시간이 초과되었습니다 (4분).";
        stop();
        state.running = false;
        state.code = 1;
      }
    }, timeoutMs);
    timer.unref?.();
    return { ...state, started: true };
  };

  const submitCode = (rawCode: string): boolean => {
    const trimmed = rawCode.trim();
    if (!trimmed || !child?.stdin || !child.stdin.writable) return false;
    child.stdin.write(trimmed + "\n");
    return true;
  };

  return {
    start,
    submitCode,
    status: (): ClaudeLoginStatus => ({ ...state }),
    stop,
  };
}

/** 기존 이름 호환 래퍼 */
export function createClaudeLoginRunner(deps: {
  open?: (url: string) => boolean;
  spawnFn?: typeof spawn;
  versionFn?: () => Promise<string | null>;
  timeoutMs?: number;
} = {}) {
  const r = createAgentLoginRunner({
    open: deps.open,
    spawnFn: deps.spawnFn,
    versionFn: deps.versionFn ? () => deps.versionFn!() : undefined,
    timeoutMs: deps.timeoutMs,
  });
  return {
    start: () => r.start("claude"),
    status: r.status,
    stop: r.stop,
  };
}

export type CheckItem = { ok: boolean; label: string; fix?: string; warn?: boolean };

/** 환경 점검 결과를 항목 목록으로 돌려준다(mp doctor와 화면 설정이 함께 쓴다). 문구는 doctor 출력과 같다 */
export async function checkEnvironment(out: string | null, opts: { skipAgent?: boolean }): Promise<CheckItem[]> {
  const items: CheckItem[] = [];
  const ok = (label: string) => items.push({ ok: true, label });
  const bad = (label: string, fix: string) => items.push({ ok: false, label, fix });

  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 22) ok(`Node ${process.versions.node}`);
  else bad(`Node ${process.versions.node}`, "Node.js 22 이상을 설치하세요: https://nodejs.org");
  try { await run("git", ["--version"], { windowsHide: true }); ok("git"); }
  catch { items.push({ ok: false, warn: true, label: "git 없음 — git 저장소 분석(다음 버전)에 필요합니다." }); }

  if (!out) { bad("설정 없음", "`mp init`을 실행하세요"); return items; }
  let config;
  try { config = await loadConfig(out); }
  catch { bad(`설정 파일을 읽을 수 없음: ${out}`, "`mp init`을 다시 실행하세요"); return items; }
  try { await access(out, constants.W_OK); ok(`결과 폴더 쓰기 가능: ${out}`); }
  catch { bad(`결과 폴더 쓰기 불가: ${out}`, "권한을 확인하거나 `mp init`으로 다른 폴더를 지정하세요"); }

  const foreign = foreignConfigMessage(config.scanFolders);
  if (foreign) items.push({ ok: false, warn: true, label: foreign });
  for (const f of foreign ? [] : config.scanFolders) {
    try { await readdir(f); ok(`읽기 가능: ${f}`); }
    catch (e) {
      const fix = process.platform === "darwin" && (e as NodeJS.ErrnoException)?.code === "EPERM"
        ? "시스템 설정 → 개인정보 보호 및 보안 → 전체 디스크 접근 권한(또는 파일 및 폴더)에서 사용 중인 터미널 앱을 허용하세요"
        : "폴더가 존재하는지, 권한이 있는지 확인하세요";
      bad(`읽기 불가: ${f}`, fix);
    }
  }

  if (!opts.skipAgent) {
    const r = await probeAgent(config);
    if (r.ok) ok(`에이전트 연결: ${config.agent}`);
    else bad(r.label, r.fix);
  }
  return items;
}
