// 비공개 글 목록과 읽기. 로그인한 주인에게만 열린다. 글은 비공개 저장소에서 바로 읽고 이 기기에 남기지 않는다.
import "katex/dist/katex.min.css"; import "./style.css"; import "./reader.css";
import { h, icon, toast } from "./ui.js";
import { renderInto, inlineTitle } from "./preview.js";
import { api, loadPrivate, loadCategories, savePrivate, saveCategories, copyPrivate, BLOG } from "./remote.js";
import { refs, removal, parsePost } from "./private.js";

const app = document.getElementById("app"), main = h("main", { class: "p rd-main" }), q = () => new URLSearchParams(location.search), day = (p) => p.date.replaceAll("-", ".");
let priv, urls = new Map();
const TYPE = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const image = (name) => { if (!urls.has(name)) urls.set(name, api(`/drafts/blob/${priv.images.get(name)}`).then((r) => r.arrayBuffer()).then((b) => URL.createObjectURL(new Blob([b], { type: TYPE[name.split(".").pop()] })))); return urls.get(name); };
const go = (to) => { history.pushState(null, "", to); draw(); scrollTo(0, 0); };
const link = (to, props, ...kids) => h("a", { ...props, href: to, onclick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(to); } }, ...kids);
const NEW = (c) => `/#new=${encodeURIComponent(c ?? "")}`;

function dialog(label, ...kids) {
  const box = h("div", { class: "dlg__in" }, ...kids), dlg = h("dialog", { class: "dlg", "aria-label": label }, box);
  dlg.addEventListener("close", () => dlg.remove()); document.body.append(dlg); dlg.showModal(); return { dlg, box };
}
// 확인 → 진행 중 → 실패하면 이유를 보여 주고 다시 시도하게 한다
function confirmRun({ title, text, label, busy, run, onClose }) {
  const go = h("button", { type: "button", class: "btn btn--main", onclick: async () => {
    const kept = [...box.childNodes], lock = (e) => e.preventDefault(); dlg.addEventListener("cancel", lock);
    box.replaceChildren(h("span", { class: "spin" }), h("p", { role: "status" }, busy));
    try { await run(); done = true; dlg.close(); } catch (e) { box.replaceChildren(...kept.slice(0, -1), h("p", { class: "err", role: "alert" }, e.message, e.status === 401 && [" · ", h("a", { href: "/auth/login?next=private" }, "다시 로그인")]), kept.at(-1)); }
    dlg.removeEventListener("cancel", lock);
  } }, label);
  let done = false; const { dlg, box } = dialog(title, h("h2", {}, title), h("p", {}, text), h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "취소"), go));
  dlg.addEventListener("close", () => { if (!done) onClose?.(); });
}

