// 카테고리 편집 화면. 바꾼 내용은 모아 두었다가 저장할 때 커밋 하나로 올린다.
import "./style.css"; import "./categories.css";
import { h, icon, toast } from "./ui.js";
import { loadCategories, saveCategories, loadPrivate, copyPrivate, BLOG } from "./remote.js";
import { autoSlug } from "./post-format.js";
import { store, tx } from "./store.js";
import { sync } from "./sync.js";
import { readEntries, catsOf, finalOf, checkName, checkTitle, checkNew, categoryOf, plan, PRIVATE } from "./menu.js";

let data, priv, before, S, past = [], form = null, serial = 0, seen = "";
const bad = new Map(); // 아직 고쳐야 하는 입력: 키 -> { value, msg }
const app = document.getElementById("app"), list = h("div", { class: "m-list" }), bar = h("footer", { class: "m-bar" });
const HOME = `${BLOG}/categories/#write=in`, copy = (x) => structuredClone(x);
const twice = (l) => { const t = l.map((e) => e.title.toLowerCase()); return new Set(t).size !== t.length; };
const result = () => plan({ ...data, priv, before, entries: S.entries, gone: S.gone });
const changes = () => { try { return result().notes.length; } catch { return 1; } };

async function load(commit) {
  [data, priv] = await Promise.all([loadCategories(), loadPrivate()]);
  for (let i = 0; commit && data.head !== commit && i < 4; i++) { await new Promise((r) => setTimeout(r, 1000)); data = await loadCategories(); } // 방금 저장한 내용이 읽힐 때까지
  before = readEntries(data.nav, data.posts, priv); for (const e of before) e.gid ??= `g${++serial}`;
  S = { entries: copy(before), gone: {}, dead: {} }; past = []; form = null; bad.clear(); seen = nav(S.entries); draw();
}
// 상태를 바꾼다. fn이 글자를 돌려주면 그 이유로 취소한다
function act(fn, focus) {
  document.querySelector(".toast")?.remove(); const old = copy(S), no = fn();
  if (no || twice(S.entries)) { S = old; toast(no || "같은 이름의 그룹이 있습니다"); draw(focus); return false; }
  past.push(old); draw(focus); return true;
}
const count = (id) => data.posts.filter((p) => { const c = categoryOf(p.text); return c && !p.path.startsWith("_posts/__") && (before.some((e) => catsOf([e]).some((x) => x.id === c))) && finalOf(c, S.entries, S.gone)?.id === id; }).length;
const own = (id) => priv.posts.filter((p) => before.some((e) => e.items.some((x) => x.id === p.category)) && finalOf(p.category, S.entries, S.gone)?.id === id).length; // 비공개 글 수
const box = () => S.entries.find((e) => e.private), amounts = (n, m) => [n && `글 ${n}개`, m && `비공개 글 ${m}개`].filter(Boolean).join("와 ");
const spot = (id) => { for (const e of S.entries) { const i = e.items.findIndex((c) => c.id === id); if (i >= 0) return { e, i }; } };
const take = (id) => { const s = spot(id); return s.e.items.splice(s.i, 1)[0]; };

