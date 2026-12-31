// 카테고리 편집 규칙. 화면의 상태(entries)와 지울 카테고리(gone)로 바뀔 파일을 계산한다.
// entries: 그룹 목록 { gid, title, items: [cat] }. 이름이 같은 카테고리 하나만 든 그룹도 똑같이 다룬다(블로그 메뉴에서만 제목을 숨긴다)
// 비공개 카테고리는 맨 끝의 { gid: "private", private: true } 에 모은다. 블로그 메뉴와 공개 저장소에는 적지 않는다
// cat: { id: 원래 이름(새 카테고리는 "+n"), isNew, name, slug, dir }   gone: { id: { ...cat, to: 글을 옮길 카테고리 id } }
import { readGroups, checkCategory, pagePath, pageText } from "./category.js";
import { CATS, catsText } from "./private.js";
export const NAV = "_data/navigation.yml";
const FM = /^---\r?\n([\s\S]*?)\r?\n---/, CAT = /^(categories:[ \t]*\r?\n[ \t]+-[ \t]*)(.+?)([ \t]*\r?)$/m;
const unquote = (s) => s.trim().replace(/^(["'])(.*)\1$/, "$2");
const yaml = (s) => (/^[A-Za-z가-힣][\w가-힣 .+\-/&]*$/.test(s) && !/ $/.test(s) && !/^(true|false|yes|no|on|off|null|y|n)$/i.test(s) ? s : JSON.stringify(s));
export const categoryOf = (text) => { const m = text.match(FM)?.[1].match(CAT); return m ? unquote(m[2]) : null; };

export const PRIVATE = "비공개";
export function readEntries(nav, posts, priv) {
  const dirs = new Map(); for (const p of posts) { const c = categoryOf(p.text), d = p.path.split("/")[1]; if (c && !/^[_.]/.test(d) && !dirs.has(c)) dirs.set(c, d); }
  const cat = (c) => ({ id: c.name, name: c.name, slug: c.slug, dir: dirs.get(c.name) ?? c.slug });
  return readGroups(nav).map((g) => ({ title: g.title, items: g.children.map(cat) })).concat(priv ? [{ gid: "private", private: true, title: PRIVATE, items: priv.cats.map((c) => ({ id: c.name, name: c.name, slug: c.slug ?? "", dir: c.slug ?? "" })) }] : []);
}
export const catsOf = (entries) => entries.flatMap((e) => e.items);
// 옮길 곳이 다시 지워졌으면 끝까지 따라간다
export const finalOf = (id, entries, gone) => { let i = id; while (gone[i]) i = gone[i].to; return catsOf(entries).find((c) => c.id === i); };

export function checkName(name, entries, self) {
  if (!name) return "이름을 입력하세요";
  if (name.length > 40 || /["\\\r\n]/.test(name)) return '40자 안쪽으로, " 와 \\ 는 빼고 적어 주세요';
  if (catsOf(entries).some((c) => c !== self && c.name.toLowerCase() === name.toLowerCase())) return "이미 있는 카테고리입니다";
  return "";
}
export function checkTitle(title, entries, self) {
  if (!title) return "그룹 이름을 입력하세요";
  if (title.length > 40 || /["\\\r\n]/.test(title)) return '40자 안쪽으로, " 와 \\ 는 빼고 적어 주세요';
  if (entries.some((e) => e !== self && e.title.toLowerCase() === title.toLowerCase())) return "이미 있는 그룹입니다";
  return "";
}
// 지운 카테고리의 주소는 옮긴 글이 계속 쓰므로 새 카테고리에 다시 내주지 않는다
export const checkNew = (c, entries, gone) => checkCategory({ ...c, group: "-" }, { groups: [], categories: [...catsOf(entries), ...Object.values(gone).filter((g) => !g.isNew).map((g) => ({ ...g, name: "" }))].map((x) => ({ name: x.name, dir: x.dir ?? "", slug: x.slug })) });

export function writeMenu(nav, entries) {
  const lines = nav.split("\n"), s = lines.findIndex((l) => /^categories:\s*$/.test(l)); let e = s;
  for (let i = s + 1; i < lines.length && !/^[^\s#]/.test(lines[i]); i++) if (lines[i].trim() && !/^#/.test(lines[i])) e = i;
  const child = (c) => [`      - title: ${JSON.stringify(c.name)}`, `        url: /categories/${c.slug}`];
  const out = entries.filter((x) => !x.private).map((x) => [`  - title: ${JSON.stringify(x.title)}`, x.items.length ? "    children:" : "    children: []", ...x.items.flatMap(child)].join("\n"));
  return [...lines.slice(0, s + 1), out.join("\n\n"), ...lines.slice(e + 1)].join("\n");
}
// 글의 카테고리만 바꾼다. 주소가 카테고리 이름에서 정해지던 글은 지금 주소를 적어 두어 링크와 댓글이 끊기지 않게 한다
export function retag(text, from, to) {
  const m = text.match(FM); if (!m || !CAT.test(m[1])) throw new Error("글의 카테고리를 읽지 못했습니다");
  let fm = m[1].replace(CAT, (_, a, b, c) => a + yaml(to) + c); const nl = m[0].includes("\r\n") ? "\r\n" : "\n";
  if (!/^permalink:/m.test(fm) && from.toLowerCase() !== to.toLowerCase()) fm += `${nl}permalink: /${from.toLowerCase()}/:title/`;
  return m[0].replace(m[1], () => fm) + text.slice(m[0].length);
}

const swap = (text, to) => text.replace(FM, (all, fm) => all.replace(fm, () => fm.replace(CAT, (_, a, b, c) => a + yaml(to) + c)));
export function plan({ nav, posts, pages, before, entries, gone, priv = { posts: [], cats: [] } }) {
  const side = (l) => new Map(l.flatMap((e) => e.items.map((c) => [c.id, Boolean(e.private)])));
  const files = [], hide = [], secret = [], notes = [], old = new Map(catsOf(before).map((c) => [c.id, c])), now = catsOf(entries), wasPriv = side(before), isPriv = side(entries), n = {}, np = {};
  const taken = new Set(posts.map((p) => p.path));
  for (const p of posts) {
    const from = categoryOf(p.text); if (!old.has(from) || wasPriv.get(from)) continue;
    n[from] = (n[from] ?? 0) + 1;
    const to = finalOf(from, entries, gone), text = to.name === from ? p.text : retag(p.text, from, to.name), [, dir, file] = p.path.split("/");
    if (isPriv.get(to.id)) { hide.push({ path: p.path, text }); continue; } // 비공개가 된 카테고리의 글은 공개 저장소에서 뺀다
    const path = to.id !== from && !/^[_.]/.test(dir) ? `_posts/${to.dir}/${file}` : p.path;
    if (path !== p.path) { if (taken.has(path)) throw new Error(`‘${to.name}’에 같은 파일 이름의 글이 있어 옮길 수 없습니다: ${file}`); taken.add(path); files.push({ path: p.path, text: null }); }
    if (path !== p.path || text !== p.text) files.push({ path, text });
  }
  // 비공개 글은 카테고리가 공개로 바뀌어도 비공개로 남는다
  for (const p of priv.posts) {
    const from = p.category; if (!old.has(from)) continue;
    np[from] = (np[from] ?? 0) + 1; const to = finalOf(from, entries, gone);
    if (to.name !== from) secret.push({ path: `private/posts/${p.file}`, text: wasPriv.get(from) ? swap(p.text, to.name) : retag(p.text, from, to.name) });
  }
  for (const c of now) {
    const o = old.get(c.id), pv = isPriv.get(c.id), more = [n[c.id] ?? 0, null, np[c.id] ?? 0];
    if (!o) { if (!pv) files.push({ path: pagePath(c), text: pageText(c) }); notes.push([pv ? "비공개 추가" : "추가", c.name]); continue; }
    if (o.name !== c.name) notes.push(["이름", `${o.name} → ${c.name}`, ...more]);
    if (pv && !wasPriv.get(c.id)) { files.push({ path: pagePath(o), text: null }); notes.push(["비공개로", c.name, ...more]); }
    else if (!pv && wasPriv.get(c.id)) { files.push({ path: pagePath(c), text: pageText(c) }); notes.push(["공개로", c.name, ...more]); }
    else if (!pv && o.name !== c.name) {
      const page = pages[pagePath(c)]; if (page === undefined) throw new Error(`${pagePath(c)} 가 없습니다`);
      files.push({ path: pagePath(c), text: page.replace(/^(title|taxonomy):.*$/gm, (_, k) => `${k}: ${JSON.stringify(c.name)}`) });
    }
  }
  for (const [id, g] of Object.entries(gone)) if (old.has(id)) { if (!wasPriv.get(id)) files.push({ path: pagePath(old.get(id)), text: null }); notes.push(["삭제", id, n[id] ?? 0, n[id] || np[id] ? finalOf(id, entries, gone).name : null, np[id] ?? 0]); }
  const list = (l) => catsText(l.find((e) => e.private)?.items ?? []); if (list(entries) !== list(before)) secret.push({ path: CATS, text: list(entries) });
  const was = before, is = entries;
  for (const g of is) { const o = was.find((x) => x.gid === g.gid); if (!o) notes.push(["그룹 추가", g.title]); else if (o.title !== g.title) notes.push(["그룹 이름", `${o.title} → ${g.title}`]); }
  for (const o of was) if (!is.some((x) => x.gid === o.gid)) notes.push(["그룹 삭제", o.title]);
  // 남은 것끼리의 순서와 소속이 달라졌는지
  const both = new Set(was.filter((o) => is.some((x) => x.gid === o.gid)).map((o) => o.gid));
  const shape = (l, keep) => JSON.stringify(l.map((e) => [e.gid, ...e.items.filter((c) => keep.has(c.id)).map((c) => c.id)]).filter((x) => x.length > 1 || both.has(x[0])));
  const keep = new Set(now.filter((c) => old.has(c.id) && wasPriv.get(c.id) === isPriv.get(c.id)).map((c) => c.id));
  if (shape(before, keep) !== shape(entries, keep)) notes.push(["순서", "메뉴의 순서나 그룹이 바뀝니다"]);
  const menu = writeMenu(nav, entries); if (menu !== writeMenu(nav, before)) files.push({ path: NAV, text: menu });
  return { files, notes, hide, secret };
}
