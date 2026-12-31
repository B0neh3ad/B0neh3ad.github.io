// GitHub 저장소 읽기·쓰기. 권한은 로그인한 사용자의 토큰이고, GitHub App이 설치된 두 저장소에만 닿는다.
import { readGroups, addToMenu, pagePath, pageText, checkCategory } from "../client/category.js";
export const fail = (code, message) => Object.assign(new Error(message), { code });
const ID = /^[a-z0-9]{4,16}$/, SHA = /^[0-9a-f]{40}$/, IMG = /^tmp-[a-z0-9]+\.(png|jpeg|gif|webp)$/;
const POST = /^_posts\/([\w-]+)\/(\d{4}-\d\d-\d\d)-([a-z0-9]+(?:[-+][a-z0-9]+)*)\.md$/, POST_IMG = /^assets\/images\/([a-z0-9-]+\.(?:png|jpg|gif|webp))$/;
const EDITABLE = /^(_posts\/[\w-]+\/[^/]+\.md|_pages\/categories\/category-[a-z0-9-]+\.md|_data\/navigation\.yml)$/;
const REMOVABLE = /^assets\/images\/[\w.-]+\.(png|jpe?g|gif|webp)$/, PRIVATE = /^private\/(posts\/\d{4}-\d\d-\d\d-[^/]+\.md|categories\.json)$/, PRIVATE_IMG = /^private\/images\/[\w.-]+\.(png|jpe?g|gif|webp)$/;
const blobSha = async (text) => {
  const b = new TextEncoder().encode(text), head = new TextEncoder().encode(`blob ${b.length}\0`), all = new Uint8Array(head.length + b.length);
  all.set(head); all.set(b, head.length);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-1", all))].map((x) => x.toString(16).padStart(2, "0")).join("");
};

