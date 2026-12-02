const safeJson = (v: unknown): string =>
  JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** Render self-contained standalone JD Chatbot HTML UI (uses textContent only, no XSS sinks). */
export function renderChatUi(token: string): string {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Amazon Bedrock JD 챗봇</title>
<style>
:root{--bg:#f5f7fb;--surface:#fff;--surface-2:#eef2f8;--ink:#111a2e;--ink-2:#4a5568;--line:#e2e8f0;--accent:#2f5fe8;--accent-ink:#fff;--accent-soft:#ebf0ff;--accent-soft-ink:#1d45c0;--danger:#c0262d}
@media (prefers-color-scheme:dark){:root{--bg:#0e1117;--surface:#161b24;--surface-2:#1e2634;--ink:#e8ecf2;--ink-2:#9aa5b5;--line:#273040;--accent:#86a6ff;--accent-ink:#0c1220;--accent-soft:#1d2945;--accent-soft-ink:#c1d0ff;--danger:#ff8f86}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14.5px/1.6 "Pretendard","Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif}
header{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:12px;padding:14px 24px;background:var(--surface);border-bottom:1px solid var(--line)}
header h1{margin:0;font-size:17px;font-weight:750}
.sub{font-size:12.5px;color:var(--ink-2)}
.grow{flex:1}
main{max-width:920px;margin:22px auto;padding:0 18px 40px;display:flex;flex-direction:column;gap:14px}
.log{display:flex;flex-direction:column;gap:10px;min-height:280px;max-height:60vh;overflow:auto;padding:16px;background:var(--surface);border:1px solid var(--line);border-radius:14px}
.msg{padding:12px 14px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere}
.msg.user{align-self:flex-end;max-width:82%;background:var(--accent-soft);color:var(--accent-soft-ink)}
.msg.assistant{align-self:stretch;background:var(--surface-2)}
.meta{margin-top:6px;font-size:11.5px;color:var(--ink-2)}
.form{display:flex;flex-direction:column;gap:8px;padding:14px;background:var(--surface);border:1px solid var(--line);border-radius:14px}
textarea,select{font:inherit;color:inherit;background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:8px 10px}
textarea{width:100%;min-height:90px;resize:vertical}
textarea:focus,select:focus{outline:2px solid var(--accent);outline-offset:1px}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.btn{font:inherit;padding:7px 13px;border-radius:8px;border:1px solid var(--line);background:var(--surface);color:var(--ink);cursor:pointer}
.btn.primary{background:var(--accent);color:var(--accent-ink);border-color:var(--accent);font-weight:600}
.btn:disabled{opacity:.5;cursor:not-allowed}
.err{margin:0;color:var(--danger);font-size:13px}
</style>
</head>
<body>
<header>
  <h1>Amazon Bedrock JD 챗봇</h1>
  <span class="sub" id="status">연결 확인 중…</span>
  <span class="grow"></span>
  <select id="mode" aria-label="모델 선택">
    <option value="fast">빠름 (Nova Lite / Haiku)</option>
    <option value="reasoning">정밀 추론 (Claude Sonnet)</option>
  </select>
  <button type="button" class="btn" id="reset">새 대화</button>
</header>
<main>
  <div class="log" id="log" aria-live="polite"></div>
  <div class="form">
    <input type="file" id="jdfile" accept=".txt,.md,text/plain,text/markdown" hidden>
    <textarea id="jd" placeholder="채용 공고(JD) 본문을 붙여넣거나 파일에서 불러오세요…"></textarea>
    <textarea id="q" style="min-height:56px" placeholder="추가 요청사항(선택) 또는 후속 질문을 입력하세요…"></textarea>
    <p class="err" id="err" hidden></p>
    <div class="row">
      <button type="button" class="btn" id="loadfile">JD 파일 불러오기</button>
      <span class="grow"></span>
      <button type="button" class="btn primary" id="send">JD 분석 요청</button>
    </div>
  </div>
</main>
<script>
(function(){
"use strict";
var TOKEN=${safeJson(token)};
var msgs=[],busy=false,configured=false;
var $=function(id){return document.getElementById(id);};
function render(){
  var log=$("log"); log.textContent="";
  if(!msgs.length){
    var p=document.createElement("p"); p.className="sub";
    p.textContent="S3 Master Record를 기반으로 핵심 요구 역량 추출, STAR 경험 매칭, 자소서 초안 및 압박 면접 질문을 생성합니다.";
    log.appendChild(p);
  } else {
    msgs.forEach(function(m){
      var box=document.createElement("div"); box.className="msg "+m.role;
      var body=document.createElement("div"); body.textContent=m.text; box.appendChild(body);
      if(m.role==="assistant"&&m.usage){
        var u=m.usage, meta=document.createElement("div"); meta.className="meta";
        meta.textContent=(m.model||"")+" · 입력 "+u.inputTokens+" · 출력 "+u.outputTokens+" · 캐시 쓰기 "+u.cacheWriteInputTokens+" · 캐시 적중 "+u.cacheReadInputTokens;
        box.appendChild(meta);
      }
      log.appendChild(box);
    });
    log.scrollTop=log.scrollHeight;
  }
  var first=!msgs.length;
  $("jd").hidden=!first; $("loadfile").hidden=!first;
  $("send").disabled=!configured||busy;
  $("send").textContent=busy?"분석 중…":(first?"JD 분석 요청":"질문 보내기");
  $("reset").disabled=busy||!msgs.length;
}
function call(method,path,body){
  var h={"x-jd-token":TOKEN};
  if(body!==undefined) h["content-type"]="application/json";
  return fetch(path,{method:method,headers:h,body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"})
    .then(function(r){return r.json().then(function(j){return{ok:r.ok,status:r.status,json:j};});});
}
call("GET","/api/status").then(function(r){
  if(r.ok&&r.json&&r.json.configured){
    configured=true;
    $("status").textContent="S3 사용자: "+r.json.userId+" · "+r.json.region;
  } else {
    $("status").textContent=".env 설정 필요 (MP_API_BASE_URL, MP_API_KEY, MP_USER_ID)";
  }
  render();
},function(){$("status").textContent="서버 연결 실패";});
$("loadfile").addEventListener("click",function(){$("jdfile").click();});
$("jdfile").addEventListener("change",function(){
  var f=this.files&&this.files[0]; if(!f)return;
  var rd=new FileReader(); rd.onload=function(){$("jd").value=String(rd.result||"");}; rd.readAsText(f,"utf-8");
});
$("reset").addEventListener("click",function(){msgs=[];$("err").hidden=true;render();});
$("send").addEventListener("click",function(){
  if(busy||!configured)return;
  var first=!msgs.length, jd=first?$("jd").value.trim():"", q=$("q").value.trim();
  if(first&&!jd&&!q){$("err").textContent="JD 또는 질문을 입력하세요.";$("err").hidden=false;return;}
  if(!first&&!q){$("err").textContent="후속 질문을 입력하세요.";$("err").hidden=false;return;}
  $("err").hidden=true; busy=true;
  var hist=msgs.map(function(m){return{role:m.role,text:m.text};});
  msgs.push({role:"user",text:[jd?"[채용 공고(JD)]\\n"+jd:"",q].filter(Boolean).join("\\n\\n")});
  if(first)$("jd").value=""; $("q").value="";
  render();
  call("POST","/api/chat",{jdText:jd||undefined,question:q||undefined,messages:hist,mode:$("mode").value}).then(function(r){
    busy=false;
    if(!r.ok){$("err").textContent=(r.json&&r.json.error)||("요청 실패 ("+r.status+")");$("err").hidden=false;render();return;}
    var d=r.json;
    msgs.push({role:"assistant",text:d.reply||"",model:d.model_id,usage:d.usage});
    render();
  },function(){busy=false;$("err").textContent="네트워크 오류";$("err").hidden=false;render();});
});
render();
})();
</script>
</body>
</html>`;
}
