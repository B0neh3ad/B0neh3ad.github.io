// 비공개 글. 비공개 저장소(blog-drafts)의 private/ 에 블로그 글과 같은 형식으로 둔다.
// private/posts/<날짜>-<주소>.md, private/images/<이름>(본문에서는 /assets/images/<이름>), private/categories.json
import { categoryOf } from "./menu.js";
export const CATS = "private/categories.json", postFile = (file) => `private/posts/${file}`, imageFile = (name) => `private/images/${name}`;
const REF = /\/assets\/images\/([\w.-]+\.(?:png|jpe?g|gif|webp))/g, OWN = /-\d+\.\w+$/; // OWN: 글마다 붙는 이미지 이름(<주소>-<번호>)
export const refs = (text) => [...new Set([...text.matchAll(REF)].map((m) => m[1]))];
export const catsText = (cats) => `${JSON.stringify(cats.map((c) => (c.slug ? { name: c.name, slug: c.slug } : { name: c.name })), null, 2)}\n`;
const scalar = (s) => { try { return String(JSON.parse(s)); } catch { return s.replace(/^'(.*)'$/, "$1").replace(/''/g, "'"); } };

export function parsePost(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/); if (!m) return null;
  const one = (k) => m[1].match(new RegExp(`^${k}:[ \\t]*(.+?)[ \\t]*$`, "m"))?.[1], tags = m[1].match(/^tags:[ \t]*\r?\n((?:[ \t]+-.*(?:\r?\n|$))+)/m)?.[1] ?? "";
  return { title: scalar(one("title") ?? ""), category: categoryOf(text), tags: [...tags.matchAll(/-\s+(.+)/g)].map((x) => scalar(x[1].trim())), toc: one("toc") === "true", math: one("use_math") === "true", permalink: one("permalink") ?? null, body: m[2].replace(/\{%-?\s*(?:end)?raw\s*-?%\}/g, "").trim() };
}
export function readPrivate(repo) {
  if (!repo.isPrivate) throw new Error("저장소가 공개 상태라 비공개 글을 열지 않습니다");
  const posts = (repo.posts?.entries ?? []).flatMap((f) => { const m = f.name.match(/^(\d{4}-\d\d-\d\d)-(.+)\.md$/), p = m && typeof f.object?.text === "string" && parsePost(f.object.text); return p ? [{ ...p, file: f.name, date: m[1], slug: m[2], oid: f.oid, text: f.object.text }] : []; });
  return { posts: posts.sort((a, b) => (a.file < b.file ? 1 : -1)), cats: repo.cats?.text ? JSON.parse(repo.cats.text) : [], catsOid: repo.cats?.oid ?? null, images: new Map((repo.images?.entries ?? []).map((f) => [f.name, f.oid])) };
}
// 저장할 파일과, 그 파일이 지금 이 상태일 때만 쓰라는 조건
export const expectOf = (files, priv) => Object.fromEntries(files.map(({ path }) => [path, path === CATS ? priv.catsOid : path.startsWith("private/posts/") ? priv.posts.find((p) => postFile(p.file) === path)?.oid ?? null : priv.images.get(path.split("/").pop()) ?? null]));
// 이 글만 쓰는 이미지. 다른 글이 함께 쓰는 이미지는 지우지 않는다
export const ownImages = (post, others, except = []) => refs(post.text).filter((n) => !except.includes(n) && !others.some((o) => o !== post && o.text.includes(`/assets/images/${n}`)));
export const removal = (post, priv) => [postFile(post.file), ...ownImages(post, priv.posts).filter((n) => priv.images.has(n)).map(imageFile)].map((path) => ({ path, text: null }));

// 공개 글 → 비공개. hide: [{ path, text(새 내용) }], posts: 공개 글 전체, images: Map(공개 이미지 이름 → sha)
export function hidePlan(hide, posts, images) {
  const going = new Set(hide.map((h) => h.path)), left = posts.filter((p) => !going.has(p.path)), names = [...new Set(hide.flatMap((h) => refs(h.text)))].filter((n) => images.has(n));
  const files = hide.map((h) => { const file = h.path.split("/").pop(); return { path: postFile(file), text: h.text }; });
  if (new Set(files.map((f) => f.path)).size !== files.length) throw new Error("파일 이름이 같은 글이 있어 함께 옮길 수 없습니다");
  const drop = [...hide.map((h) => h.path), ...names.filter((n) => OWN.test(n) && !left.some((p) => p.text.includes(`/assets/images/${n}`))).map((n) => `assets/images/${n}`)];
  return { files, copy: names.map((n) => ({ path: imageFile(n), sha: images.get(n) })), drop: drop.map((path) => ({ path, text: null })) };
}