/* 한 줄 */
const tool = (k, label, run, cls = "") => h("button", { type: "button", class: `ib m-tool ${cls}`, "aria-label": label, title: label, onclick: run }, icon(k));
const grip = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>'; return s; };
const handle = (key, name, up, down, kind) => h("button", { type: "button", class: "m-grip", "data-key": key, "aria-label": `${name} 옮기기 (끌거나 위아래 화살표 키)`, onkeydown: (e) => { const d = { ArrowUp: up, ArrowDown: down }[e.key]; if (d) { e.preventDefault(); d(); } }, onpointerdown: (e) => drag(e, key, kind) }, grip());
function nameInput(key, value, aria, check, apply) {
  const b = bad.get(key), p = h("p", { class: "err", role: "alert", hidden: !b }, b?.msg ?? "");
  const i = h("input", { type: "text", class: `m-name${b ? " is-error" : ""}`, "aria-label": aria, value: b?.value ?? value, autocomplete: "off", spellcheck: false, enterKeyHint: "done" });
  i.onkeydown = (e) => { if (e.isComposing) return; if (e.key === "Enter") { e.preventDefault(); i.blur(); } if (e.key === "Escape") { i.value = value; i.blur(); } };
  i.onblur = () => {
    const v = i.value.trim(); if (v === value) { i.value = value; if (bad.delete(key)) { i.classList.remove("is-error"); p.hidden = true; drawBar(); } return; }
    const msg = check(v);
    if (msg) { bad.set(key, { value: v, msg }); i.classList.add("is-error"); p.textContent = msg; p.hidden = false; drawBar(); return; }
    // 목록을 다시 그리지 않는다. 이름을 고치다가 바로 다른 버튼을 눌러도 그 클릭이 살아 있어야 한다
    bad.delete(key); i.classList.remove("is-error"); p.hidden = true; i.value = v; past.push(copy(S)); apply(v);
    for (const b of i.closest(".m-row").querySelectorAll("button")) for (const a of ["aria-label", "title"]) if (b.getAttribute(a)?.startsWith(value)) b.setAttribute(a, v + b.getAttribute(a).slice(value.length));
    value = v; drawBar();
  };
  return [i, p];
}
function catRow(c, { private: pv }) {
  const [i, p] = nameInput(c.id, c.name, "카테고리 이름", (v) => checkName(v, S.entries, c), (v) => { const { e, i } = spot(c.id); e.items[i].name = v; });
  return h("div", { class: "m-item", "data-id": c.id }, h("div", { class: "m-row" }, handle(c.id, c.name, () => step(c.id, -1), () => step(c.id, 1), "cat"), i, !pv && h("code", { class: "m-slug" }, `/${c.slug}/`), h("b", { class: "m-n" }, c.isNew ? "새로" : pv ? count(c.id) + own(c.id) : count(c.id)), pv ? tool("unlock", `${c.name} 공개로`, () => open(c.id)) : tool("lock", `${c.name} 비공개로`, () => act(() => { box().items.push(take(c.id)); }, c.id)), tool("trash", `${c.name} 삭제`, () => remove(c), "m-del")), p);
}
function card(e) {
  if (e.private) return h("div", { class: "m-card", "data-gid": e.gid }, h("div", { class: "m-row m-row--g" }, h("span", { class: "m-lock" }, icon("lock")), h("span", { class: "m-name m-fixed" }, e.title), tool("plus", "새 비공개 카테고리", () => { form = { at: e.gid }; draw(); })), e.items.map((c) => catRow(c, e)), form?.at === e.gid && newForm());
  const [i, p] = nameInput(e.gid, e.title, "그룹 이름", (v) => checkTitle(v, S.entries, e), (v) => { S.entries.find((x) => x.gid === e.gid).title = v; });
  return h("div", { class: "m-card", "data-gid": e.gid }, h("div", { class: "m-row m-row--g" }, handle(e.gid, e.title, () => stepGroup(e.gid, -1), () => stepGroup(e.gid, 1), "group"), i, tool("plus", `${e.title} 아래에 새 카테고리`, () => { form = { at: e.gid }; draw(); }), tool("trash", `${e.title} 그룹 삭제`, () => ungroup(e), "m-del")), p,
    e.items.map((c) => catRow(c, e)), !e.items.length && form?.at !== e.gid && h("p", { class: "m-empty" }, "카테고리를 끌어 넣거나 +로 추가하세요"), form?.at === e.gid && newForm());
}

