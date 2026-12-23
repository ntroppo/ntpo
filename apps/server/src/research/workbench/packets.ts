import {
  redact,
  parseResponse,
  type PacketPreview,
} from "../../../../../packages/research-workbench-core/src/handoff.ts";
import {
  effectivePairs,
  type Workspace,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { labels } from "../../../../../packages/research-workbench-core/src/index.ts";
import type { Locator } from "../../../../../packages/research-workbench-core/src/locators.ts";
import { shareParts, find } from "./review.ts";
import { hash, sha } from "./importWorker.ts";
function location(l: Locator) {
  if (l.kind === "json_pointer") return l.path || "전체";
  if (l.kind === "markdown_span") return l.line + "행";
  if (l.kind === "image_region") return "이미지 영역";
  return (
    l.record +
    (l.endRecord && l.endRecord !== l.record ? "~" + l.endRecord : "") +
    "행 " +
    l.column +
    "열"
  );
}
export function packetPreview(state: Workspace, input: Record<string, unknown>): PacketPreview {
  const { q, c, v, evidence, hidden } = shareParts(state, input);
  if (q.resolution || q.version !== v.id || !Array.isArray(input.refs))
    throw Error("INVALID_PACKET");
  const selected = new Set(input.refs);
  const entries = evidence.filter((e) => selected.has(e.id));
  if (entries.length !== selected.size) throw Error("CROSS_PROJECT_REF");
  const values = [...hidden].sort((a, b) => b.length - a.length);
  const flags = new Set<string>();
  function clean(s: string) {
    const out = redact(s, values);
    for (const f of out.flags) flags.add(f);
    return out.body;
  }
  const status = {
    match: "일치",
    intentional_diff: "의도한 차이",
    unrecorded: "미기록",
    mismatch: "불일치",
  };
  const content = {
    projectId: state.project.id,
    versionId: v.id,
    versionHash: v.hash,
    questionId: q.id,
    claimId: c.id,
    round: (state.project.sample ? "예제 · " : "") + "v" + v.seq,
    claim: clean(c.text),
    quote: clean(c.quote),
    question: clean(q.body),
    excerpts: entries.map(
      (e) => clean(e.file) + " · " + clean(location(e.locator)) + "\n" + clean(e.excerpt),
    ),
    checks: effectivePairs(state.comparisons, c.id).flatMap(({ pair }, idx) =>
      pair.checks.map((x) => [
        String(idx + 1),
        clean(labels[x.key] ?? x.key),
        clean(x.a),
        clean(x.b),
        status[x.state as keyof typeof status] ?? "확인 필요",
      ]),
    ),
  };
  if (JSON.stringify(content).length > 512000) throw Error("EXCERPT_LIMIT");
  return { content, hash: hash(content), flags: [...flags] };
}
export function validatedReply(state: Workspace, raw: unknown) {
  const x = parseResponse(raw);
  if (x.projectId !== state.project.id || state.project.archived) throw Error("CROSS_PROJECT_REF");
  const record = find(state.handoffs, x.packetId);
  const q = find(state.questions, x.questionId);
  const v = find(state.versions, x.versionId);
  if (
    !record.packet ||
    q.resolution ||
    q.version !== v.id ||
    q.claim !== x.claimId ||
    v.hash !== x.versionHash ||
    record.question !== q.id ||
    record.version !== v.id ||
    record.hash !== x.hash
  )
    throw Error("INVALID_PACKET");
  const author = x.author.trim(),
    body = x.body.trim();
  const id = hash([x.packetId, x.kind, author, body]);
  if (state.replies.some((r) => r.id === id)) throw Error("DUPLICATE_REPLY");
  return { id, author, body, kind: x.kind, question: q.id, version: v.id };
}
const script = String.raw`
const el=id=>document.getElementById(id);
const {packetId,hash,content}=JSON.parse(el("packet").textContent);
function reply(){
 const {projectId,versionId,versionHash,questionId,claimId}=content;
 const body=el("body").value.trim(),author=el("author").value.trim();
 if(!author||!body){el("info").textContent="이름과 의견을 입력하세요.";return;}
 return JSON.stringify({schemaVersion:1,packetId,hash,projectId,versionId,versionHash,questionId,claimId,author,body,kind:el("kind").value});
}
el("copy").onclick=async()=>{
 const value=reply(); if(!value)return;
 try{await navigator.clipboard.writeText(value);el("info").textContent="응답을 복사했습니다.";}
 catch{el("json").hidden=false;el("json").value=value;el("json").select();el("info").textContent="선택한 응답을 직접 복사하세요.";}
};
el("save").onclick=()=>{
 const value=reply(); if(!value)return;
 const a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([value],{type:"application/json"}));
 a.download="review-"+packetId.slice(0,8)+".ntpo-reply.json";
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
 el("info").textContent="저장한 파일을 요청자에게 전달하세요.";
};
document.oninput=()=>{el("json").hidden=true;el("info").textContent=""};
`;
const escapeText = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function packetHtml(preview: PacketPreview, packetId: string) {
  const c = preview.content;
  const integrity = Buffer.from(sha(script), "hex").toString("base64");
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${integrity}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<title>ntpo · 검토 요청</title>
<style>
html{color-scheme:light dark;--paper:#fff;--ink:#111;--quiet:#555;--rule:#ccc;--well:#f6f6f6}
@media screen and (prefers-color-scheme:dark){html{--paper:#111;--ink:#f5f5f5;--quiet:#bbb;--rule:#444;--well:#171717}}
body{max-width:46rem;margin:5vh auto;padding:0 1.4rem;background:var(--paper);color:var(--ink);font:16px/1.7 system-ui,sans-serif;overflow-wrap:anywhere;word-break:keep-all}
small,footer,#info{color:var(--quiet);font-size:.82rem}a{color:inherit;text-underline-offset:.22em}
h1{font-size:1.6rem;line-height:1.4;letter-spacing:-.03em}h2{font-size:1rem;margin:2rem 0 .6rem;border-top:1px solid var(--rule);padding-top:.9rem}
blockquote,pre{margin:.6rem 0;padding:.3rem 1rem;border-left:2px solid var(--ink);white-space:pre-wrap;font:inherit}
table{width:100%;font-size:.88rem;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{border-bottom:1px solid var(--rule);text-align:left;padding:.4rem}thead{background:var(--well)}tr.warn td:last-child{font-weight:700;text-decoration:underline}
textarea,input,select,button{background:var(--well);color:inherit;border:1px solid var(--rule);border-radius:4px;padding:.4rem .6rem;font:inherit;box-sizing:border-box;max-width:100%}
textarea{width:100%;margin:.8rem 0}button{cursor:pointer}#save{background:var(--ink);color:var(--paper)}
footer{margin:2rem 0;padding-top:.8rem;border-top:1px solid var(--rule)}footer span{display:block;font-size:.75rem}
@media print{html{color-scheme:light}body{margin:0;padding:0;font-size:11pt}a,section,#info{display:none}tr,blockquote,pre,footer{break-inside:avoid}h1,h2{break-after:avoid}thead{display:table-header-group}footer{color:#111}}
</style>
<body><small>ntpo　/　검토 요청　·　${escapeText(c.round)}</small>
<h1>${escapeText(c.claim)}</h1>${c.claim.trim() === c.quote.trim() ? "" : "<blockquote>" + escapeText(c.quote) + "</blockquote>"}
<p>${escapeText(c.question)}　<a href="#body">의견 작성 ↓</a></p>
${c.checks.length ? "<h2>조건 비교</h2><table><thead><tr><th>쌍</th><th>조건</th><th>기준</th><th>후보</th><th>결과</th></tr></thead><tbody>" + c.checks.map((row) => '<tr class="' + (["불일치", "미기록"].includes(row[4] ?? "") ? "warn" : "") + '">' + row.map((cell) => "<td>" + escapeText(cell || "미기록") + "</td>").join("") + "</tr>").join("") + "</tbody></table>" : ""}
${c.excerpts.length ? "<h2>선택한 근거</h2>" + c.excerpts.map((x) => "<pre>" + escapeText(x) + "</pre>").join("") : ""}
<section><h2>검토 의견</h2>
<label>이름 <input id="author" maxlength="80" value="동료"></label>
<label>의견 <select id="kind"><option value="question">추가 질문</option><option value="counter">반론</option><option value="agree">동의</option></select></label>
<textarea aria-label="답변" id="body" rows="3" maxlength="5000" placeholder="판단의 근거를 짧게 적어 주세요."></textarea>
<button id="copy">응답 복사</button> <button id="save">응답 파일 저장</button>
<p id="info" role="status">자동으로 전송되지 않습니다. 응답을 요청자에게 직접 전달하세요.</p>
<textarea hidden readonly aria-label="응답 코드" id="json"></textarea>
</section><footer><span>버전 SHA-256　${escapeText(c.versionHash)}</span>Prepared with NTPO</footer>
<script type="application/json" id="packet">${JSON.stringify({ packetId, ...preview }).replaceAll("<", "\\u003c")}</script><script>${script}</script></body></html>`;
}