function list() {
  const now = q().get("c"), n = (c) => priv.posts.filter((p) => p.category === c).length, names = [...new Set([...priv.cats.map((c) => c.name), ...priv.posts.map((p) => p.category)])];
  const posts = now ? priv.posts.filter((p) => p.category === now) : priv.posts;
  const chip = (to, on, label, k) => link(to, { class: on ? "is-on" : "", "aria-current": on ? "page" : null }, label, h("b", {}, k));
  document.title = "비공개 글 - Compile Error";
  return [
    h("div", { class: "p-head" }, h("h1", {}, "비공개 글"), h("a", { class: "btn", href: NEW(now) }, icon("edit"), "글쓰기")),
    names.length > 0 && h("nav", { class: "p-cats", "aria-label": "카테고리" }, chip("/private", !now, "All", priv.posts.length), names.map((c) => chip(`/private?c=${encodeURIComponent(c)}`, now === c, c, n(c)))),
    posts.length ? h("ul", { class: "rd-list" }, posts.map((p) => {
      const first = refs(p.body).find((x) => priv.images.has(x)), thumb = h("span", { class: "rd-thumb" }); if (first) image(first).then((src) => thumb.append(h("img", { src, alt: "" })), () => {});
      return h("li", { class: "rd-item" }, link(`/private?p=${encodeURIComponent(p.file)}`, { class: "rd-item__link" }, h("span", { class: "rd-item__tx" }, h("span", { class: "rd-item__title", html: inlineTitle(p.title) }), h("span", { class: "rd-item__meta" }, h("span", {}, p.category), h("time", { class: "rd-item__date" }, day(p)))), thumb));
    })) : h("p", { class: "p-none" }, "비공개 글이 없습니다")];
}
function read(p) {
  const content = h("div", { class: "rd-content" }); document.title = `${p.title} - Compile Error`;
  const show = () => renderInto(content, p, (src) => { const m = src.match(/^\/assets\/images\/([\w.-]+)$/); return m && priv.images.has(m[1]) ? "" : /^\/(?!\/)/.test(src) ? BLOG + src : src; });
  show();
  // 비공개 이미지는 로그인한 요청으로 받아 끼운다
  const names = [...p.body.matchAll(/!\[[^\]]*\]\(\/assets\/images\/([\w.-]+)|<img[^>]+src=["']\/assets\/images\/([\w.-]+)/g)].map((m) => m[1] ?? m[2]);
  [...content.querySelectorAll("img")].filter((i) => !i.getAttribute("src")).forEach((img, i) => { const name = names.filter((x) => priv.images.has(x))[i]; if (name) image(name).then((src) => { img.src = src; }, () => { img.alt = "이미지를 불러오지 못했습니다"; }); });
  const del = () => confirmRun({ title: "비공개 글 삭제", text: `‘${p.title}’ 글을 삭제합니다. 화면에서 되돌릴 수 없습니다.`, label: "삭제", busy: "삭제하는 중입니다", run: async () => { await savePrivate(removal(p, priv), priv, `Delete private post: ${p.title}`); priv = await loadPrivate(); history.replaceState(null, "", "/private"); draw(); toast("삭제했습니다"); } });
  return h("article", { class: "rd-article" },
    h("header", { class: "rd-article__head" }, h("p", { class: "rd-kicker p-kicker" }, icon("lock"), `${day(p)} · `, link(`/private?c=${encodeURIComponent(p.category)}`, {}, p.category)), h("h1", { class: "rd-article__title", html: inlineTitle(p.title) }),
      h("div", { class: "p-tools" }, h("a", { class: "btn btn--quiet", href: `/#edit=${encodeURIComponent(p.file)}` }, icon("edit"), "수정"), h("a", { class: "btn btn--quiet", href: `/#open=${encodeURIComponent(p.file)}` }, icon("unlock"), "공개로 전환"), h("button", { type: "button", class: "btn btn--quiet p-del", onclick: del }, icon("trash"), "삭제"))),
    content, p.tags.length > 0 && h("div", { class: "rd-tags" }, p.tags.map((t) => h("span", {}, `#${t}`))));
}
// 블로그의 글에서 "비공개로 전환"을 눌러 온 경우
async function hide(path) {
  const all = await loadCategories(), post = all.posts.find((p) => p.path === path), file = path.split("/").pop();
  if (!post) { history.replaceState(null, "", priv.posts.some((p) => p.file === file) ? `/private?p=${encodeURIComponent(file)}` : "/private"); draw(); toast("블로그에 없는 글입니다"); return; }
  confirmRun({ title: "비공개로 전환", text: [h("b", {}, parsePost(post.text)?.title ?? file), " 글을 블로그에서 내리고 나만 볼 수 있게 합니다. 이미 공개했던 내용은 GitHub 커밋 기록에 남습니다."], label: "비공개로 전환", busy: "옮기는 중입니다",
    onClose: () => { history.replaceState(null, "", "/private"); draw(); },
    run: async () => {
      const fresh = await loadCategories(), now = fresh.posts.find((p) => p.path === path); priv = await loadPrivate();
      if (now) await saveCategories(fresh.head, await copyPrivate([{ path, text: now.text }], fresh, priv)); // 복사가 끝난 뒤에만 공개 쪽을 지운다
      priv = await loadPrivate(); history.replaceState(null, "", `/private?p=${encodeURIComponent(file)}`); draw(); toast("비공개로 바꿨습니다. 블로그에는 1분쯤 뒤 반영됩니다");
    } });
}
function draw() {
  const file = q().get("p"), p = file && priv.posts.find((x) => x.file === file);
  back.replaceChildren(p ? link("/private", { class: "btn btn--quiet" }, icon("back"), "비공개 글") : h("a", { class: "btn btn--quiet", href: `${BLOG}/#write=in` }, icon("back"), "블로그로"));
  main.replaceChildren(...[p ? read(p) : list()].flat(9).filter(Boolean));
}
const back = h("div", { class: "p-back" });
app.append(h("div", { class: "p-wrap" }, back, main)); addEventListener("popstate", draw);
try { priv = await loadPrivate(); const to = q().get("hide"); if (to) await hide(to); else draw(); if (to && !main.childElementCount) main.replaceChildren(...list().filter(Boolean)); }
catch (e) { if (e.status === 401) location.href = "/login?next=private"; else main.replaceChildren(h("p", { class: "err" }, e.message)); }
