/**
 * 처음 설정 마법사와 설정 화면(11.6). mp ui(live)에서만 넣는다 — master.html(static)에는 없다.
 * app.ts의 APP_JS·LOGIC_JS와 같은 스코프에서 돈다(el, api, toast, S, keepFocus 등을 그대로 쓴다).
 * 데이터는 모두 textContent·속성으로만 넣는다. alert/confirm/prompt는 쓰지 않는다(자동화를 막는다).
 */
export const SETUP_CSS = `
.app[hidden],.setup[hidden],.overlay[hidden]{display:none}
.setup{max-width:780px;margin:0 auto;padding:28px 20px 80px}
/* 처음 설정 중에는 메뉴·설정 버튼을 숨긴다(설정을 마친 뒤에 쓴다) */
.in-setup .tabs,.in-setup #set-btn{display:none}
.su-card{border-radius:18px;box-shadow:var(--shadow-1);padding:26px 28px}
.flow{list-style:none;margin:18px 0 6px;padding:0;display:grid;gap:10px}
.flow li{display:flex;gap:14px;align-items:flex-start;padding:14px 16px;border:1px solid var(--line);border-radius:14px;background:var(--surface-2)}
.flow-n{display:inline-grid;place-items:center;flex:none;width:30px;height:30px;border-radius:10px;background:var(--accent);color:var(--accent-ink);font-weight:800}
.flow strong{display:block;font-size:15px}
.flow p{margin:2px 0 0;color:var(--ink-2);font-size:13.5px}
.privacy{margin-top:16px;padding:16px 18px;border-radius:14px;background:var(--accent-soft);color:var(--ink)}
.privacy h2,.howto h2{margin:0 0 8px;font-size:15px}
.privacy ul{margin:0;padding-left:18px;font-size:13.5px;color:var(--ink-2)}
.privacy li{margin:4px 0}
.howto{margin-top:14px;padding:16px 18px;border:1px solid var(--line);border-radius:14px}
.howto p{margin:4px 0;color:var(--ink-2);font-size:13.5px}
.cmd{margin:8px 0;padding:10px 12px;border-radius:10px;background:#0f172a;color:#e2e8f0;font:13px/1.5 ui-monospace,"D2Coding",Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;user-select:all}
.su-head{display:flex;align-items:baseline;gap:10px;margin:0 2px 16px}
.steps{list-style:none;margin:0 0 12px;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.st{display:flex;align-items:center;gap:8px;min-width:0;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--surface);font-size:13px;color:var(--ink-3)}
.st.on{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-soft-ink);font-weight:650}
.st.done{color:var(--ink-2)}
.st-n{flex:none;display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--surface-3);font-size:12px;font-weight:700;font-variant-numeric:tabular-nums}
.st.on .st-n{background:var(--accent);color:var(--accent-ink)}
.st.done .st-n{background:var(--s-adopted);color:var(--surface)}
.st-l{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:20px 22px}
.card+.card{margin-top:12px}
.card h2{margin:0 0 2px;font-size:15px;letter-spacing:-.005em}
.su-title{margin:0 0 4px;font-size:19px;line-height:1.35;letter-spacing:-.01em;outline:0}
.lead{margin:0 0 14px;color:var(--ink-2);font-size:13.5px}
.inp{width:100%;min-width:0;height:36px;padding:0 10px;border:1px solid var(--line-2);border-radius:8px;background:var(--surface);color:var(--ink);outline:0}
.inp:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.inline{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.inline .inp{flex:1 1 240px;width:auto}
.inline .btn{height:36px}
.sub-h{display:block;margin:18px 0 6px;font-size:12px;font-weight:700;color:var(--ink-3);letter-spacing:.03em}
.sub-h .count{margin-left:6px}
.kwc-list{display:flex;flex-wrap:wrap;gap:6px}
.kwc{display:inline-flex;align-items:center;gap:6px;padding:4px 12px 4px 9px;border:1px solid var(--line-2);border-radius:999px;font-size:13px;cursor:pointer}
.kwc input{margin:0;accent-color:var(--accent)}
.kwc:has(input:checked){border-color:var(--accent);background:var(--accent-soft);color:var(--accent-soft-ink)}
.cklist{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.cklist li{border-top:1px solid var(--line)}
.cklist li:first-child{border-top:0}
.ck{display:flex;align-items:flex-start;gap:10px;padding:8px 12px;cursor:pointer}
.ck:hover{background:var(--surface-2)}
.ck input{flex:none;width:16px;height:16px;margin:3px 0 0;accent-color:var(--accent)}
.ck-t{display:flex;flex-direction:column;min-width:0}
.ck-l{overflow-wrap:anywhere}
.ck-s{font-size:12px;color:var(--ink-3);overflow-wrap:anywhere}
.frow{display:flex;align-items:center;gap:10px;padding:6px 8px 6px 12px}
.frow .ck-l{flex:1;font-size:13.5px}
.plans{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0 0;padding:0;border:0;min-width:0}
.plans legend{padding:0;margin:0 0 6px;font-size:12px;font-weight:700;color:var(--ink-3);letter-spacing:.03em}
.plan{display:flex;align-items:flex-start;gap:9px;padding:11px 12px;border:1px solid var(--line-2);border-radius:10px;cursor:pointer}
.plan:hover{border-color:var(--ink-3)}
.plan:has(input:checked){border-color:var(--accent);background:var(--accent-soft);color:var(--accent-soft-ink)}
.plan input{margin:3px 0 0;accent-color:var(--accent)}
.plan b{display:block;font-size:14px}
.plan small{font-size:12px;color:var(--ink-3)}
.plan:has(input:checked) small{color:inherit;opacity:.85}
.su-foot{display:flex;align-items:center;gap:8px;margin-top:20px;padding-top:16px;border-top:1px solid var(--line)}
.su-foot .btn{height:36px;padding:0 16px}
.errs{margin:12px 0 0;padding:10px 12px 10px 30px;border-radius:9px;background:color-mix(in srgb,var(--danger) 10%,transparent);color:var(--danger);font-size:13px;overflow-wrap:anywhere}
.errs li+li{margin-top:2px}
.ov-in>.errs{margin:0 0 12px}
.pickmsg{margin:8px 0 0;font-size:12.5px;color:var(--ink-2)}
.pickmsg.err{color:var(--danger)}
.sum{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px;margin:0}
.sum dt{padding-top:1px;font-size:12px;font-weight:700;color:var(--ink-3);white-space:nowrap}
.sum dd{margin:0;overflow-wrap:anywhere}
.sum ul{margin:0;padding-left:18px}
.checks{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
.chk{display:grid;grid-template-columns:20px minmax(0,1fr);gap:2px 8px;padding:8px 10px;border-radius:8px;background:var(--surface-2);font-size:13.5px}
.chk-m{font-weight:800;text-align:center}
.chk.is-ok .chk-m{color:var(--ok)}
.chk.is-fail .chk-m{color:var(--danger)}
.chk.is-warn{background:var(--warn-bg);color:var(--warn-ink)}
.chk-l{overflow-wrap:anywhere}
.chk-f{grid-column:2;font-size:12.5px;color:var(--ink-2);overflow-wrap:anywhere}
.waiting{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:13px;color:var(--ink-2)}
.side-set{margin:auto 0 0;align-self:flex-start}
.side-set+.side-foot{margin-top:8px}
.overlay{position:fixed;inset:0;z-index:40;overflow:auto;background:var(--bg)}
.ov-in{max-width:860px;margin:0 auto;padding:0 20px 64px}
.ov-head{position:sticky;top:0;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding:16px 0 12px;background:var(--bg)}
.ov-head h1{margin:0;font-size:19px;letter-spacing:-.01em;outline:0}
.dirty{font-size:12px;color:var(--warn-ink);background:var(--warn-bg);border-radius:999px;padding:1px 9px}
.ov-head .warn{flex-basis:100%;margin-top:4px}
.share{display:flex;align-items:center;gap:10px;margin-top:6px}
.share input[type=range]{flex:1;min-width:0;accent-color:var(--accent)}
.share .inp{width:84px;flex:none}
.tbl-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0 8px}
.tbl-tools .inp{flex:1 1 220px;width:auto;height:32px}
.tbl{width:100%;border-collapse:collapse;font-size:13px}
.tbl th{padding:6px 8px;border-bottom:1px solid var(--line);text-align:left;font-size:11.5px;font-weight:700;color:var(--ink-3);white-space:nowrap}
.tbl td{padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
.tbl td.path{width:100%;font:12.5px/1.45 ui-monospace,"D2Coding",Consolas,monospace;overflow-wrap:anywhere;word-break:break-all}
.tbl td.nw{white-space:nowrap}
.tbl tr.cf td{background:var(--warn-bg);color:var(--warn-ink)}
.cf-in{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cf-in p{margin:0;flex:1 1 260px}
.qlist{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.q-item{padding:10px 12px;border:1px solid var(--line);border-radius:10px}
.btn.danger{background:var(--danger);border-color:var(--danger);color:var(--surface);font-weight:650}
.dec-include{color:var(--ok);font-weight:650}
.dec-exclude{color:var(--ink-3);font-weight:650}
.mono{font:12.5px/1.5 ui-monospace,"D2Coding",Consolas,monospace;overflow-wrap:anywhere}
@media (max-width:640px){
.setup{padding:18px 16px 64px}
.card{padding:16px}
.steps{display:flex}
.st{flex:none}
.st.on{flex:1}
.st:not(.on) .st-l{display:none}
.plans{grid-template-columns:minmax(0,1fr)}
.ov-in{padding:0 16px 64px}
.tbl thead{display:none}
.tbl,.tbl tbody,.tbl tr,.tbl td{display:block}
.tbl tr{display:grid;grid-template-columns:auto auto auto minmax(0,1fr);gap:4px 10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)}
.tbl td{padding:0;border:0}
.tbl td.path{grid-column:1/-1}
.tbl td.act{justify-self:end}
.tbl tr.cf{display:block;padding:0}
.tbl tr.cf td{padding:10px}
}
`;

