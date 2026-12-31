export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el[k] = v;
    else if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k in el && k !== "list" && k !== "role") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const TEXT = { h1: "H1", h2: "H2", h3: "H3", bold: "B", italic: "I", strike: "S" };
const PATH = {
  quote: "M9 7H5v5h4v1c0 2-1 3-3 4M19 7h-4v5h4v1c0 2-1 3-3 4", ul: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01", ol: "M10 6h10M10 12h10M10 18h10M4 4.5l1.5-.5v4M3.8 15.2c.8-1.2 2.7-.6 2.2.7L3.8 19H6.2",
  link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 9h.01",
  code: "M9 8l-4 4 4 4M15 8l4 4-4 4", codeblock: "M4 5h16v14H4zM10 9.500L7.500 12l2.500 2.500M14 9.500l2.500 2.500-2.500 2.500", close: "M6 6l12 12M18 6L6 18", back: "M19 12H5M11 6l-6 6 6 6", down: "M7 10l5 5 5-5", edit: "M4 20l1-4.5L16.5 4a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.5 19 4 20z", plus: "M12 5v14M5 12h14", lock: "M7.500 11V8a4.500 4.500 0 0 1 9 0v3M5.500 11h13v9h-13z", unlock: "M7.500 11V8a4.500 4.500 0 0 1 8.700-1.600M5.500 11h13v9h-13z", trash: "M5 7h14M10 7V4.500h4V7M7 7l1 12.500h8L17 7",
};
export function icon(k) {
  if (TEXT[k]) return h("span", { class: `t-${k}` }, TEXT[k]);
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.innerHTML = `<path d="${PATH[k]}"/>`;
  return s;
}
let tm;
export function toast(msg) {
  document.querySelector(".toast")?.remove();
  document.body.append(h("div", { class: "toast", role: "status" }, msg));
  clearTimeout(tm); tm = setTimeout(() => document.querySelector(".toast")?.remove(), 3500);
}
export const clock = (ms) => new Date(ms).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
