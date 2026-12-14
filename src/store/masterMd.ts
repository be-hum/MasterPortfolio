import { CATEGORIES, type Category, type ExperienceFrontmatter } from "../core/schema.js";
import type { LoadedExperience, Star } from "./experiences.js";

const esc = (s: string) => s.replace(/\r?\n|\r/g, " ").replace(/[\\[\]<>]/g, (c) => `\\${c}`);
const endOf = (p: string | null) => (p?.match(/\d{4}-\d{2}/g) ?? []).at(-1) ?? "";

/** 문서 통계만으로 된 성과(쉼표로 나눈 조각이 모두 통계일 때만). "파일 1,000개 일괄 변환" 같은 성과는 남긴다 */
const DOC_STAT_PART = /^((슬라이드|페이지|쪽|파일|header ?file|source ?file|참고 ?자료)\s*[\d,]+\s*(장|쪽|페이지|개|건)?(\s*구성)?|[\d,]+\s*(쪽|페이지))$/i;
const isDocStat = (m: string) => m.split(/,\s*/).every((p) => DOC_STAT_PART.test(p.trim()));

/** extra: 근거 파일 카드 제목 등 추가 단서(대회·CTF 판정에만 쓴다) */
export function inferCategory(fm: ExperienceFrontmatter, extra = ""): Category {
  if (fm.category) return fm.category;
  const t = `${fm.title} ${fm.org ?? ""}`;
  if (/CTF|워게임|wargame|dreamhack|pwnable|대회|예선|본선|해커톤|공모전|write-?up/i.test(`${t} ${extra}`)) return "대회·CTF";
  if (/동아리|스터디|학회/.test(t)) return "동아리·스터디";
  if (/\bLab\b|연구실|연구/i.test(t)) return "연구";
  if (/수업|과제|강의|교육과정|학기/.test(t) || fm.type === "과제") return "교육·수업";
  return "프로젝트";
}

/** master.md·master.html이 함께 쓰는 표시용 모델(11.3, 11.4 표시 보정 적용) */
export type MasterItem = {
  rel: string; title: string; category: Category; period: string | null; org: string | null;
  /** 팀 규모 표시까지 붙인 역할 줄. 역할이 없으면 "팀 규모: …" 형태로 team에만 담는다 */
  role: string | null; team: string | null;
  contribution: string | null; skills: string[]; metrics: string[]; star: Star | null;
  evidence: { path: string; title: string | null }[];
};
export type MasterView = { groups: { category: Category; items: MasterItem[] }[]; total: number };

export function buildMasterView(exps: LoadedExperience[], fileTitles: Map<string, string | null>): MasterView {
  const adopted = exps.filter((e) => e.fm.review === "adopted");
  const cats = adopted.map((e) => ({ e, c: inferCategory(e.fm, e.fm.evidence.map((p) => fileTitles.get(p) ?? "").join(" ")) }));
  const groups: MasterView["groups"] = [];
  for (const c of CATEGORIES) {
    const g = cats.filter((x) => x.c === c).map((x) => x.e).sort((a, b) => {
      const ea = endOf(a.fm.period), eb = endOf(b.fm.period);
      if (ea !== eb) return !ea ? 1 : !eb ? -1 : eb.localeCompare(ea);
      return a.fm.title.localeCompare(b.fm.title);
    });
    if (!g.length) continue;
    groups.push({ category: c, items: g.map((e) => toItem(e, c, fileTitles)) });
  }
  return { groups, total: adopted.length };
}

export function toItem(e: LoadedExperience, category: Category, fileTitles: Map<string, string | null>): MasterItem {
  const f = e.fm;
  let role: string | null = null, team: string | null = null;
  if (f.role) {
    const suffix = f.team_size === 1 ? (/개인|단독|혼자/.test(f.role) ? "" : " (개인)") : f.team_size ? ` (팀 ${f.team_size}명)` : "";
    role = `${f.role}${suffix}`;
  } else if (f.team_size) team = f.team_size === 1 ? "개인" : `${f.team_size}명`;
  return {
    rel: e.rel, title: f.title, category,
    period: f.period ? f.period.replace(/^(\d{4}-\d{2}) ~ \1$/, "$1") : null,
    org: f.org, role, team, contribution: f.contribution, skills: f.skills,
    metrics: f.metrics.filter((m) => !isDocStat(m)), star: e.star,
    evidence: f.evidence.map((p) => ({ path: p, title: fileTitles.get(p) ?? null })),
  };
}

/** HR 10초 스크리닝용 상단 요약: 분류별 경험 수와 빈도순 보유 기술 상위 12개 */
export function summarizeMasterView(view: MasterView): { categoryCounts: { category: Category; count: number }[]; topSkills: string[] } {
  const categoryCounts = view.groups.map((g) => ({ category: g.category, count: g.items.length }));
  const skillCount = new Map<string, { label: string; n: number }>();
  for (const g of view.groups) {
    for (const item of g.items) {
      for (const raw of item.skills) {
        const clean = raw.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        const prev = skillCount.get(key);
        if (prev) prev.n++;
        else skillCount.set(key, { label: clean, n: 1 });
      }
    }
  }
  const topSkills = [...skillCount.values()]
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
    .slice(0, 12)
    .map((x) => x.label);
  return { categoryCounts, topSkills };
}

export function renderMaster(exps: LoadedExperience[], fileTitles: Map<string, string | null>): string {
  const view = buildMasterView(exps, fileTitles);
  const lines = ["# Master Record", "", "> 자동 생성 — 화면에서 채택·답변·편집할 때마다 다시 만들어집니다. 직접 고치지 말고 화면(또는 experiences/의 경험 카드)에서 수정하세요.", ""];
  if (!view.total) return [...lines, "채택된 경험이 없습니다. MasterPortfolio 화면에서 경험을 [채택]하면 이 파일에 자동으로 들어갑니다(명령줄: `mp review`).", ""].join("\n");
  const sum = summarizeMasterView(view);
  lines.push(`- 채택된 경험: 총 ${view.total}개 (${sum.categoryCounts.map((c) => `${c.category} ${c.count}`).join(" · ")})`);
  if (sum.topSkills.length) lines.push(`- 주요 보유 기술: ${sum.topSkills.map(esc).join(", ")}`);
  lines.push("");
  for (const { category, items } of view.groups) {
    lines.push(`## ${category}`, "");
    for (const i of items) {
      lines.push(`### ${esc(i.title)}`);
      if (i.period) lines.push(`- 기간: ${esc(i.period)}`);
      if (i.org) lines.push(`- 소속: ${esc(i.org)}`);
      if (i.role) lines.push(`- 역할: ${esc(i.role)}`);
      else if (i.team) lines.push(`- 팀 규모: ${i.team}`);
      if (i.contribution) lines.push(`- 수행 방식: ${i.contribution}`);
      if (i.skills.length) lines.push(`- 기술: ${i.skills.map(esc).join(", ")}`);
      if (i.metrics.length) lines.push(`- 성과: ${i.metrics.map(esc).join(", ")}`);
      if (i.star) lines.push("- STAR", `  - Situation: ${esc(i.star.s)}`, `  - Task: ${esc(i.star.t)}`, `  - Action: ${esc(i.star.a)}`, `  - Result: ${esc(i.star.r)}`);
      const ev = i.evidence.map(({ path, title }) =>
        title == null ? `~~${esc(path.replace(/^files\//, ""))} (카드 없음)~~` : `[${esc(title)}](${encodeURI(path)})`);
      if (ev.length) lines.push(`- 근거: ${ev.join(", ")}`);
      lines.push("");
    }
  }
  return lines.join("\n");
}