/* 추가 */
function newForm() {
  const group = form.kind === "group", pv = form.at === "private", n = h("input", { type: "text", class: "c-in", "aria-label": group ? "그룹 이름" : "카테고리 이름", placeholder: group ? "그룹 이름" : "이름", autocomplete: "off", spellcheck: false }), s = h("input", { type: "text", "aria-label": "카테고리 주소", placeholder: "영문 주소", autocomplete: "off", spellcheck: false });
  const slug = h("label", { class: "f-slug" }, h("span", { class: "f-slug__pre" }, "/"), s, h("span", { class: "f-slug__pre" }, "/글-주소/")), err = h("p", { class: "err", role: "alert", hidden: true }); let touched = false;
  n.oninput = () => { if (!touched) s.value = autoSlug(n.value); }; s.oninput = () => { touched = Boolean(s.value); };
  const cancel = () => { form = null; draw(); };
  const add = () => {
    const name = n.value.trim(), at = form.at, sl = s.value.trim();
    const e = group ? { name: checkTitle(name, S.entries) } : pv ? { name: checkName(name, S.entries) } : { name: checkName(name, S.entries), slug: checkNew({ name, slug: sl }, S.entries, S.gone).slug };
    if (!group && !at && !e.name && S.entries.some((x) => x.title.toLowerCase() === name.toLowerCase())) e.name = "같은 이름의 그룹이 있습니다";
    n.classList.toggle("is-error", Boolean(e.name)); slug.classList.toggle("is-error", Boolean(!e.name && e.slug)); err.textContent = e.name || e.slug || ""; err.hidden = !err.textContent;
    if (err.textContent) { (e.name ? n : s).focus(); return; }
    const key = group ? `g${++serial}` : `+${++serial}`; form = null;
    act(() => {
      if (group) { S.entries.splice(-1, 0, { gid: key, title: name, items: [] }); return; }
      const c = { id: key, isNew: true, name, slug: pv ? "" : sl, dir: pv ? "" : sl }, g = S.entries.find((x) => x.gid === at);
      if (g) g.items.push(c); else S.entries.splice(-1, 0, { gid: `g${++serial}`, title: name, items: [c] });
    }, key);
  };
  queueMicrotask(() => { document.querySelector(".toast")?.remove(); n.focus(); el.scrollIntoView({ block: "nearest" }); });
  const el = h("div", { class: "c-form", onkeydown: (e) => { if (e.isComposing) return; if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); add(); } if (e.key === "Escape") cancel(); } }, n, !group && !pv && slug, err, h("div", { class: "row" }, h("button", { type: "button", class: "btn btn--quiet", onclick: cancel }, "취소"), h("button", { type: "button", class: "btn", onclick: add }, "추가")));
  return el;
}

