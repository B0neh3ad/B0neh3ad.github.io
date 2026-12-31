// 초안 → 블로그 규칙에 맞는 파일. 브라우저(미리 검사)와 서버(최종 검사)가 같은 코드를 쓴다.
import { checkCategory, asCategory } from "./category.js";
export const SLUG = /^[a-z0-9]+(?:[-+][a-z0-9]+)*$/;
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
export const IMAGE_TYPES = Object.keys(EXT);
export const TEMP_IMAGE = /\/assets\/images\/tmp-([a-z0-9]+)/g;

export const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());

export function autoSlug(title) {
  return (title.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-").slice(0, 60).replace(/-+$/, "");
}

// 고른 카테고리. 아직 없는 카테고리면 초안에 적어 둔 것(newCategory)을 쓴다
export function findCategory(d, meta) {
  return meta.categories.find((c) => c.name === d.category) ?? (d.newCategory && d.newCategory.name === d.category ? asCategory(d.newCategory) : undefined);
}

// 비공개 카테고리의 글은 언제나 비공개다
export const isPrivate = (d, meta) => Boolean(d.private || findCategory(d, meta)?.private);
// 고치는 글의 카테고리가 그대로면 원래 주소도 그대로 둔다
const link = (d, cat) => (d.origin?.permalink && d.origin.category === d.category ? d.origin.permalink : cat?.permalink ?? null);

export function validate(d, meta) {
  const e = {};
  const str = (v) => typeof v === "string";
  if (!str(d.title) || !d.title.trim()) e.title = "제목을 입력하세요";
  else if (/[\r\n]/.test(d.title)) e.title = "제목은 한 줄이어야 합니다";
  if (!str(d.body) || !d.body.trim()) e.body = "본문을 입력하세요";
  const cat = findCategory(d, meta), priv = isPrivate(d, meta);
  if (!cat) e.category = "카테고리를 선택하세요";
  else if (cat.isNew && cat.private) { const { name } = checkCategory(d.newCategory, meta); if (name) e.category = `새 카테고리: ${name}`; }
  else if (cat.isNew && priv) e.category = "비공개 글에는 있는 카테고리나 비공개 카테고리를 골라 주세요";
  else if (cat.isNew) { const bad = Object.values(checkCategory(d.newCategory, meta))[0]; if (bad) e.category = `새 카테고리: ${bad}`; }
  if (priv) { /* 비공개 글은 주소가 없어도 된다 */ } else if (!str(d.slug) || !d.slug) e.slug = "주소를 입력하세요";
  else if (!SLUG.test(d.slug)) e.slug = "영문 소문자, 숫자, 하이픈(-)만 쓸 수 있습니다";
  else if (cat && meta.slugs.includes(`${cat.dir}/${d.slug}`)) e.slug = "이미 있는 글의 주소입니다";
  if (!Array.isArray(d.tags) || !d.tags.every((t) => str(t) && t.trim() && !/[\r\n]/.test(t))) e.tags = "태그를 확인하세요";
  const imgs = d.images ?? {};
  for (const [, id] of (str(d.body) ? d.body : "").matchAll(TEMP_IMAGE)) if (!imgs[id] || !EXT[imgs[id].type]) e.body = "올리지 못한 이미지가 있습니다";
  return e;
}

// YAML에서 따옴표 없이 써도 안전한 태그만 그대로 쓴다 (기존 글과 같은 모양)
const yamlItem = (s) => (/^[A-Za-z가-힣][\w가-힣 .+\-/]*$/.test(s) && !/^(true|false|yes|no|on|off|null|y|n)$/i.test(s) ? s : JSON.stringify(s));

// 본문의 {{ }}, {% %} 는 Jekyll이 템플릿으로 해석해 사라지거나 빌드가 깨진다. 해당 줄만 raw로 감싼다.
function escapeLiquid(body) {
  if (/\{%-?\s*raw/.test(body)) return body;
  const out = [], lines = body.split("\n"), hit = (l) => l !== undefined && /\{\{|\{%/.test(l);
  lines.forEach((l, i) => out.push(!hit(l) ? l : `${hit(lines[i - 1]) ? "" : "{% raw %}"}${l}${hit(lines[i + 1]) ? "" : "{% endraw %}"}`));
  return out.join("\n");
}

export function postUrl(d, cat) {
  if (!cat) return null;
  return (link(d, cat) ?? `/${cat.name.toLowerCase()}/:title/`).replace(":title", d.slug || "…");
}

export function frontMatter(d, cat) {
  const l = ["---", `title:  ${JSON.stringify(d.title.trim())}`, ""];
  if (d.toc) l.push("toc: true", "toc_sticky: true", "");
  l.push("categories:", `  - ${cat ? (cat.isNew ? yamlItem(cat.name) : cat.name) : ""}`);
  if (d.tags.length) l.push("tags:", ...d.tags.map((t) => `  - ${yamlItem(t.trim())}`));
  if (d.math) l.push("", "use_math: true");
  if (link(d, cat)) l.push("", `permalink: ${link(d, cat)}`);
  return [...l, "---"].join("\n");
}

export const postPath = (d, cat) => (cat ? `_posts/${cat.dir}/${d.origin?.date ?? today()}-${d.slug || "…"}.md` : null);

export function buildFile(d, meta, taken = new Set()) {
  const cat = findCategory(d, meta);
  let no = 0;
  const images = [], names = new Map();
  // 임시 이미지 이름을 기존 관례(<주소>-<번호>)로 바꾼다. 본문에서 지운 이미지는 올리지 않는다.
  const body = d.body.replace(/\r\n/g, "\n").replace(/\/assets\/images\/tmp-([a-z0-9]+)\.\w+/g, (_, id) => {
    if (!names.has(id)) {
      let file; do file = `assets/images/${d.slug.replace(/\+/g, "-")}-${++no}.${EXT[d.images[id].type]}`; while (taken.has(file.split("/").pop()));
      names.set(id, `/${file}`);
      images.push({ path: file, base64: d.images[id].base64, sha: d.images[id].sha });
    }
    return names.get(id);
  });
  return { path: postPath(d, cat), url: postUrl(d, cat), images, newCategory: cat.isNew ? d.newCategory : null, text: `${frontMatter(d, cat)}\n\n${escapeLiquid(body.trim())}\n` };
}
