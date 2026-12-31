import "katex/dist/katex.min.css";
import "./style.css";
import { store, blank, id } from "./store.js";
import { createEditor, toolbar, EditorView } from "./editor.js";
import { imageResizer } from "./resizer.js";
import { renderInto, inlineTitle } from "./preview.js";
import { today } from "./post-format.js";
import * as F from "./fields.js";
import { h, icon, toast } from "./ui.js";
import { startSync, sync, needsSync } from "./sync.js";
import { categoryPicker, commitPickers } from "./picker.js";
import { api, BLOG, loadMeta, loadPrivate, toBase64 } from "./remote.js";
import { refs } from "./private.js";
import { PRIVATE } from "./menu.js";

const app = document.getElementById("app");
const day = () => (store.draft.origin?.date ?? today()).replaceAll("-", ".");
const ALL = ["h1", "h2", "h3", "|", "bold", "italic", "strike", "code", "|", "quote", "ul", "ol", "|", "link", "image", "codeblock"];

function previewPane(cls = "") {
  const kicker = h("p", { class: "rd-kicker" }), title = h("h1", { class: "rd-article__title" }), content = h("div", { class: "rd-content" }), tags = h("div", { class: "rd-tags" });
  const pane = h("div", { class: `pv ${cls}`, tabIndex: 0, role: "region", "aria-label": "미리보기" }, h("article", {}, h("header", { class: "rd-article__head" }, kicker, title), content, tags));
  let t;
  const draw = () => { clearTimeout(t); renderInto(content, store.draft); content.querySelectorAll("img[data-at]").forEach((i) => { i.tabIndex = 0; }); };
  store.on((w) => {
    const d = store.draft;
    kicker.textContent = [day(), d.category].filter(Boolean).join(" · ");
    title.innerHTML = inlineTitle(d.title);
    tags.replaceChildren(...d.tags.map((x) => h("a", {}, `#${x}`)));
    if (["saved", "errors", "title", "sync"].includes(w)) return;
    clearTimeout(t); t = setTimeout(draw, w === "body" ? 90 : 0);
  });
  return { pane, content, draw };
}
// 작성 화면과 미리보기의 위치를 맞춘다. 넓은 화면은 스크롤할 때, 좁은 화면은 탭을 바꿀 때.
function syncScroll(view, { pane, content }) {
  const top = (m) => m.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
  // i번째 블록이 차지하는 줄 범위(l0~l1)와 미리보기 높이 범위(y0~y1)
  const span = (marks, i) => { const a = marks[i], z = marks[i + 1], y0 = top(a), l0 = +a.dataset.line; return { l0, l1: z ? +z.dataset.line : Math.max(l0 + 1, view.state.doc.lines + 1), y0, y1: z ? top(z) : y0 + a.offsetHeight }; };
  const blocks = () => [...content.querySelectorAll(":scope > [data-line]")];
  const GAP = 24;
  const toPreview = () => {
    if (!pane.offsetParent) return;
    const sc = view.scrollDOM, max = sc.scrollHeight - sc.clientHeight;
    if (sc.scrollTop < 4) { pane.scrollTop = 0; return; }
    if (sc.scrollTop > max - 4) { pane.scrollTop = pane.scrollHeight; return; }
    const b = view.lineBlockAtHeight(sc.scrollTop - view.documentPadding.top), line = view.state.doc.lineAt(b.from).number + (sc.scrollTop - view.documentPadding.top - b.top) / b.height;
    const marks = blocks(), i = marks.findLastIndex((m) => +m.dataset.line <= line); if (i < 0) return;
    const s = span(marks, i);
    pane.scrollTop = s.y0 + (s.y1 - s.y0) * Math.min(1, (line - s.l0) / (s.l1 - s.l0)) - GAP;
  };
  const toEditor = () => {
    const y = pane.scrollTop + GAP, marks = blocks(), i = marks.findLastIndex((m) => top(m) <= y);
    if (pane.scrollTop < 4 || i < 0) { view.scrollDOM.scrollTop = 0; return; }
    const s = span(marks, i), line = s.l0 + (s.l1 - s.l0) * Math.min(1, (y - s.y0) / Math.max(1, s.y1 - s.y0));
    const l = view.state.doc.line(Math.min(Math.floor(line), view.state.doc.lines));
    view.dispatch({ effects: EditorView.scrollIntoView(l.from + Math.floor(l.length * (line % 1)), { y: "start", yMargin: 0 }) });
  };
  view.scrollDOM.addEventListener("scroll", toPreview, { passive: true });

  let entered = null; // 미리보기로 넘어왔을 때의 위치. 거기서 움직였을 때만 작성 화면을 옮긴다
  const enter = () => { view.contentDOM.blur(); toPreview(); entered = pane.scrollTop; };
  const leave = () => { if (entered !== null && Math.abs(pane.scrollTop - entered) > 8) toEditor(); entered = null; };
  // 이미지가 늦게 떠서 높이가 바뀌면, 아직 직접 스크롤하지 않은 동안에는 다시 맞춘다
  content.addEventListener("load", () => { if (entered !== null && Math.abs(pane.scrollTop - entered) <= 8) { toPreview(); entered = pane.scrollTop; } }, true);
  return { enter, leave };
}
const tabs = (root, scroll) => {
  const mk = (v, label) => h("button", { type: "button", "aria-pressed": String(v === "write"), onclick: () => set(v) }, label);
  const w = mk("write", "작성"), p = mk("preview", "미리보기");
  const set = (v) => {
    if (root.dataset.view === v) return;
    if (v === "write") scroll.leave();
    root.dataset.view = v; w.setAttribute("aria-pressed", v === "write"); p.setAttribute("aria-pressed", v === "preview");
    if (v === "preview") scroll.enter();
  };
  root.dataset.view = "write";
  return h("div", { class: "tabs" }, w, p);
};
const field = (label, el, key) => h("div", { class: "field" }, h("span", { class: "field__label" }, label), el, key && F.err(key));
// 나가기 전에 GitHub까지 올려야 다른 기기에서 바로 이어 쓸 수 있다. 연결이 느리면 4초만 기다린다(글은 이 기기에 있다)
const HOME = `${BLOG}/#write=in`; // 블로그가 글쓰기 버튼을 보여주도록 알린다(표시용일 뿐, 권한은 서버가 검사한다)
const exit = () => h("a", { class: "btn btn--quiet", href: HOME, onclick: async (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  await store.save();
  if (needsSync()) await Promise.race([sync(), new Promise((r) => setTimeout(r, 4000))]);
  location.href = HOME;
} }, icon("back"), "나가기");