// request(method, path, body, accept) -> Response
export function github({ request, blogRepo, draftsRepo }) {
  const raw = async (...a) => {
    const r = await request(...a);
    if (r.status === 401) throw fail(401, "로그인이 만료됐습니다");
    return r;
  };
  const rest = async (method, path, body) => {
    const r = await raw(method, path, JSON.stringify(body));
    if (!r.ok) throw Object.assign(new Error(`${method} ${path} ${r.status}`), { status: r.status });
    return r.json();
  };
  const split = (repo) => { const [owner, name] = repo.split("/"); return { owner, name }; };
  const gql = (query, variables) => raw("POST", "/graphql", JSON.stringify({ query, variables }));
  const graphql = async (query, variables) => {
    const r = await gql(query, variables);
    if (!r.ok) throw new Error(`graphql ${r.status}`);
    const j = await r.json(); if (j.errors) throw new Error(j.errors[0].message);
    if (!j.data.repository?.ref) throw new Error("repository not readable"); // 읽지 못한 것을 '없음'으로 착각하지 않는다
    return j.data.repository;
  };
  const NAV = "_data/navigation.yml", HEAD = `ref(qualifiedName:"refs/heads/main"){target{oid ... on Commit{tree{oid}}}}`;
  const secret = (r) => { if (!r.isPrivate) throw fail(502, "초안 저장소가 공개 상태라 저장하지 않습니다"); };

  // 커밋 하나를 만든다. 그 사이 main이 움직였으면 GitHub이 ref 변경을 거부한다(강제로 덮어쓰지 않음).
  async function commit(repo, ref, message, tree) {
    const t = await rest("POST", `/repos/${repo}/git/trees`, { base_tree: ref.target.tree.oid, tree });
    const c = await rest("POST", `/repos/${repo}/git/commits`, { message, tree: t.sha, parents: [ref.target.oid] });
    try { await rest("PATCH", `/repos/${repo}/git/refs/heads/main`, { sha: c.sha, force: false }); }
    catch (e) { throw e.status === 422 || e.status === 409 ? Object.assign(e, { moved: true }) : e; }
    return c.sha;
  }
  // main이 움직였다면 처음부터 다시 읽고 검사한 뒤 한 번 더 시도한다
  const retry = async (fn) => { try { return await fn(); } catch (e) { if (!e.moved) throw e; return fn(); } };
  const file = (path, sha) => ({ path, mode: "100644", type: "blob", sha });

  const draftState = async (id) => {
    if (!ID.test(id)) throw fail(400, "잘못된 초안");
    const r = await graphql(`query($owner:String!,$name:String!,$path:String!){repository(owner:$owner,name:$name){isPrivate ${HEAD} object(expression:$path){... on Tree{entries{name oid}}}}}`, { ...split(draftsRepo), path: `main:drafts/${id}` });
    secret(r);
    const files = r.object?.entries ?? [];
    return { ref: r.ref, files, sha: files.find((f) => f.name === "index.md")?.oid ?? null };
  };

  const privateTree = () => graphql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){isPrivate ${HEAD} cats:object(expression:"main:private/categories.json"){oid} posts:object(expression:"main:private/posts"){... on Tree{entries{name oid}}} images:object(expression:"main:private/images"){... on Tree{entries{name oid}}}}}`, split(draftsRepo));
  const listFiles = (r) => new Map([...(r.cats ? [["private/categories.json", r.cats.oid]] : []), ...["posts", "images"].flatMap((k) => (r[k]?.entries ?? []).map((f) => [`private/${k}/${f.name}`, f.oid]))]);
  const privateFiles = async () => listFiles(await privateTree());

  return {
    // 응답을 해석하지 않고 브라우저로 흘려보낸다: 무료 플랜의 CPU 10ms를 아끼고, 해석은 client/remote.js가 한다
    posts: () => gql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){nav:object(expression:"main:${NAV}"){... on Blob{text}} object(expression:"main:_posts"){... on Tree{entries{name object{... on Tree{entries{name object{... on Blob{text}}}}}}}}}}`, split(blogRepo)),
    drafts: () => gql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){isPrivate ref(qualifiedName:"refs/heads/main"){target{... on Commit{tree{entries{name object{... on Tree{entries{name object{... on Tree{entries{name oid object{... on Blob{text isTruncated}}}}}}}}}}}}}}}`, split(draftsRepo)),
    draftBlob: (sha) => { if (!SHA.test(sha)) throw fail(400, "잘못된 파일"); return raw("GET", `/repos/${draftsRepo}/git/blobs/${sha}`, undefined, "application/vnd.github.raw+json"); },
    async upload(to, body) {
      const repo = { drafts: draftsRepo, blog: blogRepo }[to]; if (!repo) throw fail(404, "없는 저장소");
      if (to === "drafts") secret(await graphql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){isPrivate ${HEAD}}}`, split(repo)));
      return raw("POST", `/repos/${repo}/git/blobs`, body);
    },

    saveDraft: (id, { text, title, images, base }) => retry(async () => {
      if (typeof text !== "string" || !text.startsWith("---\n") || !images || typeof images !== "object") throw fail(400, "초안 형식이 올바르지 않습니다");
      const now = await draftState(id), sha = await blobSha(text);
      if (now.sha === sha) return { sha };
      if (now.sha !== (base ?? null)) throw fail(409, "다른 기기에서 바뀐 글입니다");
      const dir = `drafts/${id}`, tree = [{ path: `${dir}/index.md`, mode: "100644", type: "blob", content: text }];
      for (const [name, s] of Object.entries(images)) {
        if (!IMG.test(name) || !SHA.test(s)) throw fail(400, "잘못된 이미지");
        if (now.files.find((f) => f.name === name)?.oid !== s) tree.push(file(`${dir}/${name}`, s));
      }
      // 본문에서 가리키는데 이 기기에 없는 이미지는 지우지 않는다
      for (const f of now.files) if (f.name !== "index.md" && !(f.name in images) && !text.includes(f.name)) tree.push(file(`${dir}/${f.name}`, null));
      await commit(draftsRepo, now.ref, `Save draft: ${String(title).trim() || "제목 없음"}`.slice(0, 200), tree);
      return { sha };
    }),
    removeDraft: (id, { base, title }) => retry(async () => {
      const now = await draftState(id);
      if (!now.files.length) return {};
      if (base && now.sha !== base) throw fail(409, "다른 기기에서 바뀐 글입니다");
      await commit(draftsRepo, now.ref, `Remove draft: ${String(title ?? "").trim() || id}`.slice(0, 200), now.files.map((f) => file(`drafts/${id}/${f.name}`, null)));
      return {};
    }),

    private: () => gql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){isPrivate ${HEAD} cats:object(expression:"main:private/categories.json"){... on Blob{oid text}} posts:object(expression:"main:private/posts"){... on Tree{entries{name oid object{... on Blob{text}}}}} images:object(expression:"main:private/images"){... on Tree{entries{name oid}}}}}`, split(draftsRepo)),
    blogImage: (sha) => { if (!SHA.test(sha)) throw fail(400, "잘못된 파일"); return raw("GET", `/repos/${blogRepo}/git/blobs/${sha}`, undefined, "application/vnd.github.raw+json"); },
    // files: [{ path, text | sha | null }], expect: { path: 브라우저가 본 버전 }
    savePrivate: ({ files, expect, message }) => retry(async () => {
      const ok = (f) => f && typeof f.path === "string" && (f.text === null ? PRIVATE.test(f.path) || PRIVATE_IMG.test(f.path) : PRIVATE.test(f.path) ? typeof f.text === "string" && f.text : PRIVATE_IMG.test(f.path) && SHA.test(f.sha));
      if (!Array.isArray(files) || !files.length || !files.every(ok) || !expect || new Set(files.map((f) => f.path)).size !== files.length) throw fail(400, "잘못된 요청입니다");
      const r = await privateTree(); secret(r);
      const now = listFiles(r), tree = [];
      for (const f of files) {
        const cur = now.get(f.path) ?? null, want = f.text === null ? null : f.sha ?? await blobSha(f.text);
        if (cur === want) continue; // 이미 그 상태다(다시 시도한 경우)
        if (cur !== (expect[f.path] ?? null)) throw fail(409, "다른 곳에서 바뀐 비공개 글입니다");
        tree.push(f.text ? { path: f.path, mode: "100644", type: "blob", content: f.text } : file(f.path, want));
      }
      if (tree.length) await commit(draftsRepo, r.ref, String(message || "Update private posts").slice(0, 200), tree);
      return {};
    }),
    categories: () => gql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${HEAD} nav:object(expression:"main:${NAV}"){... on Blob{text}} pages:object(expression:"main:_pages/categories"){... on Tree{entries{name object{... on Blob{text}}}}} images:object(expression:"main:assets/images"){... on Tree{entries{name oid}}} object(expression:"main:_posts"){... on Tree{entries{name object{... on Tree{entries{name object{... on Blob{text}}}}}}}}}}`, split(blogRepo)),
    // 바뀔 파일은 브라우저가 계산한다(client/menu.js). 여기서는 정해진 곳만 쓰는지, 글이 사라지지 않는지, 그 사이 블로그가 바뀌지 않았는지 본다
    async saveCategories({ base, files }) {
      if (typeof base !== "string" || !Array.isArray(files) || !files.length || !files.every((f) => f && typeof f.path === "string" && (f.text === null && REMOVABLE.test(f.path) || EDITABLE.test(f.path)) && (f.text === null || (typeof f.text === "string" && f.text)))) throw fail(400, "잘못된 요청입니다");
      const name = (f) => f.path.split("/").pop(), kept = new Set(files.filter((f) => f.text !== null && f.path.startsWith("_posts/")).map(name));
      if (new Set(files.map((f) => f.path)).size !== files.length || files.some((f) => f.text === null && f.path === NAV)) throw fail(400, "메뉴를 지우는 요청은 받지 않습니다");
      // 글과 이미지는 비공개 저장소에 사본이 있을 때만 공개 저장소에서 지운다
      const lost = files.filter((f) => f.text === null && (REMOVABLE.test(f.path) || (f.path.startsWith("_posts/") && !kept.has(name(f)))));
      if (lost.length) { const have = await privateFiles(); if (!lost.every((f) => have.has(`private/${f.path.startsWith("_posts/") ? "posts" : "images"}/${name(f)}`))) throw fail(400, "사본이 없는 글은 지우지 않습니다"); }
      const stale = fail(409, "그 사이 블로그가 바뀌었습니다"), { ref } = await graphql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${HEAD}}}`, split(blogRepo));
      if (ref.target.oid !== base) throw stale;
      try { return { commit: await commit(blogRepo, ref, files.some((f) => !f.path.startsWith("_posts/") && !REMOVABLE.test(f.path)) ? "Edit categories" : "Move post", files.map((f) => (f.text === null ? file(f.path, null) : { path: f.path, mode: "100644", type: "blob", content: f.text }))) }; } catch (e) { throw e.moved ? stale : e; }
    },

    publish: ({ path, text, title, images, category }) => retry(async () => {
      const m = typeof path === "string" && path.match(POST);
      if (!m || typeof text !== "string" || !/^---\n[\s\S]+?\n---\n/.test(text) || typeof title !== "string" || !title.trim() || !Array.isArray(images)) throw fail(400, "글 형식이 올바르지 않습니다");
      if (!images.every((i) => POST_IMG.test(i.path) && SHA.test(i.sha))) throw fail(400, "잘못된 이미지");
      const r = await graphql(`query($owner:String!,$name:String!,$dir:String!,$page:String!){repository(owner:$owner,name:$name){${HEAD} nav:object(expression:"main:${NAV}"){... on Blob{text}} dirs:object(expression:"main:_posts"){... on Tree{entries{name}}} page:object(expression:$page){oid} posts:object(expression:$dir){... on Tree{entries{name}}} images:object(expression:"main:assets/images"){... on Tree{entries{name}}}}}`, { ...split(blogRepo), dir: `main:_posts/${m[1]}`, page: `main:${pagePath({ slug: m[1] })}` });
      if (!r.images || !r.dirs || !r.nav?.text) throw new Error("blog not readable");
      const extra = [], groups = readGroups(r.nav.text), names = groups.flatMap((g) => g.children);
      if (category) { // 새 카테고리: 페이지와 메뉴를 글과 같은 커밋에 넣는다
        const c = { name: category.name, slug: category.slug, group: category.group };
        const known = [...names.map((x) => ({ ...x, dir: x.slug })), ...r.dirs.entries.map((x) => ({ name: x.name, dir: x.name }))];
        const bad = Object.values(checkCategory(c, { groups, categories: known }))[0] ?? (r.page ? "이미 쓰고 있는 주소입니다" : null);
        if (bad) throw fail(409, `새 카테고리: ${bad}`);
        if (c.slug !== m[1]) throw fail(400, "글과 카테고리의 주소가 다릅니다");
        extra.push([pagePath(c), pageText(c)], [NAV, addToMenu(r.nav.text, c)]);
      } else if (!r.posts && !names.some((x) => x.slug === m[1])) throw fail(400, "없는 카테고리입니다");
      if (r.posts?.entries.some((e) => e.name.replace(/^\d{4}-\d\d-\d\d-/, "") === `${m[3]}.md`)) throw fail(409, "이미 있는 글의 주소입니다");
      const taken = new Set(r.images.entries.map((e) => e.name));
      if (images.some((i) => taken.has(i.path.match(POST_IMG)[1]))) throw fail(409, "같은 이름의 이미지가 이미 있습니다. 주소를 바꿔 주세요");
      const sha = await commit(blogRepo, r.ref, `Add post: ${title.trim()}`.slice(0, 200), [...[[path, text], ...extra].map(([path, content]) => ({ path, mode: "100644", type: "blob", content })), ...images.map((i) => file(i.path, i.sha))]);
      return { commit: sha };
    }),
  };
}
