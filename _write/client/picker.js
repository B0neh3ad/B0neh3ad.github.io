// 카테고리 고르기·만들기. 이름으로 찾고, 새 카테고리는 넣을 자리의 +를 눌러 만든다.
// 새 카테고리는 초안에만 적어 두고(newCategory), 발행할 때 글과 함께 커밋한다.
import { store } from "./store.js";
import { h, icon } from "./ui.js";
import { autoSlug } from "./post-format.js";
import { checkCategory } from "./category.js";
import { PRIVATE } from "./menu.js";

// 그 사이 실제로 만들어진 카테고리는 새 카테고리로 다루지 않는다
const fresh = () => { const c = store.draft.newCategory; return c && !store.meta.categories.some((x) => x.name === c.name) ? c : null; }, isPicked = (n) => store.draft.category === n;
const drop = () => store.set({ newCategory: null, ...(isPicked(fresh()?.name) && { category: "" }) });
const titled = (g) => g.private || !(g.children.length === 1 && g.children[0].name === g.title); // 블로그 메뉴와 같은 규칙: 이름이 같은 하나뿐이면 묶음 제목을 숨긴다
// 메뉴 순서대로 묶은 목록. 만들어 둔 새 카테고리도 들어갈 자리에 넣는다
function tree() {
  const all = store.meta.categories, n = (name) => all.find((c) => c.name === name)?.count ?? 0, c = fresh();
  const gs = store.meta.groups.map((g) => ({ title: g.title, place: true, children: g.children.map((x) => ({ name: x.name, n: n(x.name) })) }));
  const rest = all.filter((x) => !x.group).map((x) => ({ name: x.name, n: x.count })); if (rest.length) gs.push({ title: "메뉴에 없음", children: rest });
  gs.push({ title: PRIVATE, private: true, place: true, children: all.filter((x) => x.private).map((x) => ({ name: x.name, n: x.count })) });
  if (c) { const g = gs.find((x) => x.title === c.group), item = { name: c.name, isNew: true }; g ? g.children.push(item) : gs.push({ title: c.group, children: [item] }); }
  return gs;
}

/* 이름·주소 입력. at: 넣을 묶음, null이면 메뉴 맨 아래(묶음 이름을 적으면 새 묶음) */
function form({ from, at, label, onDone, onCancel }) {
  let touched = Boolean(from.touched), tried = false;
  const input = (aria, value, ph) => h("input", { type: "text", class: "c-in", "aria-label": aria, value, placeholder: ph, autocomplete: "off", spellcheck: false });
  const n = input("카테고리 이름", from.name, "이름"), s = input("카테고리 주소", from.slug ?? autoSlug(from.name), "영문 주소"), own = input("묶음 이름", from.own ?? "", "묶음 이름 (없어도 됨)");
  const err = h("p", { class: "err", role: "alert", hidden: true });
  const slug = h("label", { class: "f-slug" }, h("span", { class: "f-slug__pre" }, "/"), s, h("span", { class: "f-slug__pre" }, "/글-주소/"));
  const priv = at === PRIVATE;
  const value = () => { const name = n.value.trim(); return priv ? { name, slug: "", group: PRIVATE, private: true } : { name, slug: s.value.trim(), group: at ?? (own.value.trim() || name) }; };
  const check = () => {
    if (!tried) return true;
    const all = checkCategory(value(), store.meta), e = priv ? { name: all.name } : all, first = e.name ? n : e.slug ? s : e.group ? own : null;
    n.classList.toggle("is-error", Boolean(e.name)); slug.classList.toggle("is-error", Boolean(e.slug)); own.classList.toggle("is-error", Boolean(e.group));
    err.textContent = e.name ?? e.slug ?? e.group ?? ""; err.hidden = !first;
    return first ?? true;
  };
  const submit = () => { tried = true; const r = check(); if (r !== true) { r.focus(); return false; } onDone(value()); return true; };
  n.oninput = () => { if (!touched) s.value = autoSlug(n.value); check(); };
  s.oninput = () => { touched = Boolean(s.value); check(); };
  own.oninput = check;
  const el = h("div", { class: "c-form", role: "group", "aria-label": at ? `${at} 아래에 새 카테고리` : "맨 아래에 새 카테고리", onkeydown: (e) => {
    if (e.isComposing) return; // 한글 조합 중의 Enter는 글자 확정이다
    if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); submit(); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancel(); }
  } }, n, !priv && slug, at === null && own, err, h("div", { class: "row" }, h("button", { type: "button", class: "btn btn--quiet", onclick: onCancel }, "취소"), h("button", { type: "button", class: "btn", onclick: submit }, label)));
  return { el, at, submit, focus: () => (n.value && !s.value && !priv ? s : n).focus(), dirty: () => Boolean(n.value.trim()), typed: () => ({ name: n.value, slug: s.value, touched, own: own.value }) };
}