/* 왼쪽에 쓰고 오른쪽에서 확인, 발행 설정은 마지막에 한 번 */
function mount() {
  const cm = h("div", { class: "a-cm" }), head = h("div", { class: "a-head" });
  const pv = previewPane("a-pv");
  const dlg = h("dialog", { class: "sheet", "aria-label": "발행 설정" });
  const thumb = h("span", { class: "rd-thumb" }), t = h("span", { class: "rd-item__title" }), m = h("span", { class: "rd-item__meta" });
  store.on((w) => {
    if (w === "body" && !dlg.open) return;
    const d = store.draft, src = d.body.match(/!\[[^\]]*\]\(([^)\s]+)/)?.[1];
    t.innerHTML = inlineTitle(d.title.trim() || "제목");
    m.replaceChildren(...(d.category ? [h("span", {}, d.category)] : []), h("time", { class: "rd-item__date" }, day()));
    thumb.replaceChildren(...(src ? [h("img", { src: store.resolve(src), alt: "" })] : []));
  });
  const slug = field("주소", F.slugField(), "slug"); store.on(() => { slug.hidden = store.isPrivate(); });
  const back = () => { const d = store.draft; if (d.origin && !d.private) store.set({ private: true, category: d.category || d.origin.category }); }; // 공개를 그만두면 다시 비공개로
  dlg.addEventListener("cancel", back);
  dlg.append(h("div", { class: "sheet__in" },
    h("section", {}, h("h2", {}, "목록에 보이는 모습"), h("div", { class: "rd-item__link" }, h("span", { class: "rd-item__tx" }, t, m), thumb), F.fileInfo()),
    h("section", {}, field("공개 범위", F.visibility()), field("카테고리", categoryPicker(), "category"), slug, F.tocToggle(), F.mathToggle(), F.err("title"), F.err("body"),
      h("div", { class: "row" }, h("button", { type: "button", class: "btn btn--quiet", onclick: () => { dlg.close(); back(); } }, "취소"), F.publishButton()))));
  const openSheet = async () => { if (!commitPickers()) return; if (!store.meta.categories.length) await meta(); store.errors = {}; store.emit("sheet"); if (!store.draft.title.trim() || !store.draft.body.trim()) { store.check(); const { title, body } = store.errors; store.errors = Object.fromEntries(Object.entries({ title, body }).filter(([, v]) => v)); store.emit("errors"); return; } dlg.showModal(); };
  const left = h("div", { class: "a-left" }, head, cm, h("footer", { class: "a-foot" }, exit(), F.saveStatus(), F.draftsButton(), h("button", { type: "button", class: "btn btn--main", onclick: openSheet })));
  store.on(() => { left.querySelector(".a-foot .btn--main").textContent = store.draft.private || store.isPrivate() ? "저장" : "발행"; });
  const root = h("div", { class: "a" }, left, pv.pane, dlg);
  app.append(root);
  const view = createEditor(cm);
  imageResizer(pv.content, view, pv.draw);
  head.append(tabs(root, syncScroll(view, pv)), categoryPicker(), F.titleField(() => view.focus()), F.err("title"), F.tagField(), toolbar(view, ALL), F.err("body"));
  addEventListener("publish-blocked", () => { if (!dlg.open && (store.errors.category || store.errors.slug)) dlg.showModal(); });
  return openSheet;
}

