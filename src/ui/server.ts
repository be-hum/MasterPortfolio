import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import { CATEGORIES, CONTRIBUTIONS, KEYWORD_LIMITS, REVIEW_STATES, type ExperienceFrontmatter, type State } from "../core/schema.js";
import { CORRUPT_STATE_MSG, loadState } from "../store/state.js";
import { acceptExperienceEdit, listExperiences, saveExperience, type LoadedExperience } from "../store/experiences.js";
import { decideReview, recordAnswer } from "../review/session.js";
import { clampKeywords } from "../analyzer/keywords.js";
import { buildUiState, loadFileTitles } from "./model.js";
import { suggestFolders, defaultOutputDir } from "../setup/folders.js";
import { createSetupConfig, normalizeFolderInput, validateSetup, SetupError } from "../setup/config.js";
import { discoverWebEntries, normalizeWebUrl } from "../extractors/web.js";
import { pathKey } from "../core/paths.js";
import { checkEnvironment, agentVersion, createAgentLoginRunner, ensureClaudeOnPath, probeAgent, type AgentProbe, type ClaudeLoginStatus, type SupportedAgent } from "../setup/check.js";
import { DEFAULT_AGENTS, UI_AGENTS, withLocalExecutable } from "../agent/agents.js";
import { loadGeminiApiKey, saveGeminiApiKey } from "../agent/gemini.js";
import { pickFolder, PickUnavailable } from "../setup/pickFolder.js";
import { expandUniversity } from "../discovery/universities.js";
import { findDecisionKey, resetScopeDecisions, setScopeDecision } from "../discovery/scopeDecisions.js";
import { isoNow } from "../store/cards.js";
import { defaultConfig, loadConfig, saveConfig } from "../config/config.js";
import { killTree, spawnGroupOptions } from "./killTree.js";
import { APP_ID, tokenId } from "./runtime.js";
import { refreshMaster, writeMasterFiles } from "../commands/master.js";
import { writeFileAtomic } from "../core/atomicWrite.js";
import { join } from "node:path";
import {
  chatJdWithBedrock,
  downloadMasterFromS3,
  isValidUserId,
  loadCloudAddon,
  publicCloudAddonState,
  saveCloudAddon,
  uploadMasterToS3,
  type ChatMessage,
  type ChatMode,
  type FetchLike,
} from "../addon/cloud.js";
import { CHAIN, PROGRESS_PREFIX, SUMMARY_PREFIX, chainProgress, etaSeconds, overallProgress, type ProgressEvent } from "../core/progress.js";

export type SetupDeps = {
  suggest?: typeof suggestFolders; pick?: typeof pickFolder; check?: typeof checkEnvironment;
  create?: typeof createSetupConfig; defaultOutput?: () => Promise<string>;
  /** 화면을 열 때 알릴 새 폴더(기본: Windows에서 WSL 홈 안의 자료 폴더) */
  folderHints?: (keywords: string[]) => Promise<FolderHint[]>;
  /** master 자동 갱신(테스트 주입용) */
  refreshMaster?: (out: string) => Promise<void>;
  /** Claude Code CLI 버전(없으면 null) */
  claudeVersion?: () => Promise<string | null>;
  /** 에이전트(Claude) 연결·로그인 확인 */
  probe?: (config: Awaited<ReturnType<typeof loadConfig>>) => Promise<AgentProbe>;
  /** 블로그·웹 링크 RSS/글 미리 확인(테스트 주입용) */
  webPreview?: (url: string) => Promise<Array<{ url: string; title?: string }>>;
  /** 선택 클라우드/JD 챗봇 확장 모듈 테스트 주입 */
  addonFile?: string;
  addonFetch?: FetchLike;
  /** Claude/Codex/Gemini OAuth 로그인 테스트 주입 */
  claudeLogin?: (agent?: SupportedAgent) => Promise<ClaudeLoginStatus & { started: boolean }>;
  claudeLoginStatus?: () => ClaudeLoginStatus;
};
export type FolderHint = { path: string; label: string; kind?: string };
/** 화면을 열 때 알릴 폴더: 클라우드(OneDrive 등)·다른 드라이브·WSL. 이름 검색(느림)은 하지 않는다 */
async function defaultFolderHints(keywords: string[]): Promise<FolderHint[]> {
  if (process.platform !== "win32" && process.platform !== "darwin") return [];
  const all = await suggestFolders(keywords, { candidates: async () => [] });
  return all.filter((f) => f.kind === "cloud" || f.kind === "drive" || f.kind === "wsl").map(({ path, label, kind }) => ({ path, label, kind }));
}
/** out이 null이면 설정 모드: 처음 설정 API만 열려 있다 */
export type UiServerOptions = { out: string | null; port?: number; token: string; cliPath: string; html: (token: string) => string; onShutdown?: () => void; setupDeps?: SetupDeps; masterDelayMs?: number;
  /** 차례로 시도할 포트(사용 중이면 다음). 없으면 port 하나(또는 무작위) */
  ports?: number[];
  /** /api/ping이 알려 줄 버전(백그라운드 실행기의 같은 버전 확인용) */
  version?: string;
  /** 화면이 이만큼(ms) 아무 요청도 하지 않고 작업도 없으면 onShutdown(백그라운드 서버). 0·없음이면 끄지 않음 */
  idleMs?: number;
  /** 자동 종료를 확인하는 간격(테스트용, 기본 60초) */
  idleCheckMs?: number };
export type JobProgress = { stage: string; done: number; total: number; overall: number | null; etaSec: number | null };
export type JobState = { kind: string; running: boolean; code: number | null; lines: string[]; progress: JobProgress | null;
  /** 완료 요약: 작업이 보낸 @@summary, 없으면 마지막 표준 출력 줄 */
  summary: string | null;
  /** 사용자가 [중지]를 눌렀음(끝날 때까지 running은 true) */
  stopped: boolean;
  /** [한 번에 정리]: 지금 몇 번째 작업인지 */
  step: { index: number; count: number; kind: string } | null };

