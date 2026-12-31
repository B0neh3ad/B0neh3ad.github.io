// 본문에 적힌 이미지 크기를 읽고 바꾼다. ![](주소){: width="50%"} 는 kramdown 표기, <img width="50%"> 는 HTML
const WIDTH = /\s*\b(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>}]+)/gi, STYLE = /\s*\bstyle\s*=\s*("|')(.*?)\1/i;
const IAL = /^\{:([^}\n]*)\}/, TAG = /<img\b[^>]*>/gi;
const bare = (s) => s.replace(WIDTH, "").replace(STYLE, (_, q, css) => { const left = css.split(";").map((x) => x.trim()).filter((x) => x && !/^(max-)?(width|height)\s*:/i.test(x)).join("; "); return left ? ` style=${q}${left}${q}` : ""; });
export function widthOf(attrs) {
  const css = attrs.match(STYLE)?.[2].match(/(?:^|;)\s*width\s*:\s*([\d.]+(?:%|px))/i)?.[1], v = css ?? attrs.match(/\bwidth\s*=\s*["']?([\d.]+(?:%|px)?)/i)?.[1];
  return v ? v.replace(/px$/, "") : null; // "50%" 또는 픽셀 수 "300"
}
// 블록 하나(원문 raw, 본문에서의 시작 위치 base)에 든 이미지들의 위치. tokens 는 marked 가 읽은 순서
export function locate(tokens, raw, base) {
  const out = []; let cur = 0;
  const find = (s) => { const i = s ? raw.indexOf(s, cur) : -1; if (i >= 0) cur = i + s.length; return i; };
  const walk = (t) => {
    if (t.type === "image") { const i = find(t.raw); out.push(i < 0 ? null : { at: base + i, raw: t.raw }); }
    else if (t.type === "html") for (const [tag] of t.raw.replace(/<!--[\s\S]*?-->/g, "").matchAll(TAG)) { const i = find(tag); out.push(i < 0 ? null : { at: base + i, raw: tag }); }
    else if (t.type === "code" || t.type === "codespan") for (const l of t.raw.split("\n")) find(l.trim()); // 코드 속에 적힌 이미지 문법은 건너뛴다
    else if (t.type === "table") [t.header, ...t.rows].flat().forEach((c) => c.tokens.forEach(walk));
    else (t.items ?? t.tokens ?? []).forEach(walk);
  };
  tokens.forEach(walk); return out;
}
// width: "50%" 또는 null(원본 크기). 바꿀 곳이 그 사이 달라졌으면 null
export function resize(body, { at, raw }, width) {
  if (body.slice(at, at + raw.length) !== raw) return null;
  if (/^<img/i.test(raw)) {
    const tag = bare(raw), insert = width ? tag.replace(/\s*\/?>$/, (end) => ` width="${width}"${end.includes("/") ? " /" : ""}>`) : tag;
    return { from: at, to: at + raw.length, insert };
  }
  const from = at + raw.length, old = body.slice(from).match(IAL), rest = old ? bare(` ${old[1]}`).trim() : "", inner = [rest, width && `width="${width}"`].filter(Boolean).join(" ");
  return { from, to: from + (old?.[0].length ?? 0), insert: inner ? `{: ${inner}}` : "" };
}