async function meta() { try { const [m, p] = await Promise.all([loadMeta(), loadPrivate().catch((e) => { if (e.status === 401) throw e; toast(e.message); return null; })]);
  const cats = (p?.cats ?? []).filter((c) => !m.categories.some((x) => x.name === c.name)).map((c) => ({ name: c.name, dir: "", slug: c.slug, count: p.posts.filter((x) => x.category === c.name).length, permalink: null, private: true, group: PRIVATE }));
  store.meta = { ...m, categories: [...m.categories, ...cats] }; store.emit("meta"); } catch (e) { if (e.status === 401) location.href = "/login"; else toast(e.message); } }
// 비공개 글 화면에서 넘어온 경우: 새 비공개 글, 고치기, 공개로 전환
const TYPE = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
async function start(what, arg) {
  if (what === "new") { await store.fresh(); store.draft.private = true; if (store.meta.categories.some((c) => c.name === arg)) store.draft.category = arg; store.emit("replace"); return; }
  const priv = await loadPrivate(), p = priv.posts.find((x) => x.file === arg); if (!p) throw new Error("없는 비공개 글입니다");
  const mine = (await store.list()).find((d) => d.origin?.file === p.file && d.origin.oid === p.oid); // 고치던 것이 있으면 이어서
  if (mine) await store.open(mine); else {
    const images = {}, names = refs(p.body).filter((n) => priv.images.has(n)); let body = p.body;
    await Promise.all(names.map(async (n) => { const key = id(), sha = priv.images.get(n), type = TYPE[n.split(".").pop()]; images[key] = { type, sha, base64: await toBase64(await (await api(`/drafts/blob/${sha}`)).blob()) }; body = body.replaceAll(`/assets/images/${n}`, `/assets/images/tmp-${key}.${type.split("/")[1]}`); }));
    store.reset({ ...blank(), title: p.title, body, category: p.category, tags: p.tags, toc: p.toc, math: p.math, slug: p.slug.startsWith("note-") ? "" : p.slug, slugTouched: !p.slug.startsWith("note-"), images, origin: { file: p.file, oid: p.oid, date: p.date, slug: p.slug, permalink: p.permalink, category: p.category } });
  }
  if (what === "open") { store.set(store.category()?.private ? { category: "", newCategory: null } : {}); store.set({ private: false }); await openSheet(); }
}
addEventListener("published", meta);
await meta();
await store.load().catch(() => {});
const todo = location.hash.match(/^#(edit|open|new)=(.*)$/), openSheet = mount();
if (todo) { history.replaceState(null, "", "/"); await start(todo[1], decodeURIComponent(todo[2])).catch((e) => toast(e.message)); }
startSync();
addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); store.save().then(sync); } });