export const SETUP_JS = String.raw`
/* ---------- 공통: 폴더 선택 창·환경 점검 ---------- */
function pickFolder(ctx, target, initial, title, done, rr) {
  if (ctx.picking) return;
  ctx.picking = target; ctx.pickMsg = null; rr();
  api("POST", "/api/pick-folder", { initial: initial || undefined, title: title }).then(function (r) {
    ctx.picking = null;
    if (r.ok) { if (r.json.path) done(r.json.path); }
    else ctx.pickMsg = { target: target, text: errMsg(r) + (r.status === 400 ? " — 경로를 직접 입력하세요." : "") };
    rr();
  }, function () { ctx.picking = null; netErr(); rr(); });
}
function pickNote(ctx, target) {
  if (ctx.picking === target) return el("p", { class: "pickmsg", role: "status", text: "폴더 선택 창을 확인하세요. 다른 창 뒤에 가려져 있을 수 있습니다." });
  if (ctx.pickMsg && ctx.pickMsg.target === target) return el("p", { class: "pickmsg err", role: "alert", text: ctx.pickMsg.text });
  return null;
}
function runCheck(ctx, rr) {
  if (ctx.checking) return;
  ctx.checking = true; rr();
  // 처음 화면에서 이미 Claude 연결을 확인했으면 다시 요청하지 않는다
  api("POST", "/api/check", { skipAgent: !!(ctx.claude && ctx.claude.agent && ctx.claude.agent.ok) }).then(function (r) {
    ctx.checking = false;
    ctx.checks = r.ok ? r.json.items : [{ ok: false, label: "점검하지 못했습니다", fix: errMsg(r) }];
    rr();
  }, function () { ctx.checking = false; netErr(); rr(); });
}
var MARK = { ok: "✔", warn: "!", fail: "✘" };
var MARK_SR = { ok: "통과", warn: "주의", fail: "실패" };
function checkList(ctx) {
  var out = [];
  if (ctx.checking) out.push(el("p", { class: "waiting", role: "status" }, [el("span", { class: "spin", "aria-hidden": "true" }), "점검 중 · AI 에이전트 연결 확인 중… 최대 1분"]));
  if (ctx.checks) out.push(el("ul", { class: "checks", "aria-label": "점검 결과" }, ctx.checks.map(function (it) {
    var m = checkMark(it);
    return el("li", { class: "chk is-" + m }, [
      el("span", { class: "chk-m", "aria-hidden": "true", text: MARK[m] }),
      el("span", { class: "chk-l" }, [el("span", { class: "sr", text: MARK_SR[m] + ": " }), it.label]),
      it.fix ? el("span", { class: "chk-f", text: "해결: " + it.fix }) : null
    ]);
  })));
  return out;
}
function errList(errs) {
  return errs && errs.length ? el("ul", { class: "errs", role: "alert" }, errs.map(function (e) { return el("li", { text: e }); })) : null;
}
function inp(k, val, set, a) {
  var o = { type: "text", class: "inp", "data-k": k, value: val, autocomplete: "off", spellcheck: "false", oninput: function (ev) { set(ev.target.value); } };
  Object.keys(a || {}).forEach(function (x) { o[x] = a[x]; });
  return el("input", o);
}
/** Enter로 폼 제출(다음) 대신 다른 동작을 하는 입력칸 */
function onEnter(fn) { return function (ev) { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); ev.stopPropagation(); fn(); } }; }
function stripQuotes(p) { var s = String(p || "").trim(); return s.length >= 2 && /^(["']).*\1$/.test(s) ? s.slice(1, -1).trim() : s; }

/* ---------- 처음 설정 마법사 ---------- */
var W = null;
var STEPS = ["대학", "폴더", "요금제·결과 폴더", "점검"];
var PLAN_HELP = { 1: "기준 (1배)", 5: "Pro의 5배", 20: "Pro의 20배" };
var AGENTS = [
  ["claude", "Claude Code", "Claude Pro/Max 구독 · 별도 설치 없어도 브라우저 로그인 가능"],
  ["codex", "Codex", "ChatGPT Plus/Pro/Team 구독 · 브라우저 로그인 가능"],
  ["gemini", "Gemini API", "Google AI Studio API 키 · 로그인 만료 없이 바로 사용"]
];
function agentTitle(a) { return a === "codex" ? "Codex" : a === "gemini" ? "Gemini API" : "Claude Code"; }

function wizInit() {
  return { pre: "intro", agent: "claude", geminiKey: "", geminiSaving: false, loginCode: "", loginCodeBusy: false, claude: null, claudeChecking: false, claudeSkipped: false, step: 1, university: "", sugUni: null, keywords: [], kwIn: "", folders: [], pathIn: "", urls: [], urlIn: "", urlPreview: {}, planScale: 1, output: "", outputAuto: true,
    errs: [], busy: null, picking: null, pickMsg: null, saved: false, savedOut: "", checks: null, checking: false };
}
function enterSetup() {
  S.setup = true;
  $("app").hidden = true; $("setup").hidden = false;
  document.body.classList.add("in-setup");
  $("brand-sub").textContent = "처음 설정";
  if (W) { renderSetup(); return; }
  W = wizInit();
  renderSetup(); focusStep();
  suggestFor("", null);
}
function suggestFor(uni, then) {
  W.busy = "suggest"; renderSetup();
  api("GET", "/api/setup/suggest?university=" + encodeURIComponent(uni)).then(function (r) {
    if (!W) return;
    W.busy = null;
    if (!r.ok) { toast(errMsg(r), "err"); renderSetup(); return; }
    var j = r.json;
    W.sugUni = uni;
    if (uni) {
      var old = {};
      W.keywords.forEach(function (k) { old[k.text] = k; });
      var next = j.keywords.map(function (t) { return { text: t, checked: old[t] ? old[t].checked : true, manual: false }; });
      W.keywords.forEach(function (k) { if (k.manual && !next.some(function (n) { return n.text === k.text; })) next.push(k); });
      W.keywords = next;
    }
    W.folders = mergeFolders(W.folders, j.folders || []);
    if (W.outputAuto && j.defaultOutput) W.output = j.defaultOutput;
    renderSetup();
    if (then) then();
  }, function () { if (W) { W.busy = null; netErr(); renderSetup(); } });
}
/* 처음 화면 앞부분(11.7): 소개 → Claude Code 준비 → 기존 4단계 */
function goPre(p) {
  W.pre = p; W.errs = [];
  renderSetup(); focusStep(); window.scrollTo(0, 0);
  if (p === "claude" && !W.claude && !W.claudeChecking) checkClaude();
}
function checkClaude() {
  var ag = (W && W.agent) || "claude";
  W.claudeChecking = true; renderSetup();
  api("GET", "/api/claude-status?agent=" + encodeURIComponent(ag) + "&probe=1").then(function (r) {
    if (!W || (W.agent || "claude") !== ag) return;
    W.claudeChecking = false;
    W.claude = r.ok ? r.json : { installed: null, agent: { ok: false, kind: "error", label: errMsg(r) } };
    if (W.claude && W.claude.agent && W.claude.agent.ok) W.claudeLogin = null;
    renderSetup();
  }, function () { if (W) { W.claudeChecking = false; netErr(); renderSetup(); } });
}
function saveGeminiKeyWiz() {
  if (!W || W.geminiSaving) return;
  var key = String(W.geminiKey || "").trim();
  if (!key) { toast("Gemini API 키를 입력하세요", "err"); return; }
  W.geminiSaving = true; renderSetup();
  api("POST", "/api/gemini-key", { apiKey: key }).then(function (r) {
    if (!W) return;
    W.geminiSaving = false;
    if (!r.ok) { toast(errMsg(r), "err"); renderSetup(); return; }
    W.geminiKey = "";
    toast("Gemini API 키를 저장했습니다 — 연결을 확인합니다");
    checkClaude();
  }, function () { if (W) { W.geminiSaving = false; netErr(); renderSetup(); } });
}
function submitLoginCodeWiz() {
  if (!W || W.loginCodeBusy) return;
  var code = String(W.loginCode || "").trim();
  if (!code) { toast("브라우저에 표시된 인증 코드를 붙여넣으세요", "err"); return; }
  W.loginCodeBusy = true; renderSetup();
  api("POST", "/api/claude-login/code", { code: code }).then(function (r) {
    if (!W) return;
    W.loginCodeBusy = false;
    if (!r.ok) { toast(errMsg(r), "err"); renderSetup(); return; }
    W.loginCode = "";
    toast("인증 코드를 전달했습니다 — 완료를 기다리는 중…");
    renderSetup();
  }, function () { if (W) { W.loginCodeBusy = false; netErr(); renderSetup(); } });
}
function startClaudeLoginWiz() {
  if (!W || (W.claudeLogin && W.claudeLogin.running)) return;
  var ag = W.agent || "claude";
  W.claudeLogin = { running: true, url: null, error: null };
  renderSetup();
  api("POST", "/api/claude-login", { agent: ag }).then(function (r) {
    if (!W) return;
    if (!r.ok) { W.claudeLogin = { running: false, url: null, error: errMsg(r) }; renderSetup(); return; }
    W.claudeLogin = r.json;
    renderSetup();
    if (r.json && r.json.running) pollClaudeLoginWiz();
    else if (r.json && r.json.code === 0) checkClaude();
  }, function () { if (W) { W.claudeLogin = null; netErr(); renderSetup(); } });
}
function pollClaudeLoginWiz() {
  setTimeout(function () {
    if (!W || !W.claudeLogin || !W.claudeLogin.running) return;
    var ag = W.agent || "claude";
    api("GET", "/api/claude-login").then(function (r) {
      if (!W) return;
      if (!r.ok) { W.claudeLogin = null; renderSetup(); return; }
      W.claudeLogin = r.json;
      renderSetup();
      if (r.json && r.json.running) pollClaudeLoginWiz();
      else if (r.json && r.json.code === 0) { toast(agentTitle(ag) + " 로그인 완료 — 연결을 확인합니다"); checkClaude(); }
    }, function () { if (W) { W.claudeLogin = null; renderSetup(); } });
  }, 1500);
}
var OS_WIN = /Windows/i.test(navigator.userAgent), OS_MAC = /Mac OS X|Macintosh/i.test(navigator.userAgent);
function introView() {
  var out = stepHead("내 PC의 자료로 이력서·포트폴리오 경험을 정리합니다", "과제·보고서·발표 자료·코드를 찾아 경험 카드로 묶고, 채택한 경험을 이력서용 Master Record로 만듭니다.");
  out.push(el("ol", { class: "flow" }, [
    ["1", "자료 찾기", "고른 폴더에서 PDF·DOCX·PPTX·HWPX·MD·TXT를 찾아 파일마다 요약 카드를 만듭니다."],
    ["2", "경험 정리", "같은 프로젝트·활동의 카드를 경험으로 묶고, 채택·보류를 고른 뒤 빠진 사실(기간·역할·직접 한 부분)을 질문으로 채웁니다."],
    ["3", "Master Record", "채택한 경험을 분류·최신순으로 모은 master.html을 만듭니다. 한 줄·STAR 복사, 인쇄·PDF가 됩니다."]
  ].map(function (f) { return el("li", {}, [el("span", { class: "flow-n", "aria-hidden": "true", text: f[0] }), el("div", {}, [el("strong", { text: f[1] }), el("p", { text: f[2] })])]); })));
  out.push(el("div", { class: "privacy" }, [
    el("h2", { text: "개인정보와 AI 연결" }),
    el("ul", {}, [
      el("li", {}, [el("strong", { text: "내 PC에만 남는 것: " }), "원본 파일, 파일 카드, 경험 카드, 결과(master). 화면은 이 PC(localhost)에서만 열립니다."]),
      el("li", {}, [el("strong", { text: "선택한 AI로 보내는 것: " }), "주민번호·전화번호·계좌·카드·여권번호를 가린 본문 일부, 폴더 경로와 파일 이름 예시, 내 답변. 신분·금융 서류와 비밀번호·키 파일은 보내지 않습니다."]),
      el("li", {}, [el("strong", { text: "사용량: " }), "Claude Code·Codex 구독 또는 Gemini API 키 중 편한 방식을 선택합니다. 한 번 실행할 때 정한 예산 비율에 닿으면 멈추고 다음 실행에서 이어 합니다."])
    ])
  ]));
  return out;
}
function claudeView() {
  var ag = W.agent || "claude", name = agentTitle(ag), c = W.claude, chk = W.claudeChecking;
  var out = stepHead("AI 에이전트 준비", "분석에 사용할 AI(Claude Code · Codex · Gemini API)를 고르고 연결을 확인합니다.");
  out.push(el("fieldset", { class: "plans", style: "margin-bottom:14px" }, [el("legend", { text: "사용할 AI 에이전트" })].concat(AGENTS.map(function (a) {
    return el("label", { class: "plan" }, [
      el("input", { type: "radio", name: "w-agent", "data-k": "w:agent:" + a[0], checked: ag === a[0], disabled: chk,
        onchange: function () { W.agent = a[0]; W.claude = null; W.claudeLogin = null; checkClaude(); } }),
      el("span", {}, [el("b", { text: a[1] }), el("small", { text: a[2] })])
    ]);
  }))));
  var row = function (ok, label, detail) {
    return el("li", { class: "chk is-" + (ok === null ? "warn" : ok ? "ok" : "fail") }, [
      el("span", { class: "chk-m", "aria-hidden": "true", text: ok === null ? "…" : ok ? "✔" : "✘" }),
      el("span", { class: "chk-l", text: label }), detail ? el("span", { class: "chk-f", text: detail }) : null]);
  };
  if (chk) out.push(el("p", { class: "waiting", role: "status" }, [el("span", { class: "spin", "aria-hidden": "true" }), "확인 중 · " + name + " 연결을 확인합니다 (첫 실행 시 내장 도구 준비에 1~2분 걸릴 수 있습니다)"]));
  if (c) {
    var inst = !!c.installed, okA = !!(c.agent && c.agent.ok);
    out.push(el("ul", { class: "checks" }, [
      ag === "gemini"
        ? row(inst, inst ? "Gemini API 키 저장됨 (" + c.installed + ")" : "Gemini API 키가 아직 설정되지 않았습니다")
        : row(inst || okA, inst ? name + " 확인됨 (" + c.installed + ")" : "내장 " + name + " 에이전트(ACP) 사용 가능", !inst ? "PC에 CLI를 따로 설치하지 않아도 브라우저 로그인을 바로 쓸 수 있습니다" : null),
      row(okA, okA ? "로그인·연결 확인됨" : (c.agent && c.agent.kind === "auth" ? (ag === "gemini" ? "API 키 입력 필요" : "로그인 필요") : "연결 확인 필요"),
        !okA && c.agent ? (c.agent.kind === "auth" ? (ag === "gemini" ? "아래에 Gemini API 키를 입력하세요" : "아래 버튼으로 브라우저 로그인을 진행하세요") : c.agent.label) : null)
    ]));
    if (!okA) {
      if (ag === "gemini") {
        out.push(el("div", { class: "howto" }, [
          el("h2", { text: "Gemini API 키 설정" }),
          el("p", { text: "Google AI Studio(aistudio.google.com/apikey)에서 발급한 API 키를 입력하세요. 이 PC의 ~/.masterportfolio/gemini-key 에만 안전하게 저장됩니다." }),
          el("div", { class: "inline", style: "margin:8px 0" }, [
            inp("w:gemkey", W.geminiKey, function (v) { W.geminiKey = v; }, { type: "password", placeholder: "AIza... API 키 입력", "aria-label": "Gemini API 키", onkeydown: onEnter(saveGeminiKeyWiz) }),
            el("button", { type: "button", class: "btn primary", "data-k": "w:gemsave", disabled: W.geminiSaving || chk, onclick: saveGeminiKeyWiz,
              text: W.geminiSaving ? "저장 중…" : "키 저장 후 연결 확인" })
          ]),
          el("p", { class: "lead small", text: "환경 변수 GEMINI_API_KEY 를 설정해 둔 경우에도 자동으로 인식됩니다. (gemini-2.5-flash / gemini-2.5-pro 사용)" })
        ]));
      } else {
        var lg = W.claudeLogin;
        out.push(el("div", { class: "howto" }, [
          el("h2", { text: name + " 브라우저 로그인" }),
          el("p", { text: "아래 버튼을 누르면 브라우저에서 로그인 창이 열립니다. PC에 " + name + " CLI가 없어도 내장 에이전트로 로그인하고 연결을 자동 확인합니다." }),
          el("div", { class: "inline", style: "margin:8px 0" }, [
            el("button", { type: "button", class: "btn primary", "data-k": "w:claudelogin", disabled: !!(lg && lg.running) || chk, onclick: startClaudeLoginWiz,
              text: lg && lg.running ? "브라우저 로그인 대기 중…" : "브라우저로 " + name + " 로그인" }),
            lg && lg.url ? el("a", { href: lg.url, target: "_blank", rel: "noopener noreferrer", class: "btn", text: "로그인 창이 안 뜨면 직접 열기" }) : null
          ]),
          lg && lg.running && ag === "claude" ? el("div", { style: "margin-top:8px" }, [
            el("p", { class: "lead small", style: "margin:0 0 6px", text: "브라우저에서 로그인 후 인증 코드가 화면에 표시되면 아래에 붙여넣고 [코드 전송]을 누르세요 (자동 완료되면 입력 없이 넘어갑니다)." }),
            el("div", { class: "inline" }, [
              inp("w:logincode", W.loginCode, function (v) { W.loginCode = v; }, { placeholder: "인증 코드 붙여넣기", "aria-label": "Claude 인증 코드", onkeydown: onEnter(submitLoginCodeWiz) }),
              el("button", { type: "button", class: "btn sm", "data-k": "w:logincodesend", disabled: W.loginCodeBusy, onclick: submitLoginCodeWiz, text: W.loginCodeBusy ? "전송 중…" : "코드 전송" })
            ])
          ]) : null,
          lg && lg.error ? el("p", { class: "err", style: "margin:4px 0", text: lg.error }) : null,
          el("details", { style: "margin-top:8px" }, [
            el("summary", { class: "muted small", style: "cursor:pointer", text: "직접 CLI를 설치하거나 터미널에서 로그인하려면" }),
            el("div", { style: "margin-top:6px" }, [
              el("p", { class: "lead small", text: ag === "claude"
                ? (OS_WIN ? "PowerShell: irm https://claude.ai/install.ps1 | iex  후  claude auth login" : "터미널: curl -fsSL https://claude.ai/install.sh | bash  후  claude auth login")
                : "터미널: npm install -g @openai/codex  후  codex login" })
            ])
          ])
        ]));
      }
    }
    else out.push(el("p", { class: "lead", text: "준비됐습니다. [다음]을 누르세요." }));
  }
  return out;
}
/** 첫 정리를 바로 시작해도 되는가: Claude 준비 단계를 통과했고(나중에로 넘기지 않음) 점검에서 연결 실패가 없을 때 */
function claudeReady() {
  if (!W || W.claudeSkipped || !(W.claude && W.claude.agent && W.claude.agent.ok)) return false;
  return !(W.checks || []).some(function (c) { return !c.ok && !c.warn && /에이전트|Claude/.test(c.label); });
}
function preFoot() {
  if (W.pre === "intro") return el("div", { class: "su-foot" }, [el("span", { class: "grow" }),
    el("button", { type: "submit", class: "btn primary", "data-k": "w:begin", text: "시작하기" })]);
  var ok = !!(W.claude && W.claude.agent && W.claude.agent.ok);
  return el("div", { class: "su-foot" }, [
    el("button", { type: "button", class: "btn", "data-k": "w:prev", onclick: function () { goPre("intro"); }, text: "이전" }),
    el("button", { type: "button", class: "btn", "data-k": "w:recheckc", disabled: W.claudeChecking, onclick: checkClaude, text: "다시 확인" }),
    el("span", { class: "grow" }),
    ok ? null : el("button", { type: "button", class: "btn ghost", "data-k": "w:claudelater", disabled: W.claudeChecking,
      title: "설정은 계속할 수 있지만, Claude Code가 준비되기 전에는 분석 작업이 멈춥니다",
      onclick: function () { W.claudeSkipped = true; W.pre = null; goStep(1); }, text: "나중에" }),
    el("button", { type: "submit", class: "btn primary", "data-k": "w:next", disabled: W.claudeChecking || !ok, text: "다음" })
  ]);
}

function goStep(n) {
  W.step = n; W.errs = []; W.pickMsg = null;
  renderSetup(); focusStep();
  window.scrollTo(0, 0);
}
function focusStep() {
  var f = !W.pre && W.step === 1 ? document.querySelector('[data-k="w:uni"]') : $("su-title");
  if (f) f.focus({ preventScroll: true });
}
function wizFind() {
  var u = W.university.trim();
  if (!u) { W.errs = ["대학 이름을 입력하거나 [건너뛰기]를 누르세요"]; renderSetup(); return; }
  W.errs = []; suggestFor(u, null);
}
function wizSkip() {
  W.university = ""; W.keywords = []; W.sugUni = "";
  W.folders = W.folders.filter(function (f) { return f.kind !== "keyword" || f.checked; });
  goStep(2);
}
function wizNext() {
  if (!W || W.busy) return;
  if (W.step === 1) {
    var u = W.university.trim();
    if (u && u !== W.sugUni) { suggestFor(u, function () { goStep(2); }); return; }
    goStep(2); return;
  }
  if (W.step < 4) {
    var e = wizardErrors(W.step, W);
    if (e.length) { W.errs = e; renderSetup(); return; }
    goStep(W.step + 1); return;
  }
  if (!W.saved) saveSetup(); else finishSetup(claudeReady());
}
/** 폼 제출(Enter): 포커스한 입력칸에 따라 추가·찾기, 그 밖은 다음 (한글 조합 중 Enter가 제출로 이어져도 같은 결과) */
function wizSubmit() {
  if (W.pre === "intro") { goPre("claude"); return; }
  if (W.pre === "claude") { if (W.claude && W.claude.agent && W.claude.agent.ok) { W.pre = null; goStep(1); } return; }
  var a = document.activeElement, k = a && a.getAttribute ? a.getAttribute("data-k") : null;
  if (k === "w:uni") wizFind();
  else if (k === "w:kwin") wizAddKw();
  else if (k === "w:path") wizAddPath(W.pathIn);
  else if (k === "w:url") wizAddUrl(W.urlIn);
  else wizNext();
}
function wizPrev() { if (W.step > 1 && !W.saved && !W.busy) goStep(W.step - 1); }
function wizAddKw() {
  var t = W.kwIn.trim();
  if (!t) return;
  var ex = W.keywords.filter(function (k) { return k.text === t; })[0];
  if (ex) ex.checked = true; else W.keywords.push({ text: t, checked: true, manual: true });
  W.kwIn = ""; renderSetup();
}
function cleanUrlInput(u) {
  var s = stripQuotes(u);
  if (!s) return "";
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s) && /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/:?#].*)?$/.test(s)) s = "https://" + s;
  return s;
}
function previewWebUrl(ctx, url, rr) {
  ctx.urlPreview = ctx.urlPreview || {};
  ctx.urlPreview[url] = { loading: true };
  rr();
  api("POST", "/api/web-preview", { url: url }).then(function (r) {
    if (!ctx || !ctx.urlPreview) return;
    if (!r.ok) { ctx.urlPreview[url] = { error: errMsg(r) }; rr(); return; }
    ctx.urlPreview[url] = { count: r.json.count || 0, samples: r.json.samples || [] };
    rr();
  }, function () { if (ctx && ctx.urlPreview) { ctx.urlPreview[url] = { error: "링크를 확인하지 못했습니다" }; rr(); } });
}
function urlPreviewLine(ctx, u) {
  var pv = ctx && ctx.urlPreview && ctx.urlPreview[u];
  if (!pv) return null;
  if (pv.loading) return el("span", { class: "ck-s", text: "RSS · 글 목록 확인 중…" });
  if (pv.error) return el("span", { class: "ck-s", style: "color:var(--err,#b91c1c)", text: pv.error });
  if (!pv.count) return el("span", { class: "ck-s", text: "가져올 글을 찾지 못했습니다(비공개·SPA 사이트일 수 있음)" });
  return el("span", { class: "ck-s", text: "RSS·웹 글 " + pv.count + "개 확인됨" + (pv.samples && pv.samples.length ? " (" + pv.samples.join(", ") + ")" : "") });
}
function wizAddUrl(u) {
  if (!W) return;
  var s = cleanUrlInput(u);
  if (!s) return;
  if (!/^https?:\/\/\S+$/i.test(s)) { W.errs = ["올바른 웹 주소(https://...)를 입력하세요"]; renderSetup(); return; }
  if (W.urls.indexOf(s) >= 0) { toast("이미 목록에 있는 링크입니다"); return; }
  W.urls.push(s); W.urlIn = ""; W.errs = [];
  previewWebUrl(W, s, renderSetup);
}
function wizAddPath(p) {
  if (!W) return;
  var s = stripQuotes(p);
  if (!s) return;
  W.folders = addFolderTo(W.folders, s); W.pathIn = ""; W.errs = [];
  renderSetup();
}
function saveSetup() {
  var e = wizardErrors(2, W).concat(wizardErrors(3, W));
  if (e.length) { W.errs = e; renderSetup(); return; }
  postSetup(setupPayload(W));
}
/** adopt: 고른 결과 폴더에 이미 있는 MasterPortfolio 설정을 그대로 쓴다(덮어쓰지 않음) */
function postSetup(payload) {
  W.busy = "save"; W.errs = []; W.existing = null; renderSetup();
  api("POST", "/api/setup", payload).then(function (r) {
    W.busy = null;
    if (r.status === 409 && r.json && r.json.existing) {
      W.existing = r.json.existing; W.errs = [errMsg(r)];
      renderSetup(); return;
    }
    if (r.ok || r.status === 409) {
      W.saved = true; W.savedOut = r.ok ? r.json.output : W.output.trim();
      renderSetup(); focusStep();
      runCheck(W, renderSetup);
      return;
    }
    W.errs = r.json && r.json.errors && r.json.errors.length ? r.json.errors : [errMsg(r)];
    renderSetup();
  }, function () { W.busy = null; netErr(); renderSetup(); });
}
/** start: [첫 정리 시작]이면 메인 화면으로 간 뒤 [한 번에 정리]를 바로 시작한다(11.7) */
function finishSetup(start) {
  W = null; S.setup = false; S.loading = true;
  clear($("setup")); $("setup").hidden = true; $("app").hidden = false;
  document.body.classList.remove("in-setup");
  $("brand-sub").textContent = "";
  render();
  load().then(function () {
    if (start) { startJob("all"); return; }
    toast("설정을 마쳤습니다. 준비되면 아래 [한 번에 정리]를 누르세요"); var b = document.querySelector('[data-k="job:all"]'); if (b) b.focus();
  });
}

function renderSetup() {
  if (!W) return;
  keepFocus(function () {
    var R = clear($("setup"));
    var st = W.step;
    if (W.pre) {
      var pb = W.pre === "intro" ? introView() : claudeView();
      pb.push(errList(W.errs)); pb.push(preFoot());
      R.appendChild(el("form", { class: "card su-card", novalidate: true, "aria-labelledby": "su-title",
        onsubmit: function (ev) { ev.preventDefault(); wizSubmit(); } }, pb));
      return;
    }
    R.appendChild(el("ol", { class: "steps", "aria-label": "설정 단계" }, STEPS.map(function (s, i) {
      var n = i + 1, on = n === st, done = n < st || (n === 4 && W.saved);
      return el("li", { class: "st" + (on ? " on" : done ? " done" : ""), "aria-current": on ? "step" : null }, [
        el("span", { class: "st-n", "aria-hidden": "true", text: done && !on ? "✓" : String(n) }),
        el("span", { class: "st-l" }, [el("span", { class: "sr", text: n + "단계 " }), s, done && !on ? el("span", { class: "sr", text: " (완료)" }) : null])
      ]);
    })));
    var body = st === 1 ? step1() : st === 2 ? step2() : st === 3 ? step3() : step4();
    body.push(errList(W.errs));
    if (W.existing) {
      var ex = W.existing;
      body.push(el("div", { class: "su-row" }, [
        el("button", { type: "button", class: "btn primary", "data-k": "w:adopt", disabled: !!W.busy,
          onclick: function () { var p = setupPayload(W); p.adopt = true; p.output = ex; postSetup(p); }, text: "기존 결과 그대로 사용" }),
        el("span", { class: "muted small", text: "또는 3단계에서 다른 결과 폴더를 고르세요" })
      ]));
    }
    body.push(wizFoot());
    R.appendChild(el("form", { class: "card su-card", novalidate: true, "aria-labelledby": "su-title",
      onsubmit: function (ev) { ev.preventDefault(); wizSubmit(); } }, body));
  });
}
function wizFoot() {
  var b = !!W.busy;
  if (W.step === 4 && W.saved) return el("div", { class: "su-foot" }, [
    el("button", { type: "button", class: "btn", "data-k": "w:recheck", disabled: W.checking, onclick: function () { runCheck(W, renderSetup); }, text: "다시 점검" }),
    el("span", { class: "grow" }),
    claudeReady() ? el("button", { type: "button", class: "btn ghost", "data-k": "w:later", onclick: function () { finishSetup(false); }, text: "나중에 정리" }) : null,
    el("button", { type: "submit", class: "btn primary", "data-k": "w:start", text: claudeReady() ? "첫 정리 시작" : "시작하기" })
  ]);
  return el("div", { class: "su-foot" }, [
    el("button", { type: "button", class: "btn", "data-k": "w:prev", disabled: W.step === 1 || b, onclick: wizPrev, text: "이전" }),
    el("span", { class: "grow" }),
    W.step === 1 ? el("button", { type: "button", class: "btn ghost", "data-k": "w:skip", disabled: b, onclick: wizSkip, text: "건너뛰기" }) : null,
    el("button", { type: "submit", class: "btn primary", "data-k": "w:next", disabled: b,
      text: W.step === 4 ? (W.busy === "save" ? "저장 중…" : "설정 저장") : "다음" })
  ]);
}
function stepHead(title, lead) {
  return [el("h1", { class: "su-title", id: "su-title", tabindex: "-1", text: title }), lead ? el("p", { class: "lead", text: lead }) : null];
}
function step1() {
  var out = stepHead("어느 대학에 다니나요?", "대학 이름으로 약칭·영문명을 찾아 자료 폴더를 고르는 데 씁니다. 대학과 관계없이 쓰려면 [건너뛰기]를 누르세요.");
  out.push(el("label", { class: "sub-h", for: "w-uni", text: "대학 이름" }));
  out.push(el("div", { class: "inline" }, [
    inp("w:uni", W.university, function (v) { W.university = v; }, { id: "w-uni", placeholder: "예: 연세대학교", onkeydown: onEnter(wizFind) }),
    el("button", { type: "button", class: "btn", "data-k": "w:find", disabled: !!W.busy, onclick: wizFind, text: W.busy === "suggest" && W.university.trim() ? "찾는 중…" : "이름 찾기" })
  ]));
  if (W.keywords.length) {
    out.push(el("h3", { class: "sub-h" }, ["검색 이름", el("span", { class: "count", text: W.keywords.filter(function (k) { return k.checked; }).length + "/" + W.keywords.length })]));
    out.push(el("p", { class: "lead small", text: "폴더·파일 이름에서 찾을 이름입니다. 쓰지 않을 이름은 체크를 푸세요." }));
    out.push(el("div", { class: "kwc-list", role: "group", "aria-label": "검색 이름" }, W.keywords.map(function (k, i) {
      return el("label", { class: "kwc" }, [el("input", { type: "checkbox", "data-k": "w:kw:" + k.text, checked: k.checked,
        onchange: function (ev) { W.keywords[i].checked = ev.target.checked; renderSetup(); } }), k.text]);
    })));
  }
  if (W.sugUni !== null && W.sugUni !== "" || W.keywords.length) out.push(el("div", { class: "inline", style: "margin-top:10px" }, [
    inp("w:kwin", W.kwIn, function (v) { W.kwIn = v; }, { placeholder: "검색 이름 추가 (예: 학교 약칭)", "aria-label": "검색 이름 추가", onkeydown: onEnter(wizAddKw) }),
    el("button", { type: "button", class: "btn", "data-k": "w:kwadd", onclick: wizAddKw, text: "추가" })
  ]));
  return out;
}
function step2() {
  var n = W.folders.filter(function (f) { return f.checked; }).length;
  var out = stepHead("어느 폴더에서 자료를 찾을까요?", "체크한 폴더 안의 문서·보고서·발표 자료를 찾아 분석합니다. 나중에 설정에서 바꿀 수 있습니다.");
  out.push(el("div", { class: "inline" }, [
    el("button", { type: "button", class: "btn", "data-k": "w:pick", disabled: !!W.picking, onclick: function () {
      pickFolder(W, "folders", "", "스캔할 폴더 선택", wizAddPath, renderSetup); }, text: "폴더 선택…" }),
    inp("w:path", W.pathIn, function (v) { W.pathIn = v; }, { placeholder: "또는 경로 입력 (예: D:\\자료)", "aria-label": "폴더 경로 입력", onkeydown: onEnter(function () { wizAddPath(W.pathIn); }) }),
    el("button", { type: "button", class: "btn", "data-k": "w:padd", onclick: function () { wizAddPath(W.pathIn); }, text: "추가" })
  ]));
  out.push(pickNote(W, "folders"));
  var wsl = W.folders.filter(function (f) { return f.kind === "wsl"; });
  if (wsl.length) out.push(el("p", { class: "note", "data-k": "w:wslnote", role: "status",
    text: "WSL(리눅스)에서 자료가 있을 만한 폴더 " + wsl.length + "개를 찾아 스캔 대상에 넣었습니다(홈 폴더 전체는 넣지 않음). 원치 않으면 아래에서 체크를 끄세요." }));
  if (!W.folders.length) out.push(el("p", { class: "lead", style: "margin-top:14px", text: W.busy === "suggest" ? "폴더를 찾는 중…" : "제안할 폴더가 없습니다. [폴더 선택]이나 경로 입력으로 추가하세요." }));
  groupFolders(W.folders).forEach(function (g) {
    var c = g.items.filter(function (f) { return f.checked; }).length;
    out.push(el("h3", { class: "sub-h", id: "fg-" + g.key }, [g.label, el("span", { class: "count", text: c + "/" + g.items.length })]));
    out.push(el("ul", { class: "cklist", "aria-labelledby": "fg-" + g.key }, g.items.map(function (f) {
      return el("li", {}, [el("label", { class: "ck" }, [
        el("input", { type: "checkbox", "data-k": "w:f:" + f.path, checked: f.checked, onchange: function (ev) { f.checked = ev.target.checked; W.errs = []; renderSetup(); } }),
        el("span", { class: "ck-t" }, [el("span", { class: "ck-l", text: f.label }), f.label !== f.path ? el("span", { class: "ck-s", text: f.path }) : null])
      ])]);
    })));
  });
  out.push(el("p", { class: "lead small", style: "margin:12px 0 0", text: "선택한 폴더 " + n + "개" }));
  out.push(el("h3", { class: "sub-h", style: "margin-top:18px", text: "개인 블로그 · 웹 링크 (선택)" }));
  out.push(el("p", { class: "lead small", style: "margin:0 0 8px", text: "개인 블로그(RSS/홈)나 GitHub·글 주소를 넣으면 스캔할 때 글 내용도 함께 카드로 모아 경험에 묶습니다." }));
  out.push(el("div", { class: "inline" }, [
    inp("w:url", W.urlIn, function (v) { W.urlIn = v; }, { placeholder: "예: https://computudy-note.is-a.dev", "aria-label": "블로그 또는 웹 링크 입력", onkeydown: onEnter(function () { wizAddUrl(W.urlIn); }) }),
    el("button", { type: "button", class: "btn", "data-k": "w:uadd", onclick: function () { wizAddUrl(W.urlIn); }, text: "추가" })
  ]));
  if (W.urls.length) out.push(el("ul", { class: "cklist", style: "margin-top:8px" }, W.urls.map(function (u, i) {
    return el("li", { class: "frow" }, [el("span", { class: "ck-t", style: "flex:1" }, [el("span", { class: "ck-l mono", text: u }), urlPreviewLine(W, u)]),
      el("button", { type: "button", class: "btn sm", "data-k": "w:urm:" + i, onclick: function () { W.urls.splice(i, 1); renderSetup(); }, text: "제거" })]);
  })));
  return out;
}
function step3() {
  var out = stepHead("요금제와 결과 폴더", null);
  var ag = W.agent || "claude";
  out.push(el("fieldset", { class: "plans" }, [el("legend", { text: ag === "gemini" ? "사용량 기준 · 무료/유료 한도 조절에 사용" : agentTitle(ag) + " 요금제 · 사용량 예산을 기준(1배)으로 환산" })].concat(PLANS.map(function (p) {
    return el("label", { class: "plan" }, [
      el("input", { type: "radio", name: "w-plan", "data-k": "w:plan:" + p[0], checked: W.planScale === p[0], onchange: function () { W.planScale = p[0]; W.errs = []; renderSetup(); } }),
      el("span", {}, [el("b", { text: p[1] }), el("small", { text: PLAN_HELP[p[0]] })])
    ]);
  }))));
  out.push(el("label", { class: "sub-h", for: "w-out", text: "결과 폴더" }));
  out.push(el("p", { class: "lead small", style: "margin:0 0 8px", text: "경험 카드와 master 파일을 저장할 폴더입니다. 없으면 만듭니다. 스캔 폴더와 달라야 합니다." }));
  out.push(el("div", { class: "inline" }, [
    inp("w:out", W.output, function (v) { W.output = v; W.outputAuto = false; }, { id: "w-out", placeholder: "결과 폴더 경로" }),
    el("button", { type: "button", class: "btn", "data-k": "w:opick", disabled: !!W.picking, onclick: function () {
      pickFolder(W, "output", W.output, "결과 폴더 선택", function (p) { if (W) { W.output = p; W.outputAuto = false; } }, renderSetup); }, text: "폴더 선택…" })
  ]));
  out.push(pickNote(W, "output"));
  return out;
}
function step4() {
  if (W.saved) {
    var out = stepHead("환경 점검", "설정을 저장했습니다. 이 PC에서 분석할 준비가 됐는지 확인합니다.");
    out.push(el("dl", { class: "sum" }, [el("dt", { text: "결과 폴더" }), el("dd", { class: "mono", text: W.savedOut })]));
    out = out.concat(checkList(W));
    if (W.checks && !W.checking) out.push(el("p", { class: "lead small", style: "margin:12px 0 0",
      text: W.checks.every(function (c) { return c.ok || c.warn; }) ? "준비됐습니다. [첫 정리 시작]을 누르면 자료 찾기부터 Master Record까지 차례로 진행합니다(돌려 두고 다른 일을 해도 됩니다)." : "실패한 항목이 있어도 시작할 수 있습니다. 분석 작업 전에 해결하고 설정 화면에서 다시 점검하세요." }));
    return out;
  }
  var p = setupPayload(W);
  var plan = PLANS.filter(function (x) { return x[0] === W.planScale; })[0];
  var o = stepHead("이대로 저장할까요?", "저장하면 결과 폴더를 만들고 설정 파일을 씁니다. 다음으로 환경을 점검합니다.");
  o.push(el("dl", { class: "sum" }, [
    el("dt", { text: "AI 에이전트" }), el("dd", { text: agentTitle(W.agent || "claude") }),
    el("dt", { text: "대학" }), el("dd", { text: p.university || "건너뜀" }),
    el("dt", { text: "검색 이름" }), el("dd", { text: p.keywords.length ? p.keywords.join(", ") : "없음" }),
    el("dt", { text: "스캔 폴더 " + p.folders.length + "개" }), el("dd", {}, [el("ul", {}, p.folders.map(function (f) { return el("li", { class: "mono", text: f }); }))]),
    (p.urls && p.urls.length) ? el("dt", { text: "블로그 · 링크 " + p.urls.length + "개" }) : null,
    (p.urls && p.urls.length) ? el("dd", {}, [el("ul", {}, p.urls.map(function (u) { return el("li", { class: "mono", text: u }); }))]) : null,
    el("dt", { text: "요금제" }), el("dd", { text: plan ? plan[1] : "-" }),
    el("dt", { text: "결과 폴더" }), el("dd", { class: "mono", text: p.output })
  ]));
  return o;
}
document.addEventListener("keydown", function (ev) {
  // 마법사: 입력칸·버튼 밖(제목, 체크 상자 등)에서 Enter도 다음
  if (!S.setup || !W || ev.key !== "Enter" || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  var t = ev.target, tag = t && t.tagName;
  if (tag === "BUTTON" || tag === "A" || tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && t.type !== "checkbox" && t.type !== "radio")) return;
  ev.preventDefault(); wizNext();
});

/* ---------- 설정 화면 ---------- */
var ST = null;
function formOf(j) { return { scanFolders: j.scanFolders.slice(), scanUrls: (j.scanUrls || []).slice(), planScale: j.planScale, fiveHourShare: j.fiveHourShare, keywords: j.keywords.join(", "), agent: j.agent || "claude", codexModel: j.codexModel || "" }; }
function openSettings() {
  if (S.settings) return;
  ST = { data: null, err: null, form: null, base: null, pct: "", pathIn: "", urlIn: "", urlPreview: {}, sugg: null, suggBusy: false, scopeQ: "", confirm: null,
    checks: null, checking: false, saving: false, errs: [], picking: null, pickMsg: null, leave: false,
    geminiKey: "", geminiSaving: false,
    cloudUrl: "", cloudUser: "", cloudApiKey: "", cloudEncKey: "", cloudSaving: false };
  S.settings = true; closeMenu();
  $("app").inert = true; $("topnav").inert = true; $("settings").hidden = false;
  renderSettings();
  fetchSettings(true, true);
  fetchCloudStatus();
}
function fetchSettings(resetForm, focus) {
  return api("GET", "/api/settings").then(function (r) {
    if (!ST) return;
    if (!r.ok) { ST.err = errMsg(r); renderSettings(); return; }
    ST.err = null; ST.data = r.json;
    if (resetForm || !ST.form) { ST.form = formOf(r.json); ST.base = formOf(r.json); ST.pct = String(Math.round(r.json.fiveHourShare * 100)); }
    renderSettings();
    if (focus) { var t = $("set-title"); if (t) t.focus(); }
  }, function () { if (ST) { ST.err = "MasterPortfolio에 연결할 수 없습니다. 프로그램을 닫았다면 다시 실행하세요."; renderSettings(); } });
}
function setDirty() { return !!(ST && ST.form && (Object.keys(settingsDiff(ST.form, ST.base)).length || pctToShare(ST.pct) !== ST.base.fiveHourShare)); }
function closeSettings(force) {
  if (!ST) return;
  if (!force && setDirty()) { ST.leave = true; renderSettings(); var k = document.querySelector('[data-k="set:stay"]'); if (k) k.focus(); return; }
  ST = null; S.settings = false;
  clear($("settings")); $("settings").hidden = true; $("app").inert = false; $("topnav").inert = false;
  var b = document.querySelector('[data-k="settings"]');
  if (b && b.offsetParent) b.focus(); else if ($("q")) $("q").focus();
}
function settingsEsc(ev) {
  var t = ev.target;
  if (editable(t)) { t.blur(); return; }
  ev.preventDefault();
  if (ST && ST.confirm) { ST.confirm = null; renderSettings(); }
  else if (ST && ST.leave) { ST.leave = false; renderSettings(); }
  else closeSettings(false);
}
function setAddPath(p) {
  if (!ST) return;
  var s = stripQuotes(p);
  if (!s) return;
  var k = folderKey(s);
  if (ST.form.scanFolders.some(function (f) { return folderKey(f) === k; })) { toast("이미 목록에 있는 폴더입니다"); return; }
  ST.form.scanFolders.unshift(s); ST.pathIn = ""; ST.errs = [];
  renderSettings();
}
function setAddUrl(u) {
  if (!ST) return;
  var s = cleanUrlInput(u);
  if (!s) return;
  if (!/^https?:\/\/\S+$/i.test(s)) { ST.errs = ["올바른 웹 주소(https://...)를 입력하세요"]; renderSettings(); return; }
  if (ST.form.scanUrls.indexOf(s) >= 0) { toast("이미 목록에 있는 링크입니다"); return; }
  ST.form.scanUrls.unshift(s); ST.urlIn = ""; ST.errs = [];
  previewWebUrl(ST, s, renderSettings);
}
function saveSettings() {
  if (!ST || !ST.form || ST.saving) return;
  var share = pctToShare(ST.pct);
  if (share === null) { ST.errs = ["예산 비율은 5~100 사이 숫자로 입력하세요"]; renderSettings(); return; }
  ST.form.fiveHourShare = share;
  var body = settingsDiff(ST.form, ST.base);
  if (!Object.keys(body).length) { toast("바뀐 내용이 없습니다"); return; }
  if (body.scanFolders && !body.scanFolders.length && !(ST.form.scanUrls && ST.form.scanUrls.length)) { ST.errs = ["스캔할 폴더를 하나 이상 남겨 두세요"]; renderSettings(); return; }
  ST.saving = true; ST.errs = []; renderSettings();
  api("POST", "/api/settings", body).then(function (r) {
    if (!ST) return;
    ST.saving = false;
    if (r.ok) {
      toast(body.scanUrls && body.scanUrls.length ? "블로그 링크를 저장했습니다 · [한 번에 정리] 또는 [새 자료 스캔]을 누르면 RSS 글을 가져와 Record로 만듭니다" : "설정을 저장했습니다");
      ST.leave = false;
      fetchSettings(true, false);
      if (body.agent) { S.agentName = body.agent; fetchAgent(true); }
      return;
    }
    ST.errs = r.json && r.json.errors && r.json.errors.length ? r.json.errors : [errMsg(r)];
    renderSettings();
  }, function () { if (ST) { ST.saving = false; netErr(); renderSettings(); } });
}
function showSuggest() {
  if (!ST || !ST.data || ST.suggBusy) return;
  ST.suggBusy = true; renderSettings();
  api("GET", "/api/setup/suggest?university=" + encodeURIComponent(ST.data.university || "")).then(function (r) {
    if (!ST) return;
    ST.suggBusy = false;
    if (r.ok) ST.sugg = r.json.folders || []; else toast(errMsg(r), "err");
    renderSettings();
  }, function () { if (ST) { ST.suggBusy = false; netErr(); renderSettings(); } });
}
function resetScope(path) {
  api("POST", "/api/settings/scope-reset", { path: path }).then(function (r) {
    if (!ST) return;
    ST.confirm = null;
    if (r.ok) { toast(r.json.removed ? "판단 " + r.json.removed + "개를 지웠습니다 · 다음 스캔에서 다시 판단합니다" : "지울 판단이 없습니다"); fetchSettings(false, false); }
    else { toast(errMsg(r), "err"); renderSettings(); }
    var q = document.querySelector('[data-k="set:scopeq"]'); if (q) q.focus();
  }, netErr);
}

function renderSettings() {
  if (!ST) return;
  keepFocus(function () {
    var O = clear($("settings"));
    var dirty = setDirty();
    var head = el("div", { class: "ov-head" }, [
      el("h1", { id: "set-title", tabindex: "-1", text: "설정" }),
      dirty ? el("span", { class: "dirty", text: "저장하지 않은 변경 있음" }) : null,
      el("span", { class: "grow" }),
      el("button", { type: "button", class: "btn primary", "data-k": "set:save", disabled: !ST.form || ST.saving || busy(), title: busy() ? "작업 실행 중에는 저장할 수 없습니다" : null,
        onclick: saveSettings, text: ST.saving ? "저장 중…" : "저장" }),
      el("button", { type: "button", class: "icon-btn", "data-k": "set:close", "aria-label": "설정 닫기 (Esc)", title: "닫기 (Esc)", onclick: function () { closeSettings(false); }, text: "×" }),
      ST.leave ? el("div", { class: "warn", role: "alert" }, [
        el("p", { text: "저장하지 않은 변경이 있습니다. 버리고 닫을까요?" }),
        el("button", { type: "button", class: "btn sm", "data-k": "set:stay", onclick: function () { ST.leave = false; renderSettings(); }, text: "계속 편집" }),
        el("button", { type: "button", class: "btn sm", "data-k": "set:discard", onclick: function () { closeSettings(true); }, text: "버리고 닫기" })
      ]) : null,
      busy() ? el("p", { class: "lead small", style: "flex-basis:100%;margin:0", text: "작업 실행 중에는 설정을 저장할 수 없습니다. 끝난 뒤 저장하세요." }) : null
    ]);
    var inner = el("div", { class: "ov-in" }, [head]);
    O.appendChild(inner);
    if (ST.errs.length) inner.appendChild(errList(ST.errs));
    if (!ST.data) {
      inner.appendChild(el("div", { class: "card" }, ST.err ? [el("p", { text: ST.err }), el("button", { type: "button", class: "btn", onclick: function () { fetchSettings(true, true); }, text: "다시 시도" })]
        : [el("p", { class: "muted", text: "불러오는 중…" })]));
      return;
    }
    [setQuestions(), setAgent(), setFolders(), setUrls(), setPlan(), setKeywords(), setScope(), setCloud(), setOutput(), setCheck()].forEach(function (c) { if (c) inner.appendChild(c); });
    if (ST.focusQ) { ST.focusQ = false; setTimeout(function () { var h = $("set-h-q"); if (h) { h.scrollIntoView({ block: "start" }); var b = document.querySelector('[data-k^="set:qa:"]'); if (b) b.focus({ preventScroll: true }); } }, 0); }
  });
}
/** 화면 스캔에서 남긴 폴더 범위 질문(5.5): 답하면 사용자 판단으로 저장된다 */
function setQuestions() {
  var qs = ST.data.questions || [];
  if (!qs.length) return null;
  var answer = function (q, decision) {
    api("POST", "/api/scope-answer", { path: q.path, decision: decision }).then(function (r) {
      if (!ST) return;
      if (!r.ok) { toast(errMsg(r), "err"); return; }
      S.scopeQuestions = r.json.left;
      toast((decision === "include" ? "포함" : "제외") + "으로 저장했습니다" + (decision === "exclude" ? " · 하위 폴더도 다음 스캔부터 제외됩니다" : ""));
      fetchSettings(false, false); renderHints();
    }, netErr);
  };
  return card("set-h-q", "확인이 필요한 폴더 " + qs.length + "개", "스캔 중에 판단이 애매했던 폴더입니다. 답하기 전까지는 포함해서 스캔합니다.",
    [el("ul", { class: "qlist" }, qs.map(function (q) {
      var exts = Object.keys(q.extCounts || {}).sort(function (a, b) { return q.extCounts[b] - q.extCounts[a]; }).map(function (e) { return e + " " + q.extCounts[e]; }).join(", ");
      return el("li", { class: "q-item" }, [
        el("p", { class: "mono", style: "margin:0", text: q.path }),
        el("p", { class: "lead small", style: "margin:2px 0 0", text: "파일 " + q.fileCount + "개" + (exts ? " (" + exts + ")" : "") + (q.samples && q.samples.length ? " · 예: " + q.samples.join(", ") : "") }),
        el("p", { style: "margin:6px 0", text: q.q }),
        el("div", { class: "inline" }, [
          el("button", { type: "button", class: "btn sm", "data-k": "set:qa:" + q.path, disabled: busy(), onclick: function () { answer(q, "include"); }, text: "포함" }),
          el("button", { type: "button", class: "btn sm", "data-k": "set:qe:" + q.path, disabled: busy(), onclick: function () { answer(q, "exclude"); }, text: "제외 (하위 폴더 포함)" })
        ])
      ]);
    }))]);
}
function card(id, title, lead, kids) {
  return el("section", { class: "card", "aria-labelledby": id }, [el("h2", { id: id, text: title }), lead ? el("p", { class: "lead small", text: lead }) : null].concat(kids));
}
function setFolders() {
  var f = ST.form;
  var kids = [
    f.scanFolders.length ? el("ul", { class: "cklist" }, f.scanFolders.map(function (p, i) {
      return el("li", { class: "frow" }, [el("span", { class: "ck-l mono", text: p }),
        el("button", { type: "button", class: "btn sm", "data-k": "set:rm:" + p, "aria-label": p + " 제거", onclick: function () { f.scanFolders.splice(i, 1); renderSettings(); }, text: "제거" })]);
    })) : el("p", { class: "lead", text: "스캔 폴더가 없습니다. 아래에서 추가하세요." }),
    el("div", { class: "inline", style: "margin-top:10px" }, [
      el("button", { type: "button", class: "btn", "data-k": "set:pick", disabled: !!ST.picking, onclick: function () {
        pickFolder(ST, "folders", "", "스캔할 폴더 선택", setAddPath, renderSettings); }, text: "폴더 선택…" }),
      inp("set:path", ST.pathIn, function (v) { ST.pathIn = v; }, { placeholder: "또는 경로 입력", "aria-label": "폴더 경로 입력", onkeydown: onEnter(function () { setAddPath(ST.pathIn); }) }),
      el("button", { type: "button", class: "btn", "data-k": "set:padd", onclick: function () { setAddPath(ST.pathIn); }, text: "추가" }),
      el("button", { type: "button", class: "btn ghost", "data-k": "set:sugg", disabled: ST.suggBusy, onclick: showSuggest, text: ST.suggBusy ? "찾는 중…" : "제안 보기" })
    ]),
    pickNote(ST, "folders")
  ];
  if (ST.sugg) {
    var rest = newSuggestions(ST.sugg, f.scanFolders);
    kids.push(el("h3", { class: "sub-h", text: "제안 (아직 목록에 없는 폴더)" }));
    kids.push(rest.length ? el("ul", { class: "cklist" }, rest.map(function (s) {
      return el("li", { class: "frow" }, [el("span", { class: "ck-t", style: "flex:1" }, [el("span", { class: "ck-l", text: s.label }), s.label !== s.path ? el("span", { class: "ck-s", text: s.path }) : null]),
        el("button", { type: "button", class: "btn sm", "data-k": "set:sa:" + s.path, onclick: function () { setAddPath(s.path); }, text: "추가" })]);
    })) : el("p", { class: "lead small", text: "새로 제안할 폴더가 없습니다." }));
  }
  return card("set-h-f", "스캔 폴더", "이 폴더들 안에서 새 자료를 찾습니다. 바꾼 뒤 [저장]을 누르세요.", kids);
}
function setUrls() {
  var f = ST.form, urls = f.scanUrls || [];
  var kids = [
    urls.length ? el("ul", { class: "cklist" }, urls.map(function (u, i) {
      return el("li", { class: "frow" }, [el("span", { class: "ck-t", style: "flex:1" }, [el("span", { class: "ck-l mono", text: u }), urlPreviewLine(ST, u)]),
        el("button", { type: "button", class: "btn sm", "data-k": "set:urm:" + i, onclick: function () { f.scanUrls.splice(i, 1); renderSettings(); }, text: "제거" })]);
    })) : el("p", { class: "lead small", text: "등록된 블로그·링크가 없습니다." }),
    el("div", { class: "inline", style: "margin-top:10px" }, [
      inp("set:url", ST.urlIn, function (v) { ST.urlIn = v; }, { placeholder: "예: https://computudy-note.is-a.dev (블로그 홈 또는 글 URL)", "aria-label": "블로그 또는 웹 링크 입력", onkeydown: onEnter(function () { setAddUrl(ST.urlIn); }) }),
      el("button", { type: "button", class: "btn", "data-k": "set:uadd", onclick: function () { setAddUrl(ST.urlIn); }, text: "추가" })
    ])
  ];
  return card("set-h-u", "개인 블로그 · 웹 링크 (선택)", "블로그 주소(RSS/홈)나 개별 글 URL을 추가해 [저장]하면 [새 자료 스캔] 시 함께 수집해 경험으로 묶습니다.", kids);
}
function saveGeminiKeySet() {
  if (!ST || ST.geminiSaving) return;
  var key = String(ST.geminiKey || "").trim();
  if (!key) { toast("Gemini API 키를 입력하세요", "err"); return; }
  ST.geminiSaving = true; renderSettings();
  api("POST", "/api/gemini-key", { apiKey: key }).then(function (r) {
    if (!ST) return;
    ST.geminiSaving = false;
    if (!r.ok) { toast(errMsg(r), "err"); renderSettings(); return; }
    ST.geminiKey = "";
    toast("Gemini API 키를 저장했습니다");
    fetchSettings(false, false);
    if (ST.form && ST.form.agent === "gemini") fetchAgent(true);
  }, function () { if (ST) { ST.geminiSaving = false; netErr(); renderSettings(); } });
}
function setAgent() {
  var f = ST.form, ag = f.agent || "claude";
  var kids = [
    el("fieldset", { class: "plans" }, [el("legend", { text: "에이전트 선택 (바꾼 뒤 오른쪽 위 [저장]을 누르세요)" })].concat(AGENTS.map(function (a) {
      return el("label", { class: "plan" }, [
        el("input", { type: "radio", name: "set-agent", "data-k": "set:agent:" + a[0], checked: ag === a[0], onchange: function () { f.agent = a[0]; renderSettings(); } }),
        el("span", {}, [el("b", { text: a[1] }), el("small", { text: a[2] })])
      ]);
    })))
  ];
  if (ag === "codex") {
    kids.push(el("h3", { class: "sub-h", text: "Codex 모델 (선택)" }));
    kids.push(inp("set:codexm", f.codexModel || "", function (v) { f.codexModel = v; }, { placeholder: "기본 모델 사용 (예: gpt-5.3-codex)", "aria-label": "Codex 모델", onchange: function () { renderSettings(); } }));
  }
  if (ag === "gemini") {
    kids.push(el("h3", { class: "sub-h", text: "Gemini API 키 (" + (ST.data.hasGeminiKey ? "저장됨" : "미설정") + ")" }));
    kids.push(el("div", { class: "inline" }, [
      inp("set:gemkey", ST.geminiKey, function (v) { ST.geminiKey = v; }, { type: "password", placeholder: ST.data.hasGeminiKey ? "새 키를 입력해 교체 (비워 두면 유지)" : "AIza... API 키 입력", "aria-label": "Gemini API 키", onkeydown: onEnter(saveGeminiKeySet) }),
      el("button", { type: "button", class: "btn sm primary", "data-k": "set:gemsave", disabled: ST.geminiSaving || busy(), onclick: saveGeminiKeySet, text: ST.geminiSaving ? "저장 중…" : "API 키 저장" })
    ]));
    kids.push(el("p", { class: "lead small", style: "margin:6px 0 0", text: "키는 ~/.masterportfolio/gemini-key 에만 저장됩니다. (gemini-2.5-flash / gemini-2.5-pro 사용)" }));
  }
  return card("set-h-a", "AI 에이전트", "Claude Code · Codex · Gemini API 중 사용할 백엔드를 고릅니다.", kids);
}
function setPlan() {
  var f = ST.form;
  var num, range;
  var sync = function (v, from) {
    ST.pct = v;
    var s = pctToShare(v);
    if (s !== null) { f.fiveHourShare = s; if (from !== range) range.value = String(Math.round(s * 100)); }
    if (from !== num) num.value = v;
  };
  range = el("input", { type: "range", min: "5", max: "100", step: "1", value: String(Math.round(f.fiveHourShare * 100)), "data-k": "set:range", "aria-label": "예산 비율 (%)",
    oninput: function (ev) { sync(ev.target.value, range); }, onchange: function () { renderSettings(); } });
  num = el("input", { type: "number", class: "inp", min: "5", max: "100", step: "1", value: ST.pct, "data-k": "set:pct", "aria-label": "예산 비율 (%) 숫자 입력",
    oninput: function (ev) { sync(ev.target.value, num); }, onchange: function () { renderSettings(); } });
  return card("set-h-p", "요금제와 사용량", "사용량 예산을 기준(1배)으로 환산합니다.", [
    el("fieldset", { class: "plans" }, [el("legend", { text: "구독 요금제 (또는 API 사용량 한도 배율)" })].concat(PLANS.map(function (p) {
      return el("label", { class: "plan" }, [
        el("input", { type: "radio", name: "set-plan", "data-k": "set:plan:" + p[0], checked: f.planScale === p[0], onchange: function () { f.planScale = p[0]; renderSettings(); } }),
        el("span", {}, [el("b", { text: p[1] }), el("small", { text: PLAN_HELP[p[0]] })])
      ]);
    }))),
    el("h3", { class: "sub-h", text: "예산 비율 (5~100%, 1배 기준)" }),
    el("p", { class: "lead small", style: "margin:0", text: "5시간 사용량 가운데 이 도구가 쓸 몫입니다. 낮출수록 다른 AI 작업에 여유가 남습니다." }),
    el("div", { class: "share" }, [range, num, el("span", { text: "%" })])
  ]);
}
function setKeywords() {
  return card("set-h-k", "대학 검색 이름", ST.data.university ? "대학: " + ST.data.university + " · 쉼표로 구분합니다." : "쉼표로 구분합니다.", [
    inp("set:kw", ST.form.keywords, function (v) { ST.form.keywords = v; }, { "aria-label": "대학 검색 이름 (쉼표 구분)", placeholder: "예: 연세대, 연세대학교, Yonsei", onchange: function () { renderSettings(); },
      onkeydown: onEnter(saveSettings) })
  ]);
}
function scopeResults() {
  var all = ST.data.scope || [];
  var rows = filterScope(all, ST.scopeQ);
  var tb = el("tbody");
  rows.forEach(function (r) {
    tb.appendChild(el("tr", {}, [
      el("td", { class: "path", text: r.path }),
      el("td", { class: "nw dec-" + r.decision, text: SCOPE_LABEL[r.decision] || r.decision }),
      el("td", { class: "nw", text: SCOPE_LABEL[r.by] || r.by }),
      el("td", { class: "nw muted", text: String(r.at || "").slice(0, 10) }),
      el("td", { class: "nw act" }, [el("button", { type: "button", class: "btn sm", "data-k": "set:rs:" + r.path, "aria-label": r.path + " 판단 초기화", disabled: busy(),
        onclick: function () { ST.confirm = r.path; renderSettings(); var c = document.querySelector('[data-k="set:rsno"]'); if (c) c.focus(); }, text: "초기화" })])
    ]));
    if (ST.confirm === r.path) tb.appendChild(el("tr", { class: "cf" }, [el("td", { colspan: "5" }, [el("div", { class: "cf-in", role: "alert" }, [
      el("p", { text: "이 경로와 하위 폴더의 판단을 지웁니다. 다음 스캔에서 다시 판단합니다." }),
      el("button", { type: "button", class: "btn sm", "data-k": "set:rsno", onclick: function () { ST.confirm = null; renderSettings(); }, text: "취소" }),
      el("button", { type: "button", class: "btn sm danger", "data-k": "set:rsyes", onclick: function () { resetScope(r.path); }, text: "초기화" })
    ])])]));
  });
  return {
    count: rows.length + "개" + (rows.length !== all.length ? " / 전체 " + all.length : ""),
    body: rows.length ? el("table", { class: "tbl" }, [
      el("thead", {}, [el("tr", {}, [el("th", { text: "경로" }), el("th", { text: "판단" }), el("th", { text: "판단 주체" }), el("th", { text: "날짜" }), el("th", {}, [el("span", { class: "sr", text: "초기화" })])])]),
      tb
    ]) : el("p", { class: "lead small", text: "찾는 판단이 없습니다." })
  };
}
function setScope() {
  var all = ST.data.scope || [];
  var kids = [];
  if (!all.length) kids.push(el("p", { class: "lead", style: "margin:0", text: "아직 판단한 폴더가 없습니다. 첫 스캔에서 자동으로 정리합니다." }));
  else {
    var res = scopeResults();
    var count = el("span", { class: "muted small", "aria-live": "polite", text: res.count });
    var box = el("div", {}, [res.body]);
    // 검색칸은 다시 만들지 않는다(한글 입력 조합이 끊기지 않게): 개수와 표만 바꾼다
    kids.push(el("div", { class: "tbl-tools" }, [
      inp("set:scopeq", ST.scopeQ, function (v) {
        ST.scopeQ = v; ST.confirm = null;
        var r2 = scopeResults(); count.textContent = r2.count; clear(box).appendChild(r2.body);
      }, { type: "search", placeholder: "경로·포함·제외·LLM·사용자로 찾기", "aria-label": "폴더 범위 판단 찾기" }),
      count
    ]));
    kids.push(box);
  }
  return card("set-h-s", "폴더 범위 판단", "스캔할 때 폴더마다 포함·제외를 정해 둔 기록입니다. 초기화하면 그 경로와 하위 판단이 지워지고 다음 스캔에서 다시 판단합니다.", kids);
}
function setCloud() {
  var c = S.cloud;
  if (!c) return card("set-h-cloud", "클라우드 동기화 · AI JD 챗봇 (선택)", "AWS 계정이나 로그인 없이 사용할 수 있는 선택 확장 기능입니다.", [
    el("p", { class: "lead small", style: "margin:0", text: "상태를 불러오는 중…" })
  ]);
  if (!ST.cloudUrl && c.apiBaseUrl) ST.cloudUrl = c.apiBaseUrl;
  if (!ST.cloudUser && c.userId) ST.cloudUser = c.userId;
  var saveAddon = function (patch, msg) {
    if (!ST || ST.cloudSaving || busy()) return;
    ST.cloudSaving = true; renderSettings();
    updateCloudAddon(patch, function (ok) {
      if (!ST) return;
      ST.cloudSaving = false;
      if (ok && S.cloud) {
        ST.cloudUrl = S.cloud.apiBaseUrl || "";
        ST.cloudUser = S.cloud.userId || "";
        ST.cloudApiKey = "";
        ST.cloudEncKey = "";
        if (msg) toast(msg);
      }
      renderSettings();
    });
  };
  return card("set-h-cloud", "클라우드 동기화 · AI JD 챗봇 (선택)",
    "로그인이나 AWS 계정 없이 기본 서버를 통해 S3 백업 및 Bedrock JD 챗봇을 켤 수 있습니다. 꺼 두면 100% 로컬에서만 동작합니다.",
    [
      el("label", { class: "ck", style: "margin-bottom:10px" }, [
        el("input", { type: "checkbox", "data-k": "set:cloud:on", checked: !!c.enabled, disabled: ST.cloudSaving || busy(),
          onchange: function (ev) { saveAddon({ enabled: ev.target.checked }, ev.target.checked ? "클라우드 · JD 챗봇 기능을 켰습니다" : "클라우드 · JD 챗봇 기능을 껐습니다"); } }),
        el("span", { class: "ck-t" }, [
          el("span", { class: "ck-l", text: c.enabled ? "켜짐 (마스터 S3 동기화 · JD 챗봇 활성화)" : "꺼짐 (100% 로컬 전용)" }),
          el("span", { class: "ck-s", text: "켜면 PC별 자동 생성 익명 ID로 S3 경로(users/<id>/master-record.json)를 분리해 사용합니다." })
        ])
      ]),
      el("div", { class: "inline", style: "margin-top:8px" }, [
        el("span", { class: "muted small", text: "익명 사용자 ID:" }),
        inp("set:cloud:user", ST.cloudUser, function (v) { ST.cloudUser = v; }, { style: "max-width:240px", "aria-label": "익명 사용자 ID" }),
        el("button", { type: "button", class: "btn sm", "data-k": "set:cloud:regen", disabled: ST.cloudSaving || busy(),
          onclick: function () { saveAddon({ regenerateUserId: true }, "새 익명 사용자 ID를 발급했습니다"); }, text: "새 ID 발급" })
      ]),
      el("details", { style: "margin-top:10px" }, [
        el("summary", { class: "muted small", style: "cursor:pointer", text: "고급 연결 설정 (직접 배포한 API 주소·키 지정)" }),
        el("div", { style: "margin-top:8px;display:grid;gap:8px" }, [
          inp("set:cloud:url", ST.cloudUrl, function (v) { ST.cloudUrl = v; }, { placeholder: "API Gateway URL", "aria-label": "API Gateway URL" }),
          inp("set:cloud:key", ST.cloudApiKey, function (v) { ST.cloudApiKey = v; }, { type: "password", placeholder: c.hasApiKey ? "API 키 설정됨 (비워 두면 유지)" : "선택 API 키 (비우면 인증 없이 호출)", "aria-label": "API 키" }),
          inp("set:cloud:enc", ST.cloudEncKey, function (v) { ST.cloudEncKey = v; }, { type: "password", placeholder: c.hasEncryptionKey ? "AES 암호화 키 설정됨 (비워 두면 유지)" : "선택 AES-256 암호화 키", "aria-label": "암호화 키" }),
          el("div", { class: "inline" }, [
            el("button", { type: "button", class: "btn sm primary", "data-k": "set:cloud:save", disabled: ST.cloudSaving || busy(), onclick: function () {
              var patch = { apiBaseUrl: ST.cloudUrl, userId: ST.cloudUser };
              if (ST.cloudApiKey) patch.apiKey = ST.cloudApiKey;
              if (ST.cloudEncKey) patch.encryptionKey = ST.cloudEncKey;
              saveAddon(patch, "연결 설정을 저장했습니다");
            }, text: "연결 설정 저장" })
          ])
        ])
      ])
    ]);
}
function setOutput() {
  return card("set-h-o", "결과 폴더", null, [el("p", { class: "mono", style: "margin:0", text: ST.data.output }),
    el("p", { class: "lead small", style: "margin:6px 0 0", text: "결과 폴더는 여기서 바꿀 수 없습니다. 바꾸려면 터미널에서 mp init을 실행하세요." })]);
}
function setCheck() {
  return card("set-h-c", "환경 점검", "Node·결과 폴더 쓰기·스캔 폴더 읽기·선택한 AI 에이전트 연결을 확인합니다.", [
    el("button", { type: "button", class: "btn", "data-k": "set:check", disabled: ST.checking, onclick: function () { runCheck(ST, renderSettings); }, text: ST.checks ? "다시 점검" : "환경 점검" })
  ].concat(checkList(ST)));
}
`;
