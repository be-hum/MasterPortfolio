import type { LoadedExperience } from "../store/experiences.js";
import { buildMasterView, type MasterView } from "../store/masterMd.js";
import { isoNow } from "../store/cards.js";
import { maskText } from "../privacy/mask.js";

export type MasterRecordJson = {
  schema_version: 1;
  generated_at: string;
  user_id: string | null;
  total_experiences: number;
  groups: MasterView["groups"];
};

const maskOpt = (s: string | null): string | null => (s === null ? null : maskText(s).text);

/** Build structured, PII-masked JSON representation of adopted experiences for master-record.json & S3 sync. */
export function buildMasterRecordJson(
  exps: LoadedExperience[],
  fileTitles: Map<string, string | null>,
  userId: string | null = null,
  generatedAt: string = isoNow(),
): MasterRecordJson {
  const view = buildMasterView(exps, fileTitles);
  const groups = view.groups.map((g) => ({
    category: g.category,
    items: g.items.map((item) => ({
      ...item,
      title: maskText(item.title).text,
      period: maskOpt(item.period),
      org: maskOpt(item.org),
      role: maskOpt(item.role),
      team: maskOpt(item.team),
      skills: item.skills.map((s) => maskText(s).text),
      metrics: item.metrics.map((m) => maskText(m).text),
      star: item.star
        ? {
            s: maskText(item.star.s).text,
            t: maskText(item.star.t).text,
            a: maskText(item.star.a).text,
            r: maskText(item.star.r).text,
          }
        : null,
      evidence: item.evidence.map((ev) => ({ path: ev.path, title: maskOpt(ev.title) })),
    })),
  }));
  return {
    schema_version: 1,
    generated_at: generatedAt,
    user_id: userId,
    total_experiences: view.total,
    groups,
  };
}
