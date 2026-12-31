// 미리보기의 이미지에 마우스를 올리거나 누르면 크기 조절이 뜬다. 양옆을 끌거나 비율을 고르면 본문의 표기를 바꾼다.
import { h, toast } from "./ui.js";
import { resize } from "./image-size.js";
const STEP = 5, MIN = 10, PRESETS = [["원본", null], ["25%", 25], ["50%", 50], ["75%", 75], ["100%", 100]];

export function imageResizer(content, view, flush) {
  let img = null, drag = null, hide;
  const grip = (side) => h("span", { class: `rz__grip rz__grip--${side}`, onpointerdown: start });
  const now = h("b", { class: "rz__now" }), btns = PRESETS.map(([label, v]) => h("button", { type: "button", onclick: () => commit(v) }, label));
  const bar = h("div", { class: "rz__bar", role: "group", "aria-label": "이미지 크기" }, now, btns), box = h("div", { class: "rz", hidden: true }, grip("l"), grip("r"), bar);
  content.after(box);

  const host = () => { let p = img.parentElement; while (getComputedStyle(p).display.startsWith("inline")) p = p.parentElement; const s = getComputedStyle(p); return p.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); };
  const pct = () => (img.dataset.width?.endsWith("%") ? parseFloat(img.dataset.width) : null);
  const label = (v) => { now.textContent = v ?? ""; now.hidden = !v; };
  function place() {
    if (!img?.isConnected || !img.offsetWidth) { box.hidden = true; return; }
    const a = img.getBoundingClientRect(), b = box.offsetParent?.getBoundingClientRect() ?? content.parentElement.getBoundingClientRect();
    Object.assign(box.style, { left: `${a.left - b.left}px`, top: `${a.top - b.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  }
  function show(el) {
    clearTimeout(hide); if (drag) return;
    img = el; box.hidden = false; const w = img.dataset.width, p = pct();
    btns.forEach((x, i) => x.setAttribute("aria-pressed", String(PRESETS[i][1] === null ? !w : PRESETS[i][1] === p)));
    label(w && !PRESETS.some((x) => x[1] && x[1] === p) ? (p ? `${p}%` : `${w}px`) : null); place();
  }
  const close = () => { if (!drag) { img = null; box.hidden = true; } };
  const later = () => { clearTimeout(hide); hide = setTimeout(close, 160); };

  function commit(v) {
    const el = img, i = [...content.querySelectorAll("img")].indexOf(el), body = view.state.doc.toString();
    const c = el.dataset.at === undefined ? null : resize(body, { at: +el.dataset.at, raw: el.dataset.raw }, v ? `${v}%` : null);
    if (!c) { toast("본문이 바뀌었습니다. 다시 시도해 주세요"); flush(); close(); return; }
    if (body.slice(c.from, c.to) !== c.insert) { view.dispatch({ changes: c, userEvent: "input" }); flush(); }
    const next = content.querySelectorAll("img")[i]; if (next) show(next); else close();
  }
  function start(e) {
    if (e.button || !img) return; e.preventDefault(); e.stopPropagation();
    const g = e.currentTarget, r = img.getBoundingClientRect(), full = host(), mid = r.left + r.width / 2, off = Math.abs(e.clientX - mid) - r.width / 2, el = img, from = e.clientX;
    let v = null; drag = true; g.setPointerCapture(e.pointerId); box.classList.add("is-drag");
    const move = (m) => {
      if (v === null && Math.abs(m.clientX - from) < 3) return;
      v = Math.min(100, Math.max(MIN, Math.round((Math.abs(m.clientX - mid) - off) * 200 / full / STEP) * STEP)); el.style.width = `${v}%`; label(`${v}%`); place();
    };
    const end = (ok) => {
      g.removeEventListener("pointermove", move); g.onpointerup = g.onpointercancel = null; removeEventListener("keydown", esc, true); box.classList.remove("is-drag"); drag = null;
      if (!el.isConnected) { close(); return; }
      if (ok && v !== null) commit(v); else { const w = el.dataset.width; el.style.width = w ? (w.endsWith("%") ? w : `${w}px`) : ""; show(el); }
    };
    const esc = (k) => { if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); end(false); } };
    g.addEventListener("pointermove", move); g.onpointerup = () => end(true); g.onpointercancel = () => end(false); addEventListener("keydown", esc, true);
  }
  const target = (e) => { const el = e.target; return el.matches?.("img[data-at]") && el.naturalWidth ? el : null; };
  content.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse" && target(e)) show(target(e)); });
  content.addEventListener("pointerout", (e) => { if (e.pointerType === "mouse" && target(e)) later(); });
  box.addEventListener("pointerenter", () => clearTimeout(hide)); box.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") later(); });
  content.addEventListener("click", (e) => { const el = target(e); if (el) { e.preventDefault(); show(el); } }); // 링크가 걸린 이미지도 여기서는 이동하지 않는다
  content.addEventListener("focusin", (e) => { if (target(e)) show(target(e)); });
  content.addEventListener("keydown", (e) => {
    const el = target(e), d = { ArrowLeft: -STEP, ArrowRight: STEP }[e.key]; if (!el || !d) return; e.preventDefault(); show(el);
    const i = [...content.querySelectorAll("img")].indexOf(el); commit(Math.min(100, Math.max(MIN, Math.round((pct() ?? el.offsetWidth * 100 / host()) / STEP) * STEP + d))); content.querySelectorAll("img")[i]?.focus({ preventScroll: true });
  });
  addEventListener("pointerdown", (e) => { if (img && !box.contains(e.target) && e.target !== img) close(); });
  new ResizeObserver(() => { if (!drag) place(); }).observe(content); content.addEventListener("load", place, true);
  // 글을 다시 그리면 이미지 요소가 새것으로 바뀐다
  new MutationObserver(() => { if (img && !img.isConnected) { drag = null; close(); } }).observe(content, { childList: true });
}