const made = [];
// 입력 칸이 열린 채로 발행을 누르면 먼저 추가한다. 틀린 곳이 있으면 false
export const commitPickers = () => made.every((p) => p());

export function categoryPicker() {
  const label = h("span", {}), btn = h("button", { type: "button", class: "c-btn", "aria-haspopup": "listbox", "aria-expanded": "false" }, label, icon("down"));
  const q = h("input", { type: "text", class: "c-in", role: "combobox", "aria-label": "카테고리 검색", "aria-expanded": "true", placeholder: "찾거나 새 이름 입력", autocomplete: "off", spellcheck: false });
  const list = h("div", { class: "c-list", role: "listbox", "aria-label": "카테고리" }), pop = h("div", { class: "c-pop", hidden: true }, q, list), note = h("p", { class: "c-note" });
  const box = h("div", { class: "c-cat" }, h("div", { class: "c-at" }, btn, pop), note);
  let f = null, editing = false, opts = [], at = 0;

  const close = (focus) => { if (pop.hidden) return; pop.hidden = true; f = null; editing = false; btn.setAttribute("aria-expanded", "false"); if (focus) btn.focus(); };
  const show = () => { q.value = ""; f = null; editing = false; pop.hidden = false; btn.setAttribute("aria-expanded", "true"); fill(true); q.focus(); };
  const mark = () => { opts.forEach((o, k) => { o.classList.toggle("is-at", k === at && !f); o.setAttribute("aria-selected", String(k === at)); }); if (!f) opts[at]?.scrollIntoView({ block: "nearest" }); };
  const opt = (cls, run, ...kids) => { const o = h("div", { class: `c-opt ${cls}`, role: "option", onpointermove: () => { const k = opts.indexOf(o); if (k !== at) { at = k; mark(); } }, onclick: run }, ...kids); return o; };
  // 입력 칸을 그 자리에 연다. 이미 열려 있으면 쓰던 이름을 가지고 옮긴다
  const make = (where) => {
    const from = f ? f.typed() : { name: q.value.trim() };
    f = form({ from, at: where, label: editing ? "저장" : "추가", onDone: (c) => { store.set({ category: c.name, newCategory: c }); close(true); }, onCancel: () => { f = null; editing = false; fill(); q.focus(); } });
    q.value = ""; fill(); f.focus(); f.el.scrollIntoView({ block: "nearest" });
  };
  const edit = () => { const c = fresh(); show(); editing = true; const g = c.private || store.meta.groups.some((x) => x.title === c.group); f = { typed: () => ({ name: c.name, slug: c.slug, touched: true, own: c.group === c.name ? "" : c.group }) }; make(g ? c.group : null); };
  const tool = (name, aria, run) => h("button", { type: "button", class: "ib c-tool", "aria-label": aria, title: aria, onclick: (e) => { e.stopPropagation(); run(); } }, icon(name));

  function fill(first) {
    const t = q.value.trim(), low = t.toLowerCase(), all = tree(), can = !fresh() || editing;
    const plus = (g) => can && g.place && f?.at !== g.title && tool("plus", `${g.title} 아래에 새 카테고리`, () => make(g.title));
    const item = (c, extra) => opt(isPicked(c.name) ? "is-on" : "", () => { store.set({ category: c.name }); close(true); }, h("span", {}, c.name), h("b", {}, c.isNew ? "새로" : c.n), c.isNew ? [tool("edit", "새 카테고리 고치기", edit), tool("close", "새 카테고리 빼기", () => { drop(); fill(); q.focus(); })] : extra);
    const groups = all.map((g) => ({ ...g, all: g, children: g.children.filter((c) => !(editing && c.isNew) && (!low || c.name.toLowerCase().includes(low) || g.title.toLowerCase().includes(low))) })).filter((g) => g.children.length || (g.private && !low));
    const sep = () => h("div", { class: "c-sep", role: "presentation" });
    const rows = groups.flatMap((g) => [sep(), ...(titled(g.all) ? [h("div", { class: "c-g", role: "presentation" }, h("span", {}, g.private && icon("lock"), g.title), plus(g)), ...g.children.map((c) => item(c))] : [item(g.children[0], plus(g))]), f && f.at === g.title && f.el]);
    if (!groups.length && can) rows.push(h("p", { class: "c-hint" }, `‘${t}’ 카테고리를 만들 자리를 고르세요`), ...all.filter((g) => g.place).map((g) => opt("c-opt--new", () => make(g.title), h("span", {}, g.title), icon("plus"))));
    if (!groups.length && !can) rows.push(h("p", { class: "c-hint" }, "없는 이름입니다. 새 카테고리는 글마다 하나만 만들 수 있습니다"));
    if (can && !(f && f.at === null) && !(low && groups.length)) rows.push(sep(), opt("c-opt--new", () => make(null), h("span", {}, "맨 아래에 추가"), icon("plus")));
    if (f && f.at === null) rows.push(sep(), f.el);
    list.replaceChildren(...rows.filter(Boolean));
    opts = [...list.querySelectorAll(".c-opt")];
    if (first || low) at = Math.max(0, low ? 0 : opts.findIndex((o) => o.classList.contains("is-on")));
    at = Math.min(at, Math.max(0, opts.length - 1)); mark();
  }
  q.oninput = () => { f = null; editing = false; fill(true); };
  q.onkeydown = (e) => {
    if (e.isComposing) return;
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d && opts.length) { e.preventDefault(); at = (at + d + opts.length) % opts.length; mark(); }
    else if (e.key === "Enter") { e.preventDefault(); if (!f) opts[at]?.click(); }
  };
  pop.onkeydown = (e) => { if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); close(true); } };
  btn.onclick = () => (pop.hidden ? show() : close());
  const away = (e) => { if (!box.contains(e.target) && !f?.dirty?.()) close(); }; // 쓰던 이름이 있으면 닫지 않는다
  document.addEventListener("pointerdown", away); document.addEventListener("focusin", away);

  let key; // 글을 쓰는 동안 다시 그리지 않도록 카테고리에 관계된 것이 바뀔 때만 그린다
  store.on((w) => {
    btn.classList.toggle("is-error", Boolean(store.errors.category));
    const c = fresh(), k = JSON.stringify([store.draft.category, c]); if (w === "replace") close(); if (k === key) return; key = k;
    label.textContent = store.draft.category || "카테고리"; btn.classList.toggle("is-empty", !store.draft.category);
    const on = c && isPicked(c.name); note.hidden = !on;
    if (on && c.private) note.replaceChildren("새 비공개 카테고리: ", h("b", {}, c.name)); else if (on) note.replaceChildren("발행할 때 메뉴에 추가됩니다: ", h("b", {}, c.group === c.name ? c.name : `${c.group} › ${c.name}`));
  });
  made.push(() => !f || !f.dirty() || f.submit());
  return box;
}
