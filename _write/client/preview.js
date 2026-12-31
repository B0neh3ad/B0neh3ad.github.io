// 미리보기: 블로그의 .rd-content 스타일을 그대로 쓴다. (블로그는 kramdown이라 드문 문법은 조금 다를 수 있다)
import { Marked } from "marked";
import hljs from "highlight.js/lib/common";
import katex from "katex";
import DOMPurify from "dompurify";
import { store } from "./store.js";
import { BLOG } from "./remote.js";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tex = (src, displayMode) => katex.renderToString(src, { displayMode, throwOnError: false, output: "html" });
const math = [
  { name: "mathBlock", level: "block", start: (s) => s.match(/\$\$/)?.index, tokenizer(s) { const m = s.match(/^\$\$([\s\S]+?)\$\$(?:\n|$)/); if (m) return { type: "mathBlock", raw: m[0], text: m[1] }; }, renderer: (t) => `<p>${tex(t.text, true)}</p>` },
  { name: "mathInline", level: "inline", start: (s) => s.match(/\$/)?.index, tokenizer(s) { const m = s.match(/^\$\$([^$]+)\$\$/) ?? s.match(/^\$([^$\n]+)\$/); if (m) return { type: "mathInline", raw: m[0], text: m[1] }; }, renderer: (t) => tex(t.text, false) },
];
const renderer = {
  code({ text, lang }) {
    const l = (lang ?? "").trim().split(/\s/)[0];
    const out = l && hljs.getLanguage(l) ? hljs.highlight(text, { language: l }).value : esc(text);
    return `<div class="highlighter-rouge"><div class="highlight"><pre class="highlight"><code>${out}\n</code></pre></div></div>`;
  },
};
const plain = new Marked({ gfm: true, breaks: false, renderer });
const withMath = new Marked({ gfm: true, breaks: false, renderer, extensions: math });

export const inlineTitle = (t) => DOMPurify.sanitize(plain.parseInline(t));

export function renderInto(box, draft, resolve = (src) => store.resolve(src)) {
  const md = draft.math ? withMath : plain;
  const tokens = md.lexer(draft.body);
  const frag = document.createDocumentFragment();
  let line = 1;
  for (const t of tokens) {
    const one = Object.assign([t], { links: tokens.links });
    if (t.type !== "space") {
      const tpl = document.createElement("template");
      tpl.innerHTML = DOMPurify.sanitize(md.parser(one));
      for (const img of tpl.content.querySelectorAll("img")) img.src = resolve(img.getAttribute("src") ?? "");
      for (const a of tpl.content.querySelectorAll("a")) { const to = a.getAttribute("href") ?? ""; if (/^\/(?!\/)/.test(to)) a.href = BLOG + to; a.target = "_blank"; a.rel = "noopener"; }
      const first = tpl.content.firstElementChild;
      if (first) first.dataset.line = line;
      frag.append(tpl.content);
    }
    line += (t.raw.match(/\n/g) ?? []).length;
  }
  box.replaceChildren(frag);
}
