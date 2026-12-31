// 서버(src/worker.js)와 주고받는 부분. 글 목록과 초안의 해석은 여기서 한다.
export const BLOG = "https://b0neh3ad.github.io";
import { readGroups } from "./category.js";
import { readPrivate, expectOf, hidePlan } from "./private.js";

export async function api(path, body) {
  let r;
  try { r = await fetch(`/api${path}`, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw Object.assign(new Error("서버에 연결하지 못했습니다"), { status: 0 }); }
  if (r.ok) return r;
  const j = await r.json().catch(() => ({}));
  throw Object.assign(new Error(r.status === 401 ? "로그인이 만료됐습니다" : j.error ?? "요청을 처리하지 못했습니다"), { status: r.status });
}
export const upload = async (to, base64) => (await (await api(`/upload/${to}`, { content: base64, encoding: "base64" })).json()).sha;
async function query(path) {
  const j = await (await api(path)).json();
  if (j.errors || !j.data?.repository) throw new Error("GitHub 저장소를 읽지 못했습니다");
  return j.data.repository;
}

/* 카테고리는 실제 글에서 읽는다: 표시 이름 → 폴더, permalink 규칙 */
export async function loadMeta() {
  const cats = new Map(), tags = new Map(), slugs = [], repo = await query("/posts"), root = repo.object;
  if (!root) throw new Error("블로그의 글을 읽지 못했습니다");
  for (const dir of root.entries) {
    if (/^[_.]/.test(dir.name)) continue;
    for (const f of dir.object?.entries ?? []) {
      const m = f.name.match(/^\d{4}-\d\d-\d\d-(.+)\.md$/); if (!m) continue;
      const fm = f.object?.text?.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
      const list = (k) => [...(fm.match(new RegExp(`^${k}:[ \\t]*\\r?\\n((?:[ \\t]+-.*(?:\\r?\\n|$))+)`, "m"))?.[1] ?? "").matchAll(/-\s+(.+)/g)].map((x) => x[1].trim().replace(/^["']|["']$/g, ""));
      const name = list("categories")[0]; if (!name) continue;
      const c = cats.get(name) ?? { name, dir: dir.name, count: 0, permalink: null }; c.count++;
      const pl = fm.match(/^permalink:\s*(\/\S*:title\/)\s*$/m)?.[1]; if (pl) c.permalink = pl;
      cats.set(name, c); slugs.push(`${dir.name}/${m[1]}`);
      for (const t of list("tags")) tags.set(t, (tags.get(t) ?? 0) + 1);
    }
  }
  // 메뉴에는 있지만 아직 글이 없는 카테고리도 고를 수 있게 한다
  const groups = readGroups(repo.nav.text);
  for (const g of groups) for (const c of g.children) {
    const x = cats.get(c.name) ?? { name: c.name, dir: c.slug, count: 0, permalink: c.slug === c.name.toLowerCase() ? null : `/${c.slug}/:title/` };
    // 이름을 바꾸거나 글을 옮긴 카테고리에는 옛 주소를 적어 둔 글이 섞여 있다. 새 글의 주소는 메뉴의 주소로 정한다
    x.permalink = c.slug === c.name.toLowerCase() ? null : `/${c.slug}/:title/`; x.slug = c.slug; x.group = g.title; cats.set(c.name, x);
  }
  return { groups, categories: [...cats.values()].sort((a, b) => b.count - a.count), tags: [...tags].sort((a, b) => b[1] - a[1]).map(([t]) => t), slugs };
}

/* 카테고리 편집: 메뉴, 글, 카테고리 페이지의 원문과 그때의 커밋 */
export async function loadCategories() {
  const r = await query("/categories"), posts = [], pages = {};
  if (!r.ref || !r.nav?.text || !r.pages || !r.object) throw new Error("블로그의 카테고리를 읽지 못했습니다");
  for (const d of r.object.entries) for (const f of d.object?.entries ?? []) if (typeof f.object?.text === "string") posts.push({ path: `_posts/${d.name}/${f.name}`, text: f.object.text });
  for (const f of r.pages.entries) pages[`_pages/categories/${f.name}`] = f.object?.text;
  const images = new Map((r.images?.entries ?? []).map((f) => [f.name, f.oid]));
  return { images, head: r.ref.target.oid, nav: r.nav.text, posts, pages };
}
export const saveCategories = async (base, files) => (await api("/categories", { base, files })).json();

/* 비공개 글 */
export const loadPrivate = async () => readPrivate(await query("/private"));
export const savePrivate = async (files, priv, message, expect) => (await api("/private", { files, message, expect: { ...expectOf(files, priv), ...expect } })).json();
// 공개 → 비공개: 비공개 저장소에 먼저 복사하고, 공개 저장소에서 지울 파일을 돌려준다
export async function copyPrivate(hide, { posts, images }, priv, extra = []) {
  const h = hidePlan(hide, posts, images);
  for (const i of h.copy) if (!priv.images.has(i.path.split("/").pop())) await upload("drafts", await toBase64(await (await api(`/blog/blob/${i.sha}`)).blob()));
  const files = [...h.files, ...h.copy, ...extra]; if (files.length) await savePrivate(files, priv, hide.length ? "Make private" : "Edit private categories");
  return h.drop;
}

/* 초안 파일: drafts/<id>/index.md + 이미지. 값은 JSON으로 적는다(YAML의 부분집합이라 GitHub에서도 front matter로 읽힌다) */
const META = ["title", "category", "tags", "slug", "slugTouched", "toc", "math", "newCategory", "private", "origin", "updated"], IMG = /^tmp-([a-z0-9]+)\.(png|jpeg|gif|webp)$/;
export const draftText = (d) => `---\n${META.map((k) => `${k}: ${JSON.stringify(d[k] ?? null)}`).join("\n")}\n---\n${d.body}`;
function parseDraft(id, text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/); if (!m) return null;
  try {
    const d = { id, body: m[2] };
    for (const l of m[1].split("\n")) { const i = l.indexOf(": "), k = l.slice(0, i); if (META.includes(k)) d[k] = JSON.parse(l.slice(i + 2)); }
    return typeof d.title === "string" && Array.isArray(d.tags) && Number.isFinite(d.updated) ? d : null;
  } catch { return null; }
}
const blob = async (sha) => (await api(`/drafts/blob/${sha}`)).blob();
export async function listDrafts() {
  const r = await query("/drafts");
  // 읽지 못한 것을 '글이 없음'으로 착각하면 기기의 글을 지우게 되므로 반드시 실패로 처리한다
  if (!r.ref) throw new Error("초안 저장소를 읽지 못했습니다");
  if (!r.isPrivate) throw new Error("초안 저장소가 공개 상태라 저장하지 않습니다");
  const out = [];
  for (const dir of r.ref.target.tree.entries.find((e) => e.name === "drafts")?.object?.entries ?? []) {
    const files = dir.object?.entries ?? [], index = files.find((f) => f.name === "index.md");
    if (!/^[a-z0-9]{4,16}$/.test(dir.name) || !index) continue;
    const d = parseDraft(dir.name, index.object.isTruncated ? await (await blob(index.oid)).text() : index.object.text ?? "");
    if (!d) throw new Error(`drafts/${dir.name}/index.md 를 해석하지 못했습니다`);
    out.push({ ...d, sha: index.oid, images: files.flatMap((f) => { const m = f.name.match(IMG); return m ? [{ key: m[1], type: `image/${m[2]}`, sha: f.oid }] : []; }) });
  }
  return out;
}
export const toBase64 = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(",") + 1)); r.onerror = () => no(r.error); r.readAsDataURL(b); });
export const draftImage = async (sha) => toBase64(await blob(sha));

export async function saveDraft(d, base) {
  const images = {};
  for (const [, key] of d.body.matchAll(/\/assets\/images\/tmp-([a-z0-9]+)\./g)) {
    const img = d.images[key]; if (!img) continue;
    img.sha ??= await upload("drafts", img.base64); // 한 번 올린 이미지는 다시 올리지 않는다
    images[`tmp-${key}.${img.type.split("/")[1]}`] = img.sha;
  }
  return (await api(`/drafts/${d.id}`, { text: draftText(d), title: d.title, images, base })).json();
}
export const deleteDraft = async (id, base, title) => (await api(`/drafts/${id}/delete`, { base, title })).json();
