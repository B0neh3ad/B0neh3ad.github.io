// 카테고리 규칙. 블로그에서 카테고리 하나는 세 곳으로 이루어진다:
// 글 폴더(_posts/<주소>), 카테고리 페이지(_pages/categories), 메뉴(_data/navigation.yml). 브라우저와 서버가 같이 쓴다.
const line = (s) => typeof s === "string" && s.trim() === s && s.length > 0 && s.length <= 40 && !/["\\\r\n]/.test(s);
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED = ["categories", "tags", "assets", "about", "resume", "page"];
const unquote = (s) => s.trim().replace(/^(["'])(.*)\1$/, "$2");

// navigation.yml의 categories 부분만 읽는다. lines: 원본 줄, end: 부분이 끝나는 줄, last: 묶음의 마지막 줄
function scan(text) {
  const lines = text.split("\n"), start = lines.findIndex((l) => /^categories:\s*$/.test(l)), groups = [];
  if (start < 0) throw new Error("메뉴 파일에서 카테고리를 찾지 못했습니다");
  let end = start;
  for (let i = start + 1; i < lines.length && !/^[^\s#]/.test(lines[i]); i++) {
    const g = lines[i].match(/^  - title:\s*(.+)$/), c = lines[i].match(/^      - title:\s*(.+)$/), u = lines[i].match(/^        url:\s*(.+)$/), now = groups.at(-1);
    if (g) groups.push({ title: unquote(g[1]), children: [], last: i });
    else if (c && now) now.children.push({ name: unquote(c[1]), url: "" });
    else if (u && now?.children.length) now.children.at(-1).url = unquote(u[1]);
    if (lines[i].trim() && !/^#/.test(lines[i])) { end = i; if (groups.length) groups.at(-1).last = i; }
  }
  return { lines, end, groups };
}
export const readGroups = (text) => scan(text).groups.map(({ title, children }) => ({ title, children: children.map((c) => ({ name: c.name, slug: c.url.replace(/\/$/, "").split("/").pop() })) }));

export function addToMenu(text, { name, slug, group }) {
  const { lines, end, groups } = scan(text), g = groups.find((x) => x.title === group);
  const child = [`      - title: ${JSON.stringify(name)}`, `        url: /categories/${slug}`];
  if (g) lines.splice(g.last + 1, 0, ...child);
  else lines.splice(end + 1, 0, "", `  - title: ${JSON.stringify(group)}`, "    children:", ...child);
  return lines.join("\n");
}
export const pagePath = (c) => `_pages/categories/category-${c.slug}.md`;
export const pageText = (c) => `---\ntitle: ${JSON.stringify(c.name)}\npermalink: /categories/${c.slug}/\nlayout: category\nauthor_profile: true\ntaxonomy: ${JSON.stringify(c.name)}\n---\n`;
// 이름만으로 글 주소가 정해지지 않으면(한글, 빈칸, 기호) 글마다 주소 규칙을 적는다. Git & Github와 같은 방식
export const asCategory = (c) => (c.private ? { name: c.name, dir: "", count: 0, permalink: null, isNew: true, private: true, group: c.group } : { name: c.name, dir: c.slug, count: 0, permalink: c.slug === c.name.toLowerCase() ? null : `/${c.slug}/:title/`, isNew: true, group: c.group });

// group === name 이면 묶음 없이 메뉴에 바로 놓인다 (AI, etc와 같은 모양)
export function checkCategory(c, { categories, groups }) {
  const e = {}, low = (s) => s.toLowerCase();
  if (!c?.name) e.name = "이름을 입력하세요";
  else if (!line(c.name)) e.name = '40자 안쪽으로, " 와 \\ 는 빼고 적어 주세요';
  else if (categories.some((x) => low(x.name) === low(c.name))) e.name = "이미 있는 카테고리입니다";
  if (!c?.slug) e.slug = "영문 주소를 적어 주세요";
  else if (!SLUG.test(c.slug) || c.slug.length > 40) e.slug = "영문 소문자, 숫자, 하이픈(-)만 쓸 수 있습니다";
  else if (RESERVED.includes(c.slug) || categories.some((x) => low(x.dir) === c.slug || x.slug === c.slug)) e.slug = "이미 쓰고 있는 주소입니다";
  if (!c?.group) e.group = "묶음 이름을 적어 주세요";
  else if (!line(c.group)) e.group = '40자 안쪽으로, " 와 \\ 는 빼고 적어 주세요';
  else if (c.group === c.name && groups.some((g) => low(g.title) === low(c.name))) e.group = "같은 이름의 묶음이 있습니다";
  return e;
}