/* 삭제 */
function modal(label, ...kids) {
  const box = h("div", { class: "dlg__in" }, ...kids), dlg = h("dialog", { class: "dlg", "aria-label": label }, box);
  dlg.addEventListener("close", () => dlg.remove()); document.body.append(dlg); dlg.showModal(); return { dlg, box };
}
// 비공개 카테고리를 공개로. 공개 메뉴에는 영문 주소가 필요하다. 안에 있던 비공개 글은 그대로 비공개다
function open(id, gid, before) {
  const { e, i } = spot(id), c = e.items[i], m = own(id), rest = S.entries.filter((x) => !x.private && x.gid !== e.gid), ready = c.slug && !checkNew({ name: c.name, slug: c.slug }, S.entries.map((x) => ({ ...x, items: x.items.filter((y) => y.id !== id) })), S.gone).slug;
  const same = rest.find((x) => x.title.toLowerCase() === c.name.toLowerCase()); gid ??= same?.gid;
  const sel = h("select", { class: "c-in", "aria-label": "넣을 그룹" }, rest.map((x) => h("option", { value: x.gid, selected: x.gid === gid }, x.title)), !same && h("option", { value: "", selected: !gid }, `새 그룹 (${c.name})`));
  const s = h("input", { type: "text", "aria-label": "카테고리 주소", placeholder: "영문 주소", value: c.slug || autoSlug(c.name), autocomplete: "off", spellcheck: false }), slug = h("label", { class: "f-slug" }, h("span", { class: "f-slug__pre" }, "/"), s, h("span", { class: "f-slug__pre" }, "/글-주소/")), err = h("p", { class: "err", role: "alert", hidden: true });
  const run = () => {
    const sl = s.value.trim(), no = checkNew({ name: c.name, slug: sl }, S.entries.map((x) => ({ ...x, items: x.items.filter((y) => y.id !== id) })), S.gone).slug;
    if (no) { err.textContent = no; err.hidden = false; slug.classList.add("is-error"); s.focus(); return; }
    dlg.close(); act(() => { const x = take(id), g = S.entries.find((y) => y.gid === sel.value); Object.assign(x, { slug: sl, dir: x.dir || sl }); if (g) { const at = g.items.findIndex((y) => y.id === before); g.items.splice(at < 0 ? g.items.length : at, 0, x); } else S.entries.splice(-1, 0, { gid: `g${++serial}`, title: x.name, items: [x] }); }, id);
  };
  const { dlg } = modal("카테고리 공개", h("h2", {}, `‘${c.name}’ 공개로 바꾸기`), m > 0 && h("p", {}, `안에 있는 비공개 글 ${m}개는 계속 비공개입니다.`), h("label", { class: "field" }, h("span", { class: "field__label" }, "그룹"), sel), !ready && h("div", { class: "field" }, h("span", { class: "field__label" }, "주소"), slug), err,
    h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "취소"), h("button", { type: "button", class: "btn btn--main", onclick: run }, "공개로")));
}
const undoToast = (msg) => { toast(msg); document.querySelector(".toast").append(h("button", { type: "button", onclick: undo }, "되돌리기")); };
function remove(c) {
  const m = own(c.id), mine = m > 0 || data.posts.some((p) => { const from = categoryOf(p.text); return from && before.some((e) => catsOf([e]).some((x) => x.id === from)) && finalOf(from, S.entries, S.gone)?.id === c.id; }), n = count(c.id);
  const drop = (to) => act(() => { const x = take(c.id); if (!x.isNew || mine) S.gone[c.id] = { ...x, to }; if (to) try { result(); } catch (e) { return e.message; } });
  if (!mine) { bad.delete(c.id); if (drop(null)) undoToast(`‘${c.name}’ 카테고리를 뺐습니다`); return; }
  const others = catsOf(S.entries).filter((x) => x !== c && x.id !== c.id); if (!others.length) { toast("글을 옮길 다른 카테고리가 없습니다"); return; }
  const sel = h("select", { class: "c-in", "aria-label": "글을 옮길 카테고리" }, h("option", { value: "" }, "옮길 카테고리 고르기"), S.entries.map((e) => { const l = e.private && n ? [] : e.items.filter((x) => x.id !== c.id); return l.length > 0 && h("optgroup", { label: e.title }, l.map((x) => h("option", { value: x.id }, x.name))); }));
  const ok = h("button", { type: "button", class: "btn btn--main", disabled: true, onclick: () => { const to = sel.value; dlg.close(); bad.delete(c.id); if (drop(to)) undoToast(`${amounts(n, m)}를 ‘${finalOf(to, S.entries, S.gone).name}’로 옮깁니다`); } }, "옮기고 삭제"); sel.onchange = () => { ok.disabled = !sel.value; };
  const { dlg } = modal("카테고리 삭제", h("h2", {}, `‘${c.name}’ 삭제`), h("p", {}, `${amounts(n, m)}를 다른 카테고리로 옮깁니다. 글은 지워지지 않고 주소도 그대로입니다.`), sel, h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "취소"), ok));
}
function ungroup(e) {
  const drop = (to) => act(() => { const i = S.entries.findIndex((x) => x.gid === e.gid), [x] = S.entries.splice(i, 1); if (to) { S.entries.find((g) => g.gid === to).items.push(...x.items); S.dead[e.gid] = to; } });
  if (!e.items.length) { bad.delete(e.gid); if (drop(null)) undoToast(`‘${e.title}’ 그룹을 뺐습니다`); return; }
  const others = S.entries.filter((x) => x.gid !== e.gid && !x.private); if (!others.length) { toast("카테고리를 옮길 다른 그룹이 없습니다"); return; }
  const names = e.items.map((c) => c.name).join(", "), sel = h("select", { class: "c-in", "aria-label": "카테고리를 옮길 그룹" }, h("option", { value: "" }, "옮길 그룹 고르기"), others.map((x) => h("option", { value: x.gid }, x.title)));
  const ok = h("button", { type: "button", class: "btn btn--main", disabled: true, onclick: () => { const to = sel.value; dlg.close(); bad.delete(e.gid); if (drop(to)) undoToast(`카테고리를 ‘${S.entries.find((g) => g.gid === to).title}’로 옮겼습니다`); } }, "옮기고 삭제"); sel.onchange = () => { ok.disabled = !sel.value; };
  const { dlg } = modal("그룹 삭제", h("h2", {}, `‘${e.title}’ 그룹 삭제`), h("p", {}, `안에 있는 카테고리(${names})를 다른 그룹으로 옮깁니다. 카테고리와 글은 그대로입니다.`), sel, h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "취소"), ok));
}
const undo = () => { document.querySelector(".toast")?.remove(); if (!past.length) return; S = past.pop(); form = null; bad.clear(); draw(); };

