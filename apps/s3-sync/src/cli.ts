#!/usr/bin/env node
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  downloadMasterRecord,
  resolveCloudConfig,
  uploadMasterRecord,
  type FetchLike,
} from "./client.js";

export type SyncCliOptions = {
  pull?: boolean;
  user?: string;
  file?: string;
  output?: string;
  env?: Record<string, string | undefined>;
  fetchFn?: FetchLike;
};

const HELP = `mp-sync: MasterPortfolio master-record.json AWS S3 동기화 CLI

사용법:
  mp-sync [옵션]

옵션:
  --pull             S3에서 최신 master-record.json 내려받기
  --user <id>        대상 user_id 재정의
  --file <path>      업로드할 master-record.json 파일 경로
  --output <path>    --pull 시 저장할 파일 경로
  -h, --help         도움말 출력
`;

/** Locate MasterPortfolio's local output directory without importing core modules. */
export async function resolveLocalOutputDir(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  if (env.MP_OUTPUT_DIR?.trim()) return env.MP_OUTPUT_DIR.trim();
  const pointer = env.MP_POINTER_FILE ?? join(homedir(), ".masterportfolio.json");
  try {
    const parsed = JSON.parse(await readFile(pointer, "utf8")) as { outputDir?: unknown };
    if (typeof parsed.outputDir === "string" && parsed.outputDir.trim()) return parsed.outputDir;
  } catch {
    // Pointer file not present
  }
  if (env.MP_POINTER_FILE) return null;
  return [join(homedir(), "Documents", "MasterPortfolio"), join(homedir(), "MasterPortfolio")]
    .find((d) => existsSync(join(d, "master-record.json")) || existsSync(join(d, ".mp", "config.json"))) ?? null;
}

async function writeAtomic(filePath: string, text: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, filePath);
}

/** Upload local master-record.json to S3 or download remote copy via Presigned URL. */
export async function runSyncCli(opts: SyncCliOptions = {}): Promise<number> {
  const env = opts.env ?? process.env;
  const cfg = resolveCloudConfig(env);

  if (opts.pull) {
    const out = opts.output ? null : await resolveLocalOutputDir(env);
    const targetPath = opts.output ?? (out ? join(out, "master-record.json") : "master-record.json");
    const dl = await downloadMasterRecord(cfg, opts.user, opts.fetchFn);
    await writeAtomic(targetPath, dl.raw.endsWith("\n") ? dl.raw : `${dl.raw}\n`);
    const summary = dl.data && typeof dl.data === "object" && "total_experiences" in dl.data
      ? ` (채택 경험 ${(dl.data as { total_experiences: unknown }).total_experiences}개)`
      : "";
    console.log(`S3 다운로드 완료: s3://${dl.bucket}/${dl.key} -> ${targetPath}${summary}${dl.encrypted ? " (복호화됨)" : ""}`);
    return 0;
  }

  let sourcePath = opts.file;
  if (!sourcePath) {
    const out = await resolveLocalOutputDir(env);
    if (!out) {
      console.error("MasterPortfolio 결과 폴더를 찾을 수 없습니다. 먼저 `mp master`를 실행하거나 `--file <master-record.json>`을 지정하세요.");
      return 2;
    }
    sourcePath = join(out, "master-record.json");
  }
  if (!existsSync(sourcePath)) {
    console.error(`파일을 찾을 수 없습니다: ${sourcePath} (먼저 \`mp master\`로 master-record.json을 생성하세요.)`);
    return 2;
  }

  const jsonText = await readFile(sourcePath, "utf8");
  JSON.parse(jsonText);
  const up = await uploadMasterRecord(cfg, jsonText, opts.user, opts.fetchFn);
  console.log(`S3 업로드 완료: ${sourcePath} -> s3://${up.bucket}/${up.key} (${up.bytes} bytes${up.encrypted ? ", AES-256-GCM 암호화" : ""})`);
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv.slice(2),
    options: {
      pull: { type: "boolean", default: false },
      user: { type: "string" },
      file: { type: "string" },
      output: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    strict: true,
  });

  if (values.help) {
    console.log(HELP);
    return 0;
  }

  return runSyncCli({
    pull: values.pull,
    user: values.user,
    file: values.file,
    output: values.output,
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
