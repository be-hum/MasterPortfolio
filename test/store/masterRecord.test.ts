import { describe, it, expect, afterEach, vi } from "vitest";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { mkTmp } from "../helpers/tmp.js";
import { seedCards } from "../helpers/cards.js";
import { runGroup } from "../../src/commands/group.js";
import { runReview } from "../../src/commands/review.js";
import { runMaster } from "../../src/commands/master.js";
import { buildMasterRecordJson } from "../../src/store/masterRecord.js";
import type { LoadedExperience } from "../../src/store/experiences.js";

describe("local master-record.json export", () => {
  afterEach(() => { vi.restoreAllMocks(); delete process.env.MP_OUTPUT_DIR; });

  it("masks PII in buildMasterRecordJson without any cloud config", () => {
    const exp: LoadedExperience = {
      rel: "experiences/a.md",
      path: "/tmp/a.md",
      raw: "",
      body: "",
      hash: "h",
      edited: false,
      star: { s: "연락처 010-1234-5678", t: "t", a: "a", r: "r" },
      fm: {
        schema_version: 1,
        kind: "experience",
        title: "프로젝트 010-9999-8888",
        type: "보고서",
        period: "2026-01",
        org: null,
        role: null,
        team_size: 1,
        contribution: "직접 수행",
        category: "프로젝트",
        keywords: [],
        outcome_keywords: [],
        skills: [],
        metrics: [],
        value: "상",
        value_reason: null,
        evidence: [],
        in_resume: "미반영",
        review: "adopted",
        questions: [],
        pending_apply: false,
        reviewed_at: null,
        agent: "claude",
        generated_at: "2026-12-02T00:00:00Z",
      },
    };
    const json = buildMasterRecordJson([exp], new Map(), "2026-12-02T00:00:00Z");
    expect(json.schema_version).toBe(1);
    expect(json.total_experiences).toBe(1);
    expect(json.groups[0].items[0].title).toBe("프로젝트 [전화번호]");
    expect(json.groups[0].items[0].star?.s).toBe("연락처 [전화번호]");
  });

  it("runMaster generates local master-record.json alongside master.md and master.html", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const out = await mkTmp("mp-master-json-");
    process.env.MP_OUTPUT_DIR = out;
    try {
      await seedCards(out, [{ title: "보고서", period: "2025-03 ~ 2025-06" }], "group-one");
      await runGroup({ yes: true });
      await runReview({
        yes: true,
        io: {
          show: () => {},
          answer: async () => "팀장",
          decideMany: async (items) => ({ adopted: new Set(items.map((i) => i.rel)), excluded: new Set() }),
        },
      });
      const res = await runMaster();
      expect(res.code).toBe(0);
      expect(res.jsonPath).toBe(join(out, "master-record.json"));
      const parsed = JSON.parse(await readFile(res.jsonPath!, "utf8"));
      expect(parsed.total_experiences).toBe(1);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
