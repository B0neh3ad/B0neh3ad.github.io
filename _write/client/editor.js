import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, placeholder, ViewPlugin, Decoration, MatchDecorator } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { syntaxTree, syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { tags as t } from "@lezer/highlight";
import { store } from "./store.js";
import { icon, h, toast } from "./ui.js";

const style = HighlightStyle.define([
  { tag: t.heading1, class: "md-h md-h1" }, { tag: t.heading2, class: "md-h md-h2" }, { tag: t.heading3, class: "md-h md-h3" },
  { tag: [t.heading4, t.heading5, t.heading6], class: "md-h md-h4" },
  { tag: t.strong, class: "md-strong" }, { tag: t.emphasis, class: "md-em" }, { tag: t.strikethrough, class: "md-del" },
  { tag: t.monospace, class: "md-code" }, { tag: t.link, class: "md-link" }, { tag: t.url, class: "md-url" },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName], class: "md-mark" },
]);

// 이미지 뒤의 {: width="50%"} 는 주소처럼 흐리게
const attrs = new MatchDecorator({ regexp: /(?<=\))\{:[^}\n]*\}/g, decoration: Decoration.mark({ class: "md-url" }) });
const dimAttrs = ViewPlugin.define((v) => ({ marks: attrs.createDeco(v), update(u) { this.marks = attrs.updateDeco(u, this.marks); } }), { decorations: (p) => p.marks });

/* ---------- 서식 명령 ---------- */
const wrap = (mark, end = mark) => (v) => {
  const { from, to } = v.state.selection.main, d = v.state.doc, text = d.sliceString(from, to);
  const on = from >= mark.length && d.sliceString(from - mark.length, from) === mark && d.sliceString(to, to + end.length) === end;
  v.dispatch(on
    ? { changes: [{ from: from - mark.length, to: from }, { from: to, to: to + end.length }], selection: { anchor: from - mark.length, head: to - mark.length } }
    : { changes: { from, to, insert: mark + text + end }, selection: { anchor: from + mark.length, head: to + mark.length }, userEvent: "input" });
  v.focus(); return true;
};
const linePrefix = (make, strip) => (v) => {
  const { from, to } = v.state.selection.main, d = v.state.doc, changes = [];
  const first = d.lineAt(from).number, last = d.lineAt(to).number;
  const lines = Array.from({ length: last - first + 1 }, (_, i) => d.line(first + i));
  const on = lines.every((l, i) => l.text.startsWith(make(i)));
  lines.forEach((l, i) => { const old = l.text.match(strip)[0]; changes.push({ from: l.from, to: l.from + old.length, insert: on ? "" : make(i) }); });
  const set = v.state.changes(changes);
  v.dispatch({ changes: set, selection: v.state.selection.map(set, 1), userEvent: "input" }); v.focus(); return true; // 1: 커서는 넣은 기호 뒤로
};
const ANY = /^(#{1,6} |> |[-*+] |\d+\. )?/;
const block = (before, after = "") => (v) => {
  const { from, to } = v.state.selection.main, d = v.state.doc, text = d.sliceString(from, to);
  const pre = from > d.lineAt(from).from ? "\n\n" : "", post = to < d.lineAt(to).to ? "\n" : "";
  v.dispatch({ changes: { from, to, insert: pre + before + text + after + post }, selection: { anchor: from + pre.length + before.length, head: from + pre.length + before.length + text.length }, userEvent: "input" });
  v.focus(); return true;
};
export const cmd = {
  h1: linePrefix(() => "# ", ANY), h2: linePrefix(() => "## ", ANY), h3: linePrefix(() => "### ", ANY),
  bold: wrap("**"), italic: wrap("*"), strike: wrap("~~"), code: wrap("`"),
  quote: linePrefix(() => "> ", ANY), ul: linePrefix(() => "- ", ANY), ol: linePrefix((i) => `${i + 1}. `, ANY),
  codeblock: block("```\n", "\n```"),
  link: (v) => {
    const { from, to } = v.state.selection.main, text = v.state.doc.sliceString(from, to);
    const at = from + 1 + text.length;
    v.dispatch({ changes: { from, to, insert: `[${text}]()` }, selection: { anchor: text ? at + 2 : from + 1 }, userEvent: "input" });
    v.focus(); return true;
  },
  image: (v) => {
    const i = h("input", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp", multiple: true });
    i.onchange = () => insertImages(v, [...i.files]); i.click(); return true;
  },
};
async function insertImages(v, files, pos = v.state.selection.main.to) {
  for (const f of files) {
    try {
      const src = await store.addImage(f);
      pos = Math.min(pos, v.state.doc.length);
      const line = v.state.doc.lineAt(pos), pre = line.text.trim() ? "\n\n" : "";
      const at = line.text.trim() ? line.to : pos, insert = `${pre}![${f.name.replace(/[[\]]/g, "")}](${src})\n`;
      v.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, userEvent: "input.paste" });
      pos = at + insert.length;
    } catch (e) { toast(e.message); }
  }
  v.focus();
}

