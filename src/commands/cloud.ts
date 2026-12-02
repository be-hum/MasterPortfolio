import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveOutputDir } from "../core/paths.js";
import { writeFileAtomic } from "../core/atomicWrite.js";
import { writeMasterFiles } from "./master.js";
import {
  downloadMasterRecord,
  resolveCloudConfig,
  uploadMasterRecord,
  type CloudConfig,
  type FetchLike,
} from "../cloud/client.js";

export type SyncOptions = {
  pull?: boolean;
  user?: string;
  file?: string;
  output?: string;
  env?: Record<string, string | undefined>;
  fetchFn?: FetchLike;
};

function requireCloudConfig(env?: Record<string, string | undefined>): CloudConfig | null {
  const cfg = resolveCloudConfig(env);
  if (!cfg) {
    console.error("클라우드 설정이 없습니다. `.env`에 MP_API_BASE_URL, MP_API_KEY, MP_USER_ID를 설정하세요 (.env.example 참고).");
    return null;
  }
  return cfg;
}

/** Upload local master-record.json to S3 or download remote master-record.json from S3 via Presigned URL. */
export async function runSync(opts: SyncOptions = {}): Promise<number> {
  const cfg = requireCloudConfig(opts.env);
  if (!cfg) return 2;

  if (opts.pull) {
    const out = opts.output ? null : await resolveOutputDir();
    const targetPath = opts.output ?? (out ? join(out, "master-record.json") : "master-record.json");
    const dl = await downloadMasterRecord(cfg, opts.user, opts.fetchFn);
    await writeFileAtomic(targetPath, dl.raw.endsWith("\n") ? dl.raw : `${dl.raw}\n`);
    const summary = dl.data && typeof dl.data === "object" && "total_experiences" in dl.data
      ? ` (채택 경험 ${(dl.data as { total_experiences: unknown }).total_experiences}개)`
      : "";
    console.log(`S3 다운로드 완료: s3://${dl.bucket}/${dl.key} -> ${targetPath}${summary}${dl.encrypted ? " (복호화됨)" : ""}`);
    return 0;
  }

  let jsonText: string;
  let sourcePath: string;
  if (opts.file) {
    sourcePath = opts.file;
    jsonText = await readFile(opts.file, "utf8");
  } else {
    const out = await resolveOutputDir();
    if (!out) {
      console.error("먼저 `mp init`을 실행하거나 `--file <master-record.json>`을 지정하세요.");
      return 2;
    }
    const { jsonPath } = await writeMasterFiles(out);
    sourcePath = jsonPath;
    jsonText = await readFile(jsonPath, "utf8");
  }

  // Validate JSON before requesting a Presigned PUT URL
  JSON.parse(jsonText);
  const up = await uploadMasterRecord(cfg, jsonText, opts.user, opts.fetchFn);
  console.log(`S3 업로드 완료: ${sourcePath} -> s3://${up.bucket}/${up.key} (${up.bytes} bytes${up.encrypted ? ", AES-256-GCM 암호화" : ""})`);
  return 0;
}