/* 순서: 화살표 키 */
function step(id, d) {
  act(() => {
    const { e, i } = spot(id), next = S.entries[S.entries.indexOf(e) + d];
    if (i + d >= 0 && i + d < e.items.length) e.items.splice(i + d, 0, e.items.splice(i, 1)[0]);
    else if (next && !next.private && !e.private) { const [c] = e.items.splice(i, 1); d < 0 ? next.items.push(c) : next.items.unshift(c); }
  }, id);
}
const stepGroup = (gid, d) => act(() => { const i = S.entries.findIndex((e) => e.gid === gid); if (S.entries[i + d] && !S.entries[i + d].private) S.entries.splice(i + d, 0, S.entries.splice(i, 1)[0]); }, gid);

/* 순서: 끌기 */
const line = h("div", { class: "m-line", hidden: true });
function drag(e, key, kind) {
  if (e.button) return; const g = e.currentTarget, el = kind === "group" ? g.closest(".m-card") : g.closest(".m-item"), y0 = e.clientY + scrollY; let on = false, drop = null, y = e.clientY, raf = 0;
  g.setPointerCapture(e.pointerId);
  const secret = spot(key)?.e.private; // 끌어서는 공개와 비공개를 넘나들지 않는다
  const mid = (x) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; };
  const find = () => {
    const cards = [...list.querySelectorAll(":scope > .m-card[data-gid]")].filter((x) => x !== el && (x.dataset.gid === "private") === Boolean(secret)), box = list.getBoundingClientRect();
    if (kind === "cat") { // 가장 가까운 그룹 안으로
      const far = (x) => { const r = x.getBoundingClientRect(); return Math.max(r.top - y, y - r.bottom, 0); }, c = cards.reduce((a, b) => (far(b) < far(a) ? b : a));
      const items = [...c.querySelectorAll(".m-item")].filter((x) => x !== el), next = items.find((x) => mid(x) > y), at = next ? next.getBoundingClientRect().top : (items.at(-1) ?? c.querySelector(".m-row")).getBoundingClientRect().bottom;
      return { gid: c.dataset.gid, next: next?.dataset.id, y: at - box.top, inset: 14 };
    }
    const next = cards.find((x) => mid(x) > y);
    return { next: next?.dataset.gid, y: (next ? next.getBoundingClientRect().top - 5 : (cards.at(-1)?.getBoundingClientRect().bottom ?? box.top) + 5) - box.top, inset: 0 };
  };
  const paint = () => {
    el.style.transform = `translateY(${y + scrollY - y0}px)`; drop = find(); line.hidden = false; line.style.top = `${drop.y}px`; line.style.left = line.style.right = `${drop.inset}px`;
    const edge = y < 70 ? -8 : y > innerHeight - 110 ? 8 : 0; if (edge) scrollBy(0, edge); raf = on ? requestAnimationFrame(paint) : 0;
  };
  const move = (ev) => { y = ev.clientY; if (!on && Math.abs(y + scrollY - y0) > 4) { on = true; el.classList.add("is-drag"); paint(); } };
  const end = (ev) => {
    g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", end); g.removeEventListener("pointercancel", end); cancelAnimationFrame(raf); line.hidden = true;
    if (!on) return; on = false; y = ev.clientY; drop = find(); if (ev.type === "pointercancel") { draw(key); return; }
    act(() => {
      if (kind === "group") { const [x] = S.entries.splice(S.entries.findIndex((x) => x.gid === key), 1), i = S.entries.findIndex((x) => x.gid === drop.next); S.entries.splice(i < 0 ? S.entries.length - 1 : i, 0, x); return; }
      const c = take(key), t = S.entries.find((x) => x.gid === drop.gid), i = t.items.findIndex((x) => x.id === drop.next); t.items.splice(i < 0 ? t.items.length : i, 0, c);
    }, key);
  };
  g.addEventListener("pointermove", move); g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
}