/* ---------- 줄 단위 장식 ---------- */
const lineCls = { code: Decoration.line({ class: "ln-code" }), quote: Decoration.line({ class: "ln-quote" }) };

function decorate(view) {
  const out = [], { state } = view, doc = state.doc;
  const eachLine = (from, to, deco) => { for (let p = from; p <= to;) { const l = doc.lineAt(p); out.push(deco.range(l.from)); p = l.to + 1; } };
  for (const { from, to } of view.visibleRanges) syntaxTree(state).iterate({ from, to, enter(n) {
    if (n.name === "FencedCode") eachLine(n.from, n.to, lineCls.code);
    else if (n.name === "Blockquote") eachLine(n.from, n.to, lineCls.quote);
  } });
  return Decoration.set(out, true);
}
const decorations = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = decorate(v); }
  update(u) { if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = decorate(u.view); }
}, { decorations: (p) => p.decorations });

/* ---------- 도구 모음 ---------- */
const TOOLS = { h1: "제목 1", h2: "제목 2", h3: "제목 3", bold: "굵게 (⌘B)", italic: "기울임 (⌘I)", strike: "취소선", code: "인라인 코드", quote: "인용", ul: "목록", ol: "번호 목록", link: "링크 (⌘K)", image: "이미지", codeblock: "코드 블록" };
export function toolbar(view, keys) {
  return h("div", { class: "tools", role: "toolbar", "aria-label": "서식" }, keys.map((k) => k === "|" ? h("i", { class: "tools__sep" })
    : h("button", { type: "button", title: TOOLS[k], "aria-label": TOOLS[k], onmousedown: (e) => e.preventDefault(), onclick: () => cmd[k](view) }, icon(k))));
}

/* ---------- 에디터 ---------- */
export function createEditor(parent, { hint = "내용을 입력하세요" } = {}) {
  let quiet = false;
  const state = (doc) => EditorState.create({ doc, extensions: [
    history(), EditorView.lineWrapping, placeholder(hint),
    EditorView.contentAttributes.of({ "aria-label": "본문", spellcheck: "false" }),
    markdown({ base: markdownLanguage, completeHTMLTags: false }), syntaxHighlighting(style), decorations, dimAttrs,
    Prec.high(keymap.of([{ key: "Mod-b", run: cmd.bold }, { key: "Mod-i", run: cmd.italic }, { key: "Mod-k", run: cmd.link }])),
    keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
    EditorView.domEventHandlers({
      paste(e, v) { const f = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith("image/")); if (!f.length || e.clipboardData.types.includes("text/plain")) return false; e.preventDefault(); insertImages(v, f); return true; },
      drop(e, v) { const f = [...(e.dataTransfer?.files ?? [])]; if (!f.length) return false; e.preventDefault(); insertImages(v, f, v.posAtCoords({ x: e.clientX, y: e.clientY }) ?? undefined); return true; },
    }),
    EditorView.updateListener.of((u) => { if (u.docChanged && !quiet) store.set({ body: u.state.doc.toString() }, "body"); }),
  ] });
  const view = new EditorView({ parent, state: state(store.draft.body) });
  // 다른 초안을 열면 실행 취소 기록까지 새로 시작한다
  store.on((why) => { if (why === "replace") { quiet = true; view.setState(state(store.draft.body)); quiet = false; } });
  return view;
}
export { EditorView };
