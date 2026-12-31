// 제목·카테고리·태그·주소 등 입력 요소.
import { store } from "./store.js";
import { postUrl, postPath, frontMatter } from "./post-format.js";
import { pagePath } from "./category.js";
import { h, icon, clock } from "./ui.js";
import { publish } from "./publish.js";
import { commitPickers } from "./picker.js";
import { sync, syncState, isSynced } from "./sync.js";

export const err = (key) => { const p = h("p", { class: "err", role: "alert" }); store.on(() => { p.textContent = store.errors[key] ?? ""; p.hidden = !p.textContent; }); return p; };
const flag = (el, key) => store.on(() => { el.classList.toggle("is-error", Boolean(store.errors[key])); });

export function titleField(onEnter) {
  const t = h("textarea", { class: "f-title", rows: 1, placeholder: "제목", "aria-label": "제목", spellcheck: false });
  const fit = () => { t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; };
  t.oninput = () => { const v = t.value.replace(/\n/g, " "); if (v !== t.value) t.value = v; store.set({ title: v }, "title"); fit(); };
  t.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); onEnter?.(); } };
  store.on((w) => { if (w === "replace" || w === "init") { t.value = store.draft.title; requestAnimationFrame(fit); } });
  addEventListener("resize", fit); document.fonts?.ready.then(fit);
  flag(t, "title");
  return t;
}
export function tagField() {
  const listId = "tag-list", chips = h("span", { class: "f-tags__chips" }), dl = h("datalist", { id: listId });
  const add = () => { const v = i.value.trim().replace(/^#/, "").replace(/,$/, "").trim(); i.value = ""; if (v && !store.draft.tags.includes(v)) store.set({ tags: [...store.draft.tags, v] }); };
  const i = h("input", { type: "text", placeholder: "태그", "aria-label": "태그 추가 (Enter)", list: listId, autocomplete: "off" });
  i.onkeydown = (e) => {
    if (e.isComposing) return; // 한글 조합 중의 Enter는 글자 확정이다
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
    else if (e.key === "Backspace" && !i.value && store.draft.tags.length) store.set({ tags: store.draft.tags.slice(0, -1) });
  };
  i.onblur = add;
  const touch = matchMedia("(hover: none)");
  let armed = null; // 터치 기기에서 한 번 눌러 둔 태그. 두 번째로 누르면 지운다
  const mark = () => { for (const b of chips.children) b.classList.toggle("is-armed", b.dataset.tag === armed); };
  const press = (e, t) => {
    if (touch.matches && e.detail !== 0 && armed !== t) { armed = t; mark(); return; } // detail 0: 키보드·보조기기로 누른 경우
    armed = null; store.set({ tags: store.draft.tags.filter((x) => x !== t) });
  };
  document.addEventListener("pointerdown", (e) => { if (armed !== null && !e.target.closest(".f-tag")) { armed = null; mark(); } });
  store.on(() => {
    chips.replaceChildren(...store.draft.tags.map((t) => h("button", { type: "button", class: "f-tag", "data-tag": t, "aria-label": `${t} 태그 삭제`, title: "삭제", onclick: (e) => press(e, t) }, t, h("span", { class: "f-tag__x", "aria-hidden": "true" }, icon("close")))));
    mark();
    if (dl.children.length !== store.meta.tags.length) dl.replaceChildren(...store.meta.tags.map((t) => h("option", { value: t })));
  });
  return h("div", { class: "f-tags", onclick: (e) => { if (e.target.closest("button")) return; i.focus(); } }, chips, i, dl);
}
export function slugField() {
  const pre = h("span", { class: "f-slug__pre" });
  const i = h("input", { type: "text", "aria-label": "글 주소", spellcheck: false, autocapitalize: "off", oninput: () => store.set({ slug: i.value.trim() }) });
  const box = h("label", { class: "f-slug" }, pre, i);
  store.on(() => { const c = store.category(); pre.textContent = c ? postUrl({ slug: "" }, c).replace("…/", "") : "/…/"; if (i.value !== store.draft.slug && !(document.activeElement === i && store.draft.slugTouched)) i.value = store.draft.slug; });
  flag(box, "slug");
  return box;
}
const toggle = (key, label) => { const i = h("input", { type: "checkbox", onchange: () => store.set({ [key]: i.checked }) }); store.on(() => { i.checked = store.draft[key]; }); return h("label", { class: "f-toggle" }, h("span", {}, label), i); };
export const tocToggle = () => toggle("toc", "글 목차 표시");
export const mathToggle = () => toggle("math", "수식($…$) 사용");

export function publishButton() {
  const b = h("button", { type: "button", class: "btn btn--main", onclick: () => { if (commitPickers()) publish(); } });
  store.on(() => { b.textContent = store.isPrivate() ? "비공개로 저장" : store.draft.origin ? "블로그에 공개" : "발행하기"; });
  return b;
}
export function visibility() {
  const mk = (v, label, ic) => h("button", { type: "button", onclick: () => store.set({ private: v }) }, ic && icon(ic), label), pub = mk(false, "전체 공개"), me = mk(true, "나만 보기", "lock");
  store.on(() => { const p = store.isPrivate(); pub.setAttribute("aria-pressed", String(!p)); me.setAttribute("aria-pressed", String(p)); pub.disabled = Boolean(store.category()?.private); pub.title = pub.disabled ? "비공개 카테고리의 글입니다" : ""; });
  return h("div", { class: "seg", role: "group", "aria-label": "공개 범위" }, pub, me);
}
export function saveStatus() {
  const s = h("span", { class: "status", role: "status" });
  store.on(() => { s.textContent = store.savedAt === -1 ? "저장하지 못했습니다" : store.dirty || !store.savedAt ? "" : syncState.running ? "GitHub에 저장하는 중" : isSynced(store.draft) ? `${clock(store.savedAt)} GitHub에 저장됨` : `${clock(store.savedAt)} 이 기기에 저장됨`;
    if (syncState.expired && !syncState.running) s.replaceChildren("이 기기에 저장됨 · ", h("a", { href: "/auth/login" }, "다시 로그인"));
    s.title = syncState.error; });
  return s;
}
export function fileInfo() {
  const more = h("div", {}), p = h("code", { class: "file__path" }), pre = h("pre", {});
  store.on(() => { const c = store.category(); p.textContent = store.isPrivate() ? "비공개 저장소" : postPath(store.draft, c) ?? "_posts/…"; pre.textContent = frontMatter(store.draft, c); more.replaceChildren(...(c?.isNew && !c.private ? [h("p", {}, h("code", {}, pagePath(store.draft.newCategory))), h("p", {}, h("code", {}, "_data/navigation.yml"))] : [])); });
  return h("details", { class: "file" }, h("summary", {}, p), pre, more);
}

/* 임시저장 목록 */
export function draftList(after) {
  const ul = h("ul", { class: "drafts" });
  const draw = async () => {
    const all = await store.list();
    ul.replaceChildren(...(all.length ? all.map((d) => h("li", { class: d.id === store.draft.id ? "is-current" : "" },
      h("button", { type: "button", class: "drafts__open", onclick: async () => { if (d.id !== store.draft.id) await store.open(d); after?.(); } }, h("b", {}, d.title.trim() || "제목 없음"), h("small", {}, new Date(d.updated).toLocaleDateString("sv-SE").replaceAll("-", ".") + " " + clock(d.updated), d.conflict ? h("em", {}, "다른 기기와 겹침") : !isSynced(d) && h("em", {}, "이 기기에만")) ),
      h("button", { type: "button", class: "drafts__del", "aria-label": "임시저장 글 삭제", title: "삭제", onclick: async () => { if (confirm(`'${d.title.trim() || "제목 없음"}' 임시저장 글을 삭제할까요? 다른 기기에서도 사라집니다.`)) { await store.remove(d.id); sync(); } } }, icon("trash")))) : [h("li", { class: "drafts__none" }, "임시저장한 글이 없습니다")]));
  };
  store.on((w) => { if (["init", "saved", "replace"].includes(w)) draw(); });
  return ul;
}
export function draftsButton() {
  const dlg = h("dialog", { class: "dlg dlg--drafts", "aria-label": "임시저장 글", onclick: (e) => { if (e.target === dlg) dlg.close(); } });
  dlg.append(h("div", { class: "dlg__in" },
    h("header", {}, h("h2", {}, "임시저장 글"), h("button", { type: "button", class: "ib", "aria-label": "닫기", onclick: () => dlg.close() }, icon("close"))),
    draftList(() => dlg.close()),
    h("button", { type: "button", class: "btn", onclick: async () => { await store.fresh(); dlg.close(); } }, "새 글")));
  const note = h("p", { class: "err", role: "alert" });
  dlg.querySelector("header").after(note);
  document.body.append(dlg);
  const num = h("b", {});
  store.on(async (w) => { if (["init", "saved", "replace"].includes(w)) num.textContent = (await store.list()).length || ""; });
  return h("button", { type: "button", class: "btn", onclick: async () => { dlg.showModal(); await store.save(); await sync(); note.textContent = syncState.error; } }, "임시저장", num);
}
