#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { chatWithJdBot, type ChatMessage, type ChatMode, type FetchLike } from "./client.js";
import { resolveChatbotConfig } from "./config.js";
import { startChatServer } from "./server.js";

export type CliRunOptions = {
  jd?: string;
  jdText?: string;
  question?: string;
  user?: string;
  mode?: string;
  once?: boolean;
  ui?: boolean;
  port?: number;
  env?: Record<string, string | undefined>;
  fetchFn?: FetchLike;
  askLine?: (prompt: string) => Promise<string | null>;
};

const HELP = `jd-chat: S3 Master Record 기반 Amazon Bedrock JD 챗봇

사용법:
  jd-chat [옵션]

옵션:
  --jd <file>        채용 공고(JD) 텍스트 파일 경로
  --jd-text <text>   채용 공고(JD) 텍스트 직접 입력
  --question <text>  추가 질문
  --user <id>        대상 user_id 재정의
  --mode <mode>      모델 모드: fast | reasoning (기본: fast)
  --once             단일 응답 후 종료
  --ui               독립 로컬 웹 UI 서버 실행
  --port <n>         웹 UI 포트 (기본: 4328)
  -h, --help         도움말 출력
`;

function formatUsage(u: { inputTokens: number; outputTokens: number; cacheWriteInputTokens: number; cacheReadInputTokens: number }): string {
  return `tokens: in=${u.inputTokens}, out=${u.outputTokens}, cache_write=${u.cacheWriteInputTokens}, cache_read=${u.cacheReadInputTokens}`;
}

export async function runChatbotCli(opts: CliRunOptions = {}): Promise<number> {
  if (opts.ui) {
    const srv = await startChatServer({ port: opts.port ?? 4328 });
    console.log(`JD 챗봇 웹 UI가 실행 중입니다: ${srv.url}`);
    const stop = async () => { await srv.close(); process.exit(0); };
    process.once("SIGINT", () => { void stop(); });
    process.once("SIGTERM", () => { void stop(); });
    return 0;
  }

  const cfg = resolveChatbotConfig(opts.env);
  if (!cfg) {
    console.error("설정이 없습니다. `.env`에 MP_API_BASE_URL, MP_API_KEY, MP_USER_ID를 설정하세요 (.env.example 참고).");
    return 2;
  }

  const mode: ChatMode = opts.mode === "reasoning" ? "reasoning" : "fast";
  if (opts.mode && opts.mode !== "fast" && opts.mode !== "reasoning") {
    console.error("`--mode`는 `fast` 또는 `reasoning`이어야 합니다.");
    return 2;
  }

  let jdText = opts.jdText?.trim() ?? "";
  if (opts.jd) jdText = (await readFile(opts.jd, "utf8")).trim();

  const rl = opts.askLine ? null : createInterface({ input: process.stdin, output: process.stdout });
  const ask = opts.askLine ?? (async (prompt: string) => {
    try { return await rl!.question(prompt); } catch { return null; }
  });

  try {
    if (!jdText && !opts.question) {
      console.log("Amazon Bedrock JD 챗봇입니다. 채용 공고(JD) 텍스트를 입력하세요 (종료: /q).");
      const first = await ask("JD > ");
      if (first === null || ["/q", "/exit", "/quit"].includes(first.trim())) return 0;
      jdText = first.trim();
      if (!jdText) {
        console.error("JD 텍스트가 비어 있습니다.");
        return 2;
      }
    }

    const history: ChatMessage[] = [];
    const sendTurn = async (turnJd?: string, turnQ?: string) => {
      const res = await chatWithJdBot(
        cfg,
        { userId: opts.user, jdText: turnJd, question: turnQ, messages: history, mode },
        opts.fetchFn,
      );
      const userParts = [turnJd ? `[채용 공고(JD)]\n${turnJd}` : "", turnQ ?? ""].filter(Boolean);
      if (userParts.length) history.push({ role: "user", text: userParts.join("\n\n") });
      history.push({ role: "assistant", text: res.reply });
      console.log(`\n${res.reply}\n`);
      console.log(`[${res.model_id} | ${formatUsage(res.usage)}]\n`);
    };

    await sendTurn(jdText || undefined, opts.question?.trim() || undefined);
    if (opts.once || (opts.question && !opts.jd && !opts.jdText)) return 0;

    while (true) {
      const next = await ask("질문 (/q 종료) > ");
      if (next === null) break;
      const trimmed = next.trim();
      if (!trimmed) continue;
      if (["/q", "/exit", "/quit"].includes(trimmed)) break;
      await sendTurn(undefined, trimmed);
    }
    return 0;
  } finally {
    rl?.close();
  }
}

export async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv.slice(2),
    options: {
      jd: { type: "string" },
      "jd-text": { type: "string" },
      question: { type: "string" },
      user: { type: "string" },
      mode: { type: "string", default: "fast" },
      once: { type: "boolean", default: false },
      ui: { type: "boolean", default: false },
      port: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });

  if (values.help) {
    console.log(HELP);
    return 0;
  }
  const port = values.port ? Number(values.port) : undefined;
  if (port !== undefined && (!Number.isSafeInteger(port) || port <= 0 || port > 65535)) {
    console.error("유효한 포트 번호(1~65535)를 입력하세요.");
    return 2;
  }

  return runChatbotCli({
    jd: values.jd,
    jdText: values["jd-text"],
    question: values.question,
    user: values.user,
    mode: values.mode,
    once: values.once,
    ui: values.ui,
    port,
  });
}

const invokedPath = (() => { try { return realpathSync(process.argv[1] ?? ""); } catch { return ""; } })();
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main(process.argv).then((code) => {
    process.exitCode = code;
  }).catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  });
}