const COOKIE = "mp_t";
/** 쿠키에는 토큰 원본 대신 토큰에서 만든 값을 넣는다(쿠키는 포트를 가리지 않아 다른 localhost 서버로도 전송되므로) */
export const cookieValue = (token: string) => createHmac("sha256", token).update("mp-cookie-v1").digest("hex");
const LOGIN_CODE_MS = 60_000;
function cookieOf(req: IncomingMessage): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return null;
}
/** 쿠키가 없거나 틀린 브라우저: 바로가기로 다시 열라는 안내(HTML) */
function sendLocked(res: ServerResponse) {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MasterPortfolio</title>
<style>body{margin:0;font:15px/1.6 system-ui,-apple-system,"Segoe UI","Malgun Gothic",sans-serif;background:#f5f7fb;color:#1b2333;display:grid;place-items:center;min-height:100vh}
main{max-width:460px;margin:16px;padding:28px;background:#fff;border:1px solid #e3e8f0;border-radius:16px;box-shadow:0 8px 24px rgba(20,40,80,.06)}h1{font-size:19px;margin:0 0 8px}p{margin:8px 0;color:#4a5568}</style></head>
<body><main><h1>MasterPortfolio를 바로가기로 열어 주세요</h1><p>이 브라우저는 아직 연결되지 않았습니다. 바탕 화면·시작 메뉴의 <b>MasterPortfolio</b>(또는 압축을 푼 폴더의 실행 파일)를 실행하면 이 브라우저에서 열리고, 그다음부터는 이 주소를 즐겨찾기로 바로 열 수 있습니다.</p></main></body></html>`;
  return send(res, 401, html, "text/html; charset=utf-8");
}

const MAX_BODY = 1024 * 1024;
const MAX_DRAIN = 64 * 1024 * 1024;
const MAX_LINES = 200;
const STEP_LABEL: Record<string, string> = { scan: "스캔", group: "묶기", apply: "반영", keywords: "키워드", master: "master" };
const JOBS: Record<string, string[]> = {
  scan: ["scan", "--yes"],
  group: ["group", "--yes"],
  apply: ["review", "--apply-only", "--yes"],
  keywords: ["keywords", "--yes"],
  master: ["master"],
};
const UiEdit = z.object({
  title: z.string().min(1).max(120), period: z.string().nullable(), org: z.string().nullable(), role: z.string().nullable(),
  team_size: z.number().int().positive().nullable(),
  contribution: z.enum(CONTRIBUTIONS).nullable(), category: z.enum(CATEGORIES).nullable(),
  keywords: z.array(z.string()), outcome_keywords: z.array(z.string()), skills: z.array(z.string()), metrics: z.array(z.string()),
}).partial().strict();
const AddonCloudPatch = z.object({
  enabled: z.boolean(),
  apiBaseUrl: z.string().min(1).max(500),
  userId: z.string().refine(isValidUserId, "유효하지 않은 사용자 ID입니다 (영문·숫자·._-, 최대 64자, '..' 불가)."),
  apiKey: z.string().max(500),
  encryptionKey: z.string().max(500),
  regenerateUserId: z.boolean(),
}).partial().strict();
const AddonSyncBody = z.object({ action: z.enum(["upload", "download"]) }).strict();
const AddonChatBody = z.object({
  jdText: z.string().max(100_000).optional(),
  question: z.string().max(20_000).optional(),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().min(1).max(100_000) })).max(50).optional(),
  mode: z.enum(["fast", "reasoning"]).optional(),
  syncFirst: z.boolean().optional(),
}).strict();

class HttpError extends Error { constructor(public status: number, msg: string, public extra: Record<string, unknown> = {}) { super(msg); } }

const digest = (s: string) => createHash("sha256").update(s).digest();
/** 길이가 달라도 안전하게 비교하려고 해시한 뒤 timingSafeEqual */
const sameToken = (a: unknown, b: string) => typeof a === "string" && timingSafeEqual(digest(a), digest(b));

function send(res: ServerResponse, status: number, body: unknown, type = "application/json; charset=utf-8") {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  // 다른 localhost 페이지가 이 화면을 iframe에 넣어 클릭을 가로채지 못하게(같은 사이트로 취급되는 다른 포트 포함)
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" });
  res.end(text);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let size = 0; const chunks: Buffer[] = []; let over = Number(req.headers["content-length"] ?? 0) > MAX_BODY;
  await new Promise<void>((ok, fail) => {
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) over = true;
      if (!over) chunks.push(c);
      else if (size > MAX_DRAIN) { req.destroy(); fail(new HttpError(413, "본문이 너무 큽니다(최대 1MB).")); }
    });
    req.on("end", ok);
    req.on("error", fail);
  });
  if (over) throw new HttpError(413, "본문이 너무 큽니다(최대 1MB).");
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); }
  catch { throw new HttpError(400, "JSON 형식이 아닙니다."); }
}

const obj = (b: unknown): Record<string, unknown> => {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "요청 형식이 올바르지 않습니다.");
  return b as Record<string, unknown>;
};

export async function startUiServer(o: UiServerOptions): Promise<{ loginUrl(): string; port: number; close(): Promise<void> }> {
  const { token } = o;
  // 화면에 넣는 API 키는 이 서버 프로세스에서만 유효(다시 시작하면 바뀜). 실행기·테스트는 토큰 원본도 쓸 수 있다
  const sessionKey = randomBytes(32).toString("hex");
  const cookie = cookieValue(token);
  // 브라우저를 열 때 주소에 붙이는 일회용 코드(60초, 한 번만): 주소·방문 기록에 토큰이 남지 않게
  const loginCodes = new Map<string, number>();
  const mintCode = () => {
    const now = Date.now();
    for (const [c, exp] of loginCodes) if (exp < now) loginCodes.delete(c);
    const c = randomBytes(24).toString("hex");
    loginCodes.set(c, now + LOGIN_CODE_MS);
    return c;
  };
  const useCode = (c: string) => {
    const exp = loginCodes.get(c);
    if (exp === undefined) return false;
    loginCodes.delete(c);
    return exp >= Date.now();
  };
  let lastSeen = Date.now();
  let out: string | null = o.out;
  const sd = o.setupDeps ?? {};
  let picking = false;
  const agentLogin = createAgentLoginRunner();
  const needSetup = () => new HttpError(409, "처음 설정이 필요합니다.");
  const cur = (): string => { if (out === null) throw needSetup(); return out; };
  let port = 0;
  let job: { kind: string; running: boolean; code: number | null; lines: string[]; child: ChildProcess | null; progress: ProgressEvent | null; startedAt: number; maxOverall: number; summary: string | null; lastOut: string | null; stopped: boolean; step: number; stepKinds: string[]; stepSummaries: string[] } | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; };
  const jobState = (): JobState | null => {
    if (!job) return null;
    const p = job.progress;
    const chain = job.stepKinds.length > 1;
    const raw = chain ? chainProgress(job.step, p) : p ? overallProgress(job.kind, p) : null;
    // 범위 정리 뒤 파일을 다시 찾는 등 앞 단계로 돌아가도 전체 %는 뒤로 가지 않는다
    if (raw !== null) job.maxOverall = Math.max(job.maxOverall, raw);
    const overall = raw === null ? null : job.maxOverall;
    return {
      kind: job.kind, running: job.running, code: job.code, lines: [...job.lines], stopped: job.stopped,
      summary: job.running ? null : job.stopped ? "사용자가 중지함 — 이미 만든 카드는 저장되어 있고, 다음 실행에서 이어서 처리합니다"
        : chain ? job.stepSummaries.join(" / ") || null : (job.summary ?? job.lastOut),
      progress: p || chain ? { ...(p ?? { stage: job.stepKinds[job.step] ?? job.kind, done: 0, total: 0 }), overall, etaSec: job.running ? etaSeconds(overall, Date.now() - job.startedAt) : null } : null,
      step: chain ? { index: job.step, count: job.stepKinds.length, kind: job.stepKinds[Math.min(job.step, job.stepKinds.length - 1)] } : null,
    };
  };

  async function fresh(): Promise<{ state: State; exps: LoadedExperience[] }> {
    const dir = cur();
    const { state, problem } = await loadState(dir);
    if (problem === "corrupt") throw new HttpError(500, CORRUPT_STATE_MSG);
    return { state, exps: await listExperiences(dir, state) };
  }
  const find = (exps: LoadedExperience[], rel: unknown) => {
    const e = typeof rel === "string" ? exps.find((x) => x.rel === rel) : undefined;
    if (!e) throw new HttpError(404, "경험 카드를 찾을 수 없습니다.");
    return e;
  };
  const editedErr = () => new HttpError(409, "바깥에서 편집됨 — 받아들이기 후 다시 시도하세요.");
  const write = async (state: State, e: LoadedExperience, fm: ExperienceFrontmatter) => {
    if ("skipped" in (await saveExperience(cur(), state, e, fm))) throw editedErr();
  };

  function startJob(kind: string) {
    const outDir = cur();
    if (job?.running) throw new HttpError(409, "이미 작업이 실행 중입니다.");
    const stepKinds = kind === "all" ? CHAIN.map(([k]) => k) : [kind];
    if (!stepKinds.every((k) => JOBS[k])) throw new HttpError(400, "알 수 없는 작업입니다.");
    const j = { kind, running: true, code: null as number | null, lines: [] as string[], child: null as ChildProcess | null, progress: null as ProgressEvent | null, startedAt: Date.now(), maxOverall: 0, summary: null as string | null, lastOut: null as string | null, stopped: false,
      step: 0, stepKinds, stepSummaries: [] as string[] };
    job = j;
    const push = (l: string, fromStdout = false) => {
      if (l.startsWith(SUMMARY_PREFIX)) { j.summary = l.slice(SUMMARY_PREFIX.length).trim() || null; return; }
      // 진행률 줄(@@progress {...})은 로그에 넣지 않고 상태로만 쓴다
      if (l.startsWith(PROGRESS_PREFIX)) {
        try { const ev = JSON.parse(l.slice(PROGRESS_PREFIX.length)) as ProgressEvent; if (typeof ev.stage === "string" && Number.isFinite(ev.done) && Number.isFinite(ev.total)) j.progress = ev; } catch { /* 무시 */ }
        return;
      }
      if (fromStdout && l.trim()) j.lastOut = l.trim();
      j.lines.push(l); if (j.lines.length > MAX_LINES) j.lines.splice(0, j.lines.length - MAX_LINES);
    };
    // 작업이 끝난 뒤에도 바로 꺼지지 않게(결과를 볼 시간) 자동 종료 시계를 다시 잰다
    const finish = (code: number | null) => { j.running = false; j.code = code ?? 1; j.child = null; lastSeen = Date.now(); };
    // 연쇄 작업은 앞 작업이 성공해야 다음으로 간다(실패·예산 중단·[중지]면 거기서 멈춤)
    const runStep = () => {
      const k = j.stepKinds[j.step];
      ensureClaudeOnPath();
      if (j.stepKinds.length > 1) push(`── ${j.step + 1}/${j.stepKinds.length} ${STEP_LABEL[k] ?? k} ──`);
      j.summary = null; j.lastOut = null; j.progress = null;
      const child = spawn(process.execPath, [o.cliPath, ...JOBS[k]], { cwd: process.cwd(), env: { ...process.env, MP_OUTPUT_DIR: outDir, MP_PROGRESS: "1" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, ...spawnGroupOptions() });
      j.child = child;
      for (const st of [child.stdout!, child.stderr!]) {
        let buf = "";
        const isOut = st === child.stdout;
        st.setEncoding("utf8");
        st.on("data", (d: string) => { buf += d; const parts = buf.split(/\r?\n/); buf = parts.pop()!; for (const l of parts) push(l, isOut); });
        st.on("end", () => { if (buf) push(buf, isOut); buf = ""; });
      }
      let done = false;
      const end = (code: number | null) => {
        if (done) return; done = true;
        if (j.stepKinds.length > 1) {
          const sum = j.summary ?? j.lastOut;
          j.stepSummaries.push(`${STEP_LABEL[k] ?? k}: ${code === 0 ? sum ?? "완료" : `실패(코드 ${code ?? 1})${sum ? " " + sum : ""}`}`);
        }
        if (code === 0 && !j.stopped && j.step + 1 < j.stepKinds.length) { j.step++; runStep(); return; }
        if (code === 0) j.step = j.stepKinds.length;
        finish(code);
      };
      child.on("error", (e) => { push(`실행 실패: ${e.message}`); end(1); });
      child.on("close", (code) => end(code));
    };
    runStep();
  }

  // 새 폴더 제안: 서버를 띄운 뒤 한 번만 찾는다(WSL 접근은 느리고 배포판을 깨울 수 있음)
  let hintCache: Promise<FolderHint[]> | null = null;
  const hints = (keywords: string[]) => {
    if (!hintCache) {
      const f = sd.folderHints ?? defaultFolderHints;
      hintCache = f(keywords).catch(() => []);
    }
    return hintCache;
  };
  /** \\wsl$\ 와 \\wsl.localhost\ 는 같은 곳 */
  const hintKey = (p: string) => pathKey(p.replace(/^\\\\wsl\$\\/i, "\\\\wsl.localhost\\"));
  const newHints = (list: FolderHint[], c: { scanFolders: string[]; dismissedFolders: string[] }) => {
    // 이미 스캔하는 폴더 안에 있는 제안은 뺀다(같은 곳을 두 번 훑지 않게). 다시 묻지 않기로 한 폴더는 그 경로만
    const roots = c.scanFolders.map(hintKey);
    const dismissed = new Set(c.dismissedFolders.map(hintKey));
    return list.filter((h) => { const k = hintKey(h.path); return !dismissed.has(k) && !roots.some((r) => k === r || k.startsWith(r.endsWith("/") ? r : r + "/")); });
  };

  // 에이전트 연결 확인: 화면을 열 때 한 번(실패했으면 [다시 확인]으로 다시). 작업 중에는 확인하지 않는다
  let probeCache: Promise<AgentProbe> | null = null;

  // master 자동 갱신: 연속 클릭을 묶어 마지막 쓰기 0.4초 뒤 한 번. 작업 중이면 건너뜀(작업 쪽 명령이 끝날 때 갱신)
  const MASTER_WRITES = new Set(["/api/decide", "/api/answer", "/api/edit", "/api/accept-edit"]);
  let masterTimer: NodeJS.Timeout | null = null;
  const scheduleMaster = () => {
    if (masterTimer) clearTimeout(masterTimer);
    masterTimer = setTimeout(() => {
      masterTimer = null;
      const dir = out;
      if (dir === null || job?.running) return;
      void serial(() => (sd.refreshMaster ?? refreshMaster)(dir));
    }, o.masterDelayMs ?? 400);
  };

  const SETUP_OPEN = new Set(["/api/setup", "/api/setup/suggest", "/api/pick-folder", "/api/check", "/api/shutdown", "/api/claude-status", "/api/claude-login", "/api/claude-login/code", "/api/gemini-key", "/api/web-preview", "/api/heartbeat"]);
  const busyErr = () => new HttpError(409, "작업 실행 중에는 수정할 수 없습니다. 끝난 뒤 다시 시도하세요.");

  async function settingsPost(b: Record<string, unknown>, dir: string) {
    if (job?.running) throw busyErr();
    const c = await loadConfig(dir);
    if (b.scanUrls !== undefined) {
      if (!Array.isArray(b.scanUrls) || !b.scanUrls.every((x) => typeof x === "string")) throw new HttpError(400, "scanUrls는 문자열 목록이어야 합니다.");
      const urls: string[] = [];
      const seenUrl = new Set<string>();
      for (const raw of b.scanUrls as string[]) {
        if (!raw.trim()) continue;
        const norm = normalizeWebUrl(raw);
        if (!norm) throw new HttpError(400, `올바른 웹 주소(https://...)를 입력하세요: ${raw}`);
        if (!seenUrl.has(norm)) { seenUrl.add(norm); urls.push(norm); }
      }
      c.scanUrls = urls;
    }
    if (b.scanFolders !== undefined) {
      if (!Array.isArray(b.scanFolders) || !b.scanFolders.every((x) => typeof x === "string")) throw new HttpError(400, "scanFolders는 문자열 목록이어야 합니다.");
      // 이미 설정에 있던 폴더는 다시 검사하지 않는다(예: WSL이 꺼져 있으면 \\wsl.localhost 폴더가 일시적으로 안 보임). 새로 추가한 폴더만 엄격히 검사
      const known = new Set(c.scanFolders.map((f) => pathKey(f)));
      const list = b.scanFolders as string[];
      const added = list.filter((f) => { const n = normalizeFolderInput(f); return !!n && !known.has(pathKey(n)); });
      const kept = c.scanFolders.filter((f) => list.some((x) => { const n = normalizeFolderInput(x); return !!n && pathKey(n) === pathKey(f); }));
      if (!kept.length && !added.length && !c.scanUrls.length) throw new HttpError(400, "스캔할 폴더를 하나 이상 고르세요");
      let addedOk: string[] = [];
      if (added.length) {
        const v = await validateSetup({ university: c.university.input, keywords: c.university.keywords, folders: added, urls: c.scanUrls, planScale: 1, output: dir });
        if (!v.ok) throw new HttpError(400, v.errors[0], { errors: v.errors });
        addedOk = v.folders;
      }
      c.scanFolders = [...kept, ...addedOk.filter((f) => !kept.some((k) => pathKey(k) === pathKey(f)))];
    }
    if (b.planScale !== undefined) {
      if (![1, 5, 20].includes(b.planScale as number)) throw new HttpError(400, "요금제 배수는 1, 5, 20 중 하나여야 합니다");
      c.budget.planScale = b.planScale as number;
    }
    if (b.fiveHourShare !== undefined) {
      const f = b.fiveHourShare;
      if (typeof f !== "number" || !Number.isFinite(f) || f < 0.05 || f > 1) throw new HttpError(400, "5시간 사용 비율은 0.05~1 사이여야 합니다.");
      c.budget.fiveHourShare = f;
    }
    if (b.keywords !== undefined) {
      if (!Array.isArray(b.keywords) || !b.keywords.every((x) => typeof x === "string")) throw new HttpError(400, "keywords는 문자열 목록이어야 합니다.");
      c.university.keywords = [...new Set((b.keywords as string[]).map((x) => x.trim()).filter(Boolean))];
    }
    if (b.agent !== undefined) {
      if (typeof b.agent !== "string" || !(UI_AGENTS as readonly string[]).includes(b.agent)) throw new HttpError(400, "agent는 claude, codex, gemini 중 하나여야 합니다.");
      c.agent = b.agent;
      if (!c.agents[c.agent] && DEFAULT_AGENTS[c.agent]) c.agents[c.agent] = structuredClone(DEFAULT_AGENTS[c.agent]);
      if (c.agents[c.agent]) c.agents[c.agent] = await withLocalExecutable(c.agent, c.agents[c.agent]);
      probeCache = null;
    }
    if (b.codexModel !== undefined) {
      if (typeof b.codexModel !== "string") throw new HttpError(400, "codexModel은 문자열이어야 합니다.");
      const m = b.codexModel.trim();
      if (m) c.models.codex = m; else delete c.models.codex;
      probeCache = null;
    }
    await saveConfig(dir, c);
  }

  async function api(req: IncomingMessage, res: ServerResponse, path: string, method: string) {
    // 열린 화면이 주기적으로 보내는 신호(자동 종료 판단용). 모든 인증된 요청이 lastSeen을 갱신한다
    if (path === "/api/heartbeat") return send(res, 200, { ok: true });
    if (out === null && !SETUP_OPEN.has(path)) {
      if (path === "/api/state" && method === "GET") return send(res, 200, { ok: true, setup: true });
      throw needSetup();
    }
    if (path === "/api/state" && method === "GET") {
      const dir = cur();
      const { state, exps } = await fresh();
      const [scopeQuestions, activeAgent] = await loadConfig(dir).then(
        (c) => [Object.keys(c.scope.questions).length, c.agent] as const,
        () => [0, "claude"] as const,
      );
      return send(res, 200, { ok: true, experiences: buildUiState(exps, await loadFileTitles(dir, exps)), job: jobState(), output: dir, lastScan: state.last_scan, scopeQuestions, agent: activeAgent });
    }
    if (path === "/api/job" && method === "GET") return send(res, 200, { ok: true, job: jobState() });
    if (path === "/api/setup/suggest" && method === "GET") {
      const university = new URL(req.url ?? "/", "http://localhost").searchParams.get("university") ?? "";
      const keywords = expandUniversity(university);
      const [folders, defaultOutput] = await Promise.all([(sd.suggest ?? suggestFolders)(keywords), (sd.defaultOutput ?? defaultOutputDir)()]);
      return send(res, 200, { ok: true, keywords, folders, defaultOutput });
    }
    if (path === "/api/folder-hints" && method === "GET") {
      const c = await loadConfig(cur());
      return send(res, 200, { ok: true, folders: newHints(await hints(c.university.keywords), c) });
    }
    // 처음 화면의 AI 에이전트 준비 단계: 설치(버전)와 연결·로그인을 함께 본다. probe=1이면 내장 어댑터로도 연결을 확인한다.
    if (path === "/api/claude-status" && method === "GET") {
      const sp = new URL(req.url ?? "/", "http://localhost").searchParams;
      const reqAgent = sp.get("agent");
      const forceProbe = sp.get("probe") === "1";
      const curCfg = out ? await loadConfig(out).catch(() => null) : null;
      const agentName: SupportedAgent = (reqAgent === "codex" || reqAgent === "gemini" || reqAgent === "claude")
        ? reqAgent
        : (curCfg?.agent === "codex" || curCfg?.agent === "gemini") ? curCfg.agent : "claude";
      const version = agentName === "claude" && sd.claudeVersion ? await sd.claudeVersion() : await agentVersion(agentName);
      if (!version && !forceProbe) {
        const missingLabel = agentName === "codex"
          ? "Codex CLI가 설치돼 있지 않습니다"
          : agentName === "gemini"
            ? "Gemini API 키가 설정돼 있지 않습니다"
            : "Claude Code가 설치돼 있지 않습니다";
        return send(res, 200, { ok: true, agentName, installed: null, agent: { ok: false, kind: agentName === "gemini" ? "auth" : "missing", label: missingLabel, fix: "" } });
      }
      const c = curCfg && curCfg.agent === agentName
        ? curCfg
        : defaultConfig({ university: { input: "", keywords: [] }, scanFolders: [], agent: agentName });
      const agent = await (sd.probe ?? probeAgent)(c).catch((e) => ({ ok: false as const, kind: "crash", label: e instanceof Error ? e.message : String(e), fix: "" }));
      if (agent.ok) probeCache = Promise.resolve(agent);
      return send(res, 200, { ok: true, agentName, installed: version, agent });
    }
    if (path === "/api/claude-login" && method === "GET") {
      return send(res, 200, { ok: true, ...(sd.claudeLoginStatus ? sd.claudeLoginStatus() : agentLogin.status()) });
    }
    if (path === "/api/agent-status" && method === "GET") {
      const dir = cur();
      const refresh = new URL(req.url ?? "/", "http://localhost").searchParams.get("refresh") === "1";
      if (job?.running && !probeCache) return send(res, 200, { ok: true, agent: null });
      if (!probeCache || refresh) {
        const c = await loadConfig(dir);
        probeCache = (sd.probe ?? probeAgent)(c).catch((e) => ({ ok: false as const, kind: "crash", label: e instanceof Error ? e.message : String(e), fix: "" }));
      }
      return send(res, 200, { ok: true, agent: await probeCache });
    }
    if (path === "/api/addon/cloud" && method === "GET") {
      return send(res, 200, { ok: true, ...publicCloudAddonState(loadCloudAddon(sd.addonFile)) });
    }
    if (path === "/api/settings" && method === "GET") {
      const dir = cur();
      const c = await loadConfig(dir);
      return send(res, 200, { ok: true, output: dir, university: c.university.input, keywords: c.university.keywords, scanFolders: c.scanFolders, scanUrls: c.scanUrls,
        agent: c.agent, codexModel: c.models.codex ?? "", hasGeminiKey: Boolean(loadGeminiApiKey()),
        planScale: c.budget.planScale, fiveHourShare: c.budget.fiveHourShare,
        scope: Object.entries(c.scope.decisions).map(([p, d]) => ({ path: p, decision: d.decision, by: d.by, at: d.at })),
        questions: Object.entries(c.scope.questions).map(([p, q]) => ({ path: p, ...q })) });
    }
    if (method !== "POST") throw new HttpError(404, "없는 경로입니다.");
    const b = obj(await readBody(req));
    if (path === "/api/claude-login") {
      const curAgent = out ? await loadConfig(out).then((c) => c.agent, () => "claude") : "claude";
      const target: SupportedAgent = (b.agent === "codex" || b.agent === "gemini" || b.agent === "claude")
        ? b.agent
        : (curAgent === "codex" || curAgent === "gemini") ? curAgent : "claude";
      const r = await (sd.claudeLogin ? sd.claudeLogin(target) : agentLogin.start(target));
      return send(res, 200, { ok: true, ...r });
    }
    if (path === "/api/claude-login/code") {
      const code = typeof b.code === "string" ? b.code.trim() : "";
      if (!code) throw new HttpError(400, "인증 코드를 입력하세요.");
      if (!agentLogin.submitCode(code)) throw new HttpError(409, "진행 중인 로그인이 없습니다. [브라우저로 로그인]을 먼저 누르세요.");
      return send(res, 200, { ok: true });
    }
    if (path === "/api/web-preview") {
      const raw = typeof b.url === "string" ? b.url : "";
      const norm = normalizeWebUrl(raw);
      if (!norm) throw new HttpError(400, "올바른 웹 주소(https://...)를 입력하세요.");
      const list = await (sd.webPreview ?? ((u: string) => discoverWebEntries(u, { maxArticles: 100 })))(norm);
      return send(res, 200, { ok: true, url: norm, count: list.length, samples: list.slice(0, 3).map((e) => e.title || e.url) });
    }
    if (path === "/api/gemini-key") {
      if (typeof b.apiKey !== "string") throw new HttpError(400, "apiKey 문자열이 필요합니다.");
      const hasKey = saveGeminiApiKey(b.apiKey);
      probeCache = null;
      return send(res, 200, { ok: true, hasKey });
    }
    if (path === "/api/check") {
      const skipAgent = b.skipAgent === true;
      return send(res, 200, { ok: true, items: await (sd.check ?? checkEnvironment)(out, { skipAgent }) });
    }
    if (path === "/api/pick-folder") {
      if (picking) throw new HttpError(409, "폴더 선택 창이 이미 열려 있습니다.");
      picking = true;
      try {
        const initial = typeof b.initial === "string" && b.initial ? b.initial : undefined;
        const title = typeof b.title === "string" && b.title ? b.title : undefined;
        let p: string | null;
        try { p = await (sd.pick ?? pickFolder)({ initial, title }); }
        catch (e) { if (e instanceof PickUnavailable) throw new HttpError(400, e.message); throw e; }
        if (p !== null && !(await stat(p).then((x) => x.isDirectory(), () => false))) throw new HttpError(400, `폴더가 아닙니다: ${p}`);
        return send(res, 200, { ok: true, path: p });
      } finally { picking = false; }
    }
    if (path === "/api/setup") return serial(async () => {
      if (out !== null) throw new HttpError(409, "이미 설정되어 있습니다.");
      const input = {
        university: typeof b.university === "string" ? b.university : "",
        keywords: Array.isArray(b.keywords) ? b.keywords.filter((x): x is string => typeof x === "string") : [],
        folders: Array.isArray(b.folders) ? b.folders.filter((x): x is string => typeof x === "string") : [],
        urls: Array.isArray(b.urls) ? b.urls.filter((x): x is string => typeof x === "string") : undefined,
        planScale: typeof b.planScale === "number" ? b.planScale : 1,
        output: typeof b.output === "string" ? b.output : "",
        agent: (b.agent === "codex" || b.agent === "gemini" || b.agent === "claude") ? b.agent : "claude",
      };
      try {
        const r = await (sd.create ?? createSetupConfig)(input, { adoptExisting: b.adopt === true });
        const dismissed = Array.isArray(b.dismissed) ? b.dismissed.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
        if (dismissed.length) {
          const c = await loadConfig(r.output);
          const have = new Set(c.dismissedFolders.map(hintKey));
          c.dismissedFolders.push(...dismissed.filter((p) => !have.has(hintKey(p))));
          await saveConfig(r.output, c);
        }
        out = r.output;
        return send(res, 200, { ok: true, output: r.output });
      } catch (e) {
        if (e instanceof SetupError && e.existing) throw new HttpError(409, e.errors[0], { errors: e.errors, existing: e.existing });
        if (e instanceof SetupError) throw new HttpError(400, e.errors[0] ?? "설정 값이 올바르지 않습니다.", { errors: e.errors });
        throw e;
      }
    });
    // 작업 시작도 쓰기와 같은 직렬 큐에서: 앞선 UI 쓰기가 끝난 뒤에 자식이 state.json을 읽게 한다
    if (path === "/api/shutdown") {
      if (job?.running) throw new HttpError(409, "작업 실행 중에는 종료할 수 없습니다. 끝난 뒤 다시 시도하세요.");
      send(res, 200, { ok: true });
      setTimeout(() => o.onShutdown?.(), 50);
      return;
    }
    if (path === "/api/settings") return serial(async () => { await settingsPost(b, cur()); send(res, 200, { ok: true }); });
    // 저장된 범위 질문에 답하기: include/exclude는 사용자 판단으로 저장하고 질문을 지운다
    if (path === "/api/scope-answer") return serial(async () => {
      const dir = cur();
      if (job?.running) throw busyErr();
      if (b.decision !== "include" && b.decision !== "exclude") throw new HttpError(400, "decision은 include 또는 exclude여야 합니다.");
      const c = await loadConfig(dir);
      const key = typeof b.path === "string" ? findDecisionKey(c.scope.questions, b.path) : null;
      if (!key) throw new HttpError(404, "그 폴더에 대한 질문이 없습니다.");
      setScopeDecision(c.scope.decisions, key, b.decision, "user", isoNow());
      delete c.scope.questions[key];
      await saveConfig(dir, c);
      send(res, 200, { ok: true, left: Object.keys(c.scope.questions).length });
    });
    if (path === "/api/settings/scope-reset") return serial(async () => {
      const dir = cur();
      if (job?.running) throw busyErr();
      const raw = typeof b.path === "string" ? normalizeFolderInput(b.path) : null;
      if (!raw) throw new HttpError(400, "path가 필요합니다.");
      const c = await loadConfig(dir);
      const removed = resetScopeDecisions(c.scope.decisions, raw);
      const removedQ = resetScopeDecisions(c.scope.questions, raw);
      if (removed.length || removedQ.length) await saveConfig(dir, c);
      send(res, 200, { ok: true, removed: removed.length });
    });
    // 새 폴더 제안에 답하기: add는 스캔 폴더에 넣고, dismiss는 다시 묻지 않는다. 이번에 제안한 폴더만 받는다
    if (path === "/api/folder-hints") return serial(async () => {
      const dir = cur();
      if (job?.running) throw busyErr();
      const pick = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      const c = await loadConfig(dir);
      const offered = new Map(newHints(await hints(c.university.keywords), c).map((h) => [hintKey(h.path), h.path]));
      const add = pick(b.add).map((p) => offered.get(hintKey(p))).filter((p): p is string => !!p);
      const dismiss = pick(b.dismiss).map((p) => offered.get(hintKey(p))).filter((p): p is string => !!p);
      if (!add.length && !dismiss.length) throw new HttpError(400, "처리할 제안 폴더가 없습니다.");
      c.scanFolders.push(...add);
      c.dismissedFolders.push(...dismiss.filter((p) => !add.includes(p)));
      await saveConfig(dir, c);
      send(res, 200, { ok: true, added: add.length, dismissed: dismiss.length });
    });
    if (path === "/api/job") return serial(async () => { startJob(String(b.kind)); send(res, 200, { ok: true, job: jobState() }); });
    // 중지: 작업과 에이전트 프로세스 트리를 끝낸다. 끝날 때(close)까지는 계속 실행 중으로 보고 쓰기는 409
    if (path === "/api/job/stop") {
      if (!job?.running || !job.child) throw new HttpError(409, "실행 중인 작업이 없습니다.");
      job.stopped = true; killTree(job.child);
      return send(res, 200, { ok: true, job: jobState() });
    }
    if (path === "/api/addon/cloud") return serial(async () => {
      if (job?.running) throw busyErr();
      const parsed = AddonCloudPatch.safeParse(b);
      if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "클라우드 설정 값이 올바르지 않습니다.");
      try {
        const next = saveCloudAddon(parsed.data, sd.addonFile);
        return send(res, 200, { ok: true, ...publicCloudAddonState(next) });
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : String(e));
      }
    });
    if (path === "/api/addon/s3-sync") return serial(async () => {
      const dir = cur();
      if (job?.running) throw busyErr();
      const cfg = loadCloudAddon(sd.addonFile);
      if (!cfg.enabled) throw new HttpError(409, "클라우드 · JD 챗봇 기능이 꺼져 있습니다. 설정에서 먼저 켜세요.");
      const parsed = AddonSyncBody.safeParse(b);
      if (!parsed.success) throw new HttpError(400, "action은 upload 또는 download여야 합니다.");
      if (parsed.data.action === "upload") {
        const { count, jsonPath } = await writeMasterFiles(dir);
        const raw = await readFile(jsonPath, "utf8");
        const up = await uploadMasterToS3(cfg, raw, sd.addonFetch);
        return send(res, 200, { ok: true, action: "upload", count, ...up });
      }
      const dl = await downloadMasterFromS3(cfg, sd.addonFetch);
      await writeFileAtomic(join(dir, "master-record.json"), dl.raw.endsWith("\n") ? dl.raw : `${dl.raw}\n`);
      return send(res, 200, { ok: true, action: "download", bucket: dl.bucket, key: dl.key, bytes: Buffer.byteLength(dl.raw, "utf8"), data: dl.data });
    });
    if (path === "/api/addon/jd-chat") return serial(async () => {
      const dir = cur();
      if (job?.running) throw busyErr();
      const cfg = loadCloudAddon(sd.addonFile);
      if (!cfg.enabled) throw new HttpError(409, "클라우드 · JD 챗봇 기능이 꺼져 있습니다. 설정에서 먼저 켜세요.");
      const parsed = AddonChatBody.safeParse(b);
      if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "요청 형식이 올바르지 않습니다.");
      const d = parsed.data;
      if (!d.jdText?.trim() && !d.question?.trim() && (!d.messages || !d.messages.length)) {
        throw new HttpError(400, "채용 공고(JD) 또는 질문을 입력하세요.");
      }
      try {
        let syncedKey: string | null = null;
        if (d.syncFirst) {
          const { jsonPath } = await writeMasterFiles(dir);
          const raw = await readFile(jsonPath, "utf8");
          const up = await uploadMasterToS3(cfg, raw, sd.addonFetch);
          syncedKey = up.key;
        }
        const reply = await chatJdWithBedrock(cfg, {
          jdText: d.jdText,
          question: d.question,
          messages: d.messages as ChatMessage[] | undefined,
          mode: d.mode as ChatMode | undefined,
        }, sd.addonFetch);
        return send(res, 200, { ok: true, syncedKey, userId: cfg.userId, ...reply });
      } catch (e) {
        throw new HttpError(502, e instanceof Error ? e.message : String(e));
      }
    });
    // 작업(자식 프로세스)이 카드를 쓰는 동안에는 UI 쓰기를 막는다(서로의 저장이 편집으로 오인되지 않게)
    // 카드를 바꾸는 쓰기 뒤에는 master.md·master.html을 곧 다시 만든다(화면에서 채택해도 master가 늘 최신)
    if (MASTER_WRITES.has(path)) scheduleMaster();
    return serial(async () => {
      // 큐에서 기다리는 동안 작업이 시작됐을 수 있으므로 실행 직전에 검사한다
      if (job?.running) throw busyErr();
      const { state, exps } = await fresh();
      if (path === "/api/decide") {
        const d = z.enum(REVIEW_STATES).safeParse(b.decision);
        if (!d.success || d.data === "pending" || !Array.isArray(b.rels) || !b.rels.every((r) => typeof r === "string")) throw new HttpError(400, "rels와 decision(adopted|held|excluded)이 필요합니다.");
        const targets = (b.rels as string[]).map((r) => find(exps, r));
        const edited: string[] = [], saved: string[] = [];
        for (const e of targets) {
          if (e.edited) { edited.push(e.rel); continue; }
          if ("skipped" in (await saveExperience(cur(), state, e, decideReview(e.fm, d.data)))) edited.push(e.rel); else saved.push(e.rel);
        }
        if (edited.length) return send(res, 409, { error: "바깥에서 편집된 카드가 있어 건너뛰었습니다.", edited, saved });
        return send(res, 200, { ok: true, saved });
      }
      if (path === "/api/answer") {
        const e = find(exps, b.rel);
        if (e.edited) throw editedErr();
        if (typeof b.a !== "string") throw new HttpError(400, "답변(a)이 필요합니다.");
        if (!e.fm.questions.some((q) => q.id === b.qid)) throw new HttpError(404, "질문을 찾을 수 없습니다.");
        const next = recordAnswer(e.fm, b.qid as string, b.a);
        if (next !== e.fm) await write(state, e, next);
        return send(res, 200, { ok: true });
      }
      if (path === "/api/edit") {
        const e = find(exps, b.rel);
        if (e.edited) throw editedErr();
        const p = UiEdit.safeParse(b.fields);
        if (!p.success) throw new HttpError(400, "허용되지 않는 필드이거나 값이 올바르지 않습니다.");
        const f = p.data;
        const list = (a: string[]) => a.map((s) => s.trim()).filter(Boolean);
        const nul = (s: string | null) => (s === null ? null : s.trim() || null);
        const fm: ExperienceFrontmatter = { ...e.fm };
        if (f.title !== undefined) { const t = f.title.trim(); if (!t) throw new HttpError(400, "제목이 비어 있습니다."); fm.title = t; }
        if (f.period !== undefined) fm.period = nul(f.period);
        if (f.org !== undefined) fm.org = nul(f.org);
        if (f.role !== undefined) fm.role = nul(f.role);
        if (f.team_size !== undefined) fm.team_size = f.team_size;
        if (f.contribution !== undefined) fm.contribution = f.contribution;
        if (f.category !== undefined) fm.category = f.category;
        if (f.keywords) fm.keywords = clampKeywords(f.keywords, KEYWORD_LIMITS.keywords);
        if (f.outcome_keywords) fm.outcome_keywords = clampKeywords(f.outcome_keywords, KEYWORD_LIMITS.outcome);
        if (f.skills) fm.skills = list(f.skills);
        if (f.metrics) fm.metrics = list(f.metrics);
        await write(state, e, fm);
        return send(res, 200, { ok: true });
      }
      if (path === "/api/accept-edit") {
        const e = find(exps, b.rel);
        if (e.edited) await acceptExperienceEdit(cur(), state, e);
        return send(res, 200, { ok: true });
      }
      throw new HttpError(404, "없는 경로입니다.");
    });
  }

  async function serveFile(res: ServerResponse, rawPath: string) {
    let rel: string;
    try { rel = decodeURIComponent(rawPath.slice("/files/".length)); } catch { throw new HttpError(404, "파일을 찾을 수 없습니다."); }
    const root = resolve(cur());
    const target = resolve(root, rel);
    const within = (t: string, r: string) => [resolve(r, "files") + sep, resolve(r, "experiences") + sep].some((d) => t.startsWith(d));
    if (rel.includes("\0") || !target.endsWith(".md") || !within(target, root)) throw new HttpError(404, "파일을 찾을 수 없습니다.");
    try {
      const real = await realpath(target);
      if (!within(real, await realpath(root)) || !(await stat(real)).isFile()) throw new Error("x");
      return send(res, 200, await readFile(real, "utf8"), "text/plain; charset=utf-8");
    } catch { throw new HttpError(404, "파일을 찾을 수 없습니다."); }
  }

  const server = createServer((req, res) => {
    (async () => {
      const host = req.headers.host;
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new HttpError(403, "허용되지 않는 Host입니다.");
      const method = req.method ?? "GET";
      const rawPath = (req.url ?? "/").split("?")[0];
      // 인증 없이 답하는 유일한 경로: 실행기가 "이미 도는 같은 설치·버전인가"를 확인한다(11.7)
      if (rawPath === "/api/ping" && method === "GET") return send(res, 200, { app: APP_ID, version: o.version ?? "dev", id: tokenId(token), busy: !!job?.running });
      if (rawPath === "/" || rawPath === "/index.html") {
        if (method !== "GET") throw new HttpError(405, "허용되지 않는 메서드입니다.");
        const code = new URL(req.url ?? "/", "http://localhost").searchParams.get("c");
        const hasCookie = sameToken(cookieOf(req), cookie);
        // 주소의 일회용 코드 → 쿠키로 바꾸고 깨끗한 주소로 이동(즐겨찾기 가능). 이미 쓴 코드라도 쿠키가 있으면 그냥 연다(기록에서 다시 연 경우)
        if (code !== null) {
          if (!useCode(code) && !hasCookie) return sendLocked(res);
          res.writeHead(302, { "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'", location: "/", "set-cookie": `${COOKIE}=${cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`, "cache-control": "no-store" });
          return res.end();
        }
        if (!hasCookie) return sendLocked(res);
        lastSeen = Date.now();
        return send(res, 200, o.html(sessionKey), "text/html; charset=utf-8");
      }
      if (rawPath.startsWith("/api/") || rawPath.startsWith("/files/")) {
        const h = req.headers["x-mp-token"];
        // 실행기가 브라우저 주소용 일회용 코드를 받는다(토큰 원본만, 화면 키로는 안 됨)
        if (rawPath === "/api/login-code" && method === "POST") {
          if (!sameToken(h, token)) throw new HttpError(401, "토큰이 올바르지 않습니다.");
          return send(res, 200, { code: mintCode() });
        }
        if (!sameToken(h, token) && !sameToken(h, sessionKey)) throw new HttpError(401, "토큰이 올바르지 않습니다.");
        lastSeen = Date.now();
        if (rawPath.startsWith("/api/")) return api(req, res, rawPath, method);
        if (method !== "GET") throw new HttpError(405, "허용되지 않는 메서드입니다.");
        return serveFile(res, rawPath);
      }
      throw new HttpError(404, "없는 경로입니다.");
    })().catch((e) => {
      if (res.headersSent) { res.end(); return; }
      if (e instanceof HttpError) send(res, e.status, { error: e.message, ...e.extra });
      else send(res, 500, { error: `서버 오류: ${e instanceof Error ? e.message : String(e)}` });
    });
  });

  const tryPorts = o.ports?.length ? o.ports : [o.port ?? 0];
  for (let i = 0; ; i++) {
    try {
      await new Promise<void>((ok, fail) => { server.once("error", fail); server.listen(tryPorts[i], "127.0.0.1", () => { server.off("error", fail); ok(); }); });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE" || i + 1 >= tryPorts.length) throw e;
    }
  }
  port = (server.address() as AddressInfo).port;
  // 자동 종료: 화면이 오래 열려 있지 않고(요청 없음) 작업·폴더 선택도 없으면 스스로 끈다
  let idleTimer: NodeJS.Timeout | null = null;
  if (o.idleMs && o.idleMs > 0) {
    idleTimer = setInterval(() => {
      if (job?.running || picking || Date.now() - lastSeen < o.idleMs!) return;
      if (idleTimer) clearInterval(idleTimer);
      idleTimer = null;
      console.log(`[${new Date().toISOString()}] ${Math.round(o.idleMs! / 60000)}분 동안 화면이 열려 있지 않아 자동으로 종료합니다.`);
      o.onShutdown?.();
    }, o.idleCheckMs ?? 60_000);
    idleTimer.unref();
  }
  return {
    loginUrl: () => `http://127.0.0.1:${port}/?c=${mintCode()}`, port,
    close: () => new Promise<void>((ok) => {
      if (idleTimer) clearInterval(idleTimer);
      agentLogin.stop();
      if (job?.child) killTree(job.child);
      if (masterTimer) clearTimeout(masterTimer);
      server.close(() => ok());
      server.closeAllConnections();
    }),
  };
}