/* 저장 */
// 블로그 사이드바에 보일 모습: 그룹 제목(숨기면 빈칸)과 글이 있는 카테고리
const nav = (entries) => JSON.stringify(entries.filter((e) => !e.private).map((e) => [e.items.length === 1 && e.items[0].name === e.title ? "" : e.title, ...e.items.filter((c) => count(c.id) > 0).map((c) => c.name)]).filter((g) => g.length > 1));
const shown = (d) => JSON.stringify([...d.querySelectorAll(".rd-side .rd-cats__group")].map((g) => [g.querySelector(".rd-cats__title")?.textContent ?? "", ...[...g.querySelectorAll("li a")].map((a) => a.firstChild.textContent)]));
async function live(want, open) {
  for (const end = Date.now() + 5 * 60_000; open() && Date.now() < end;) {
    const t = await fetch(`${BLOG}/categories/?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.text(), () => ""), d = new DOMParser().parseFromString(t, "text/html");
    if (shown(d) === want) return true;
    await new Promise((r) => setTimeout(r, 4000));
  }
  return false;
}
// 쓰던 초안이 바뀐 카테고리를 가리키고 있으면 같이 바꾼다
async function fixDrafts(entries, gone, dead) {
  const names = new Map(catsOf(before).map((c) => [c.name, finalOf(c.id, entries, gone).name])), groups = new Map(before.map((e) => { let g = e.gid; while (dead[g]) g = dead[g]; return [e.title, entries.find((x) => x.gid === g)?.title]; }));
  for (const d of await store.list()) {
    const category = names.get(d.category) ?? d.category, g = d.newCategory && groups.get(d.newCategory.group), newCategory = g && g !== d.newCategory.group ? { ...d.newCategory, group: g } : d.newCategory;
    if (category !== d.category || newCategory !== d.newCategory) await tx("readwrite", (s) => s.put({ ...d, category, newCategory, updated: Date.now() }));
  }
}
function save() {
  if (bad.size) { list.querySelector(".is-error")?.focus(); return; }
  let r; try { r = result(); } catch (e) { toast(e.message); return; }
  const hidden = (id) => data.posts.filter((p) => p.path.startsWith("_posts/__") && categoryOf(p.text) === id).length;
  const amount = (id, n) => (hidden(id) ? `글 ${n - hidden(id)}개와 숨긴 글 ${hidden(id)}개` : `글 ${n}개`);
  const items = r.notes.map(([k, v, n, to, m]) => {
    const all = [n && amount(v.split(" → ")[0], n), m && `비공개 글 ${m}개`].filter(Boolean).join("와 ");
    return h("li", {}, h("span", {}, k), h("div", {}, v, all && h("small", {}, to ? `${all}는 ${to}로` : k === "공개로" ? `${all}는 비공개로 남음` : all)));
  });
  const go = h("button", { type: "button", class: "btn btn--main", onclick: async () => {
    const want = nav(S.entries), was = seen, { entries, gone, dead } = S; dlg.oncancel = (e) => e.preventDefault();
    box.replaceChildren(h("span", { class: "spin" }), h("p", { role: "status" }, "저장하는 중입니다"));
    let commit; try { await sync();
      const drop = r.hide.length || r.secret.length ? await copyPrivate(r.hide, data, priv, r.secret) : [], files = [...r.files, ...drop]; // 비공개 저장소에 먼저 둔다
      if (files.length) ({ commit } = await saveCategories(data.head, files)); } catch (e) {
      dlg.oncancel = null; const stale = e.status === 409;
      box.replaceChildren(h("h2", {}, "저장하지 못했습니다"), h("p", {}, stale ? "그 사이 블로그가 바뀌었습니다. 새로 불러온 뒤 다시 편집해 주세요." : e.message), h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "닫기"), stale && h("button", { type: "button", class: "btn btn--main", onclick: () => { dlg.close(); load().catch((e) => toast(e.message)); } }, "새로 불러오기"), e.status === 401 && h("a", { class: "btn btn--main", href: "/auth/login?next=categories", target: "_blank", rel: "noopener" }, "다시 로그인"))); return;
    }
    await fixDrafts(entries, gone, dead).then(sync).catch(() => {}); await load(commit).catch((e) => toast(e.message)); dlg.oncancel = null;
    const note = h("p", { class: "result__live", role: "status" }, "블로그에 반영되는 중입니다. 1분쯤 걸리고, 창을 닫아도 계속됩니다."), view = h("a", { class: "btn btn--main", href: HOME, hidden: true }, "블로그에서 보기");
    box.replaceChildren(h("h2", {}, "저장했습니다"), note, h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "계속 편집"), view));
    if (!commit) { note.remove(); return; } // 비공개 쪽만 바뀌었다
    if (want === was) { note.textContent = "1분쯤 뒤 블로그에 반영됩니다."; view.hidden = false; return; } // 사이드바로는 확인할 수 없는 변경
    if (await live(want, () => dlg.isConnected)) { note.textContent = "블로그에 반영됐습니다."; view.hidden = false; view.focus(); } else if (dlg.isConnected) { note.textContent = "아직 블로그에 보이지 않습니다. 잠시 뒤 확인해 주세요."; view.hidden = false; }
  } }, "저장");
  const { dlg, box } = modal("바뀌는 내용", h("h2", {}, "바뀌는 내용"), h("ul", { class: "m-notes" }, items), !r.hide.length && r.notes.some((x) => ["이름", "삭제"].includes(x[0]) && x[2]) && h("p", { class: "m-hint" }, "글 주소는 바뀌지 않아 기존 링크와 댓글이 그대로 이어집니다."), r.hide.length > 0 && h("p", { class: "m-hint" }, `글 ${r.hide.length}개가 블로그에서 내려갑니다. 이미 공개했던 내용은 GitHub 커밋 기록에 남습니다.`), h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "더 고치기"), go));
  go.focus();
}

const state = h("span", { class: "status", role: "status" }), undoBtn = h("button", { type: "button", class: "btn btn--quiet", onclick: () => undo() }, "되돌리기"), saveBtn = h("button", { type: "button", class: "btn btn--main", onclick: () => save() }, "저장");
bar.append(state, undoBtn, saveBtn);
function drawBar() {
  const n = changes(); state.textContent = bad.size ? "고칠 이름이 있습니다" : n ? `바뀐 내용 ${n}개` : "바뀐 내용 없음";
  undoBtn.disabled = !past.length; saveBtn.disabled = !n && !bad.size;
}
function draw(focus) {
  list.replaceChildren(...S.entries.map(card), ...(form && !form.at ? [h("div", { class: "m-card m-card--form" }, newForm())] : []), line);
  if (focus) { const el = [...list.querySelectorAll(".m-grip")].find((x) => x.dataset.key === focus); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "nearest" }); }
  drawBar();
}
addEventListener("beforeunload", (e) => { if (S && past.length && changes()) e.preventDefault(); });
app.append(h("main", { class: "m" }, h("a", { class: "btn btn--quiet m-back", href: HOME }, icon("back"), "블로그로"), h("h1", {}, "카테고리 편집"), list,
  h("div", { class: "m-add" }, h("button", { type: "button", class: "btn", onclick: () => { form = { kind: "group" }; draw(); } }, icon("plus"), "그룹"), h("button", { type: "button", class: "btn", onclick: () => { form = { kind: "cat" }; draw(); } }, icon("plus"), "카테고리"))), bar);
load().catch((e) => { if (e.status === 401) location.href = "/login?next=categories"; else list.replaceChildren(h("p", { class: "err" }, e.message)); });
