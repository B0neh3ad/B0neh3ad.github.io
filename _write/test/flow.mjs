// npm test: 실제 Workers 실행기(wrangler dev)로 서버를 띄우고 가짜 GitHub에 연결해 전체 흐름을 확인한다.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { start, CLIENT } from "./fake-github.mjs";
import { readEntries, plan } from "../client/menu.js";
const P = 8799, G = 8798, O = `http://localhost:${P}`, F = `http://127.0.0.1:${G}`;
const gh = await start(G);
const vars = { GITHUB_WEB: F, GITHUB_API: F, GITHUB_CLIENT_ID: CLIENT.id, GITHUB_CLIENT_SECRET: CLIENT.secret, SESSION_SECRET: "x".repeat(40) };
const w = spawn("npx", ["wrangler", "dev", "--local", "--port", String(P), "--ip", "127.0.0.1", ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { cwd: new URL("..", import.meta.url), env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" }, detached: true });
let out = ""; w.stdout.on("data", (d) => (out += d)); w.stderr.on("data", (d) => (out += d));
const stop = () => { try { process.kill(-w.pid); } catch {} gh.close(); };
process.on("exit", stop); for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));
const go = (u, o = {}) => fetch(u.startsWith("http") ? u : O + u, { redirect: "manual", ...o });
for (let i = 0; ; i++) { try { await go("/login"); break; } catch { if (i > 60) { console.error(out); process.exit(1); } await new Promise((r) => setTimeout(r, 500)); } }
const ok = (n) => console.log("ok  ", n);
const login = async (as, q = "") => {
  const a = await go("/auth/login" + q), c1 = a.headers.getSetCookie()[0].split(";")[0];
  const cb = (await go(`${a.headers.get("location")}&as=${as}`)).headers.get("location"), c = await go(cb, { headers: { cookie: c1 } });
  return { to: c.headers.get("location"), cookie: c.headers.getSetCookie().find((x) => x.startsWith("__Host-write=") && !x.includes("Max-Age=0")), cb, c1 };
};
const post = (u, b, cookie, origin = O) => go(u, { method: "POST", headers: { ...(origin && { origin }), "content-type": "application/json", ...(cookie && { cookie }) }, body: JSON.stringify(b) });

let r = await go("/"); assert.equal(r.headers.get("location"), "/login"); r = await go("/categories"); assert.equal(r.headers.get("location"), "/login?next=categories"); ok("비로그인은 로그인 화면으로");
r = await go("/login"); assert.equal(r.status, 200); assert.match(r.headers.get("content-security-policy"), /script-src 'self'/); ok("로그인 화면과 보안 헤더");
for (const u of ["/api/posts", "/api/drafts", "/api/categories"]) assert.equal((await go(u)).status, 401); assert.equal((await post("/api/categories", {})).status, 401); assert.equal((await post("/api/posts", {})).status, 401); ok("비로그인 API 401");
const other = await login("someone-else"); assert.equal(other.to, "/login?denied=someone-else"); assert.equal(other.cookie, undefined);
await new Promise((r) => setTimeout(r, 300)); assert.equal(gh.tokens.size, 0); ok("다른 계정은 세션 없음, 받은 토큰도 폐기");
const me = await login("B0neh3ad"); assert.equal(me.to, "/"); assert.match(me.cookie, /HttpOnly/); assert.match(me.cookie, /Secure/); assert.match(me.cookie, /Max-Age=28800/);
const C = me.cookie.split(";")[0]; assert.ok(!C.includes("ghu_")); assert.equal((await login("B0neh3ad", "?next=categories")).to, "/categories"); assert.equal((await login("B0neh3ad", "?next=//evil.example")).to, "/"); ok("주인 계정 로그인, 보던 화면으로 돌아가기");
assert.match((await go(me.cb)).headers.get("location"), /error=state/); ok("다른 브라우저의 콜백 거부");
assert.match((await go(me.cb, { headers: { cookie: me.c1 } })).headers.get("location"), /error=github/); ok("로그인 코드 재사용 거부");
assert.equal((await go("/api/drafts", { headers: { cookie: me.c1.replace("__Host-write-oauth", "__Host-write") } })).status, 401);
assert.equal((await go("/api/drafts", { headers: { cookie: C.slice(0, -2) + (C.endsWith("AA") ? "BB" : "AA") } })).status, 401); ok("바꿔치기하거나 고친 쿠키 거부");
for (const o of ["https://evil.example", null]) assert.equal((await post("/api/posts", {}, C, o)).status, 403); ok("외부 origin 거부");
r = await go("/", { headers: { cookie: C } }); assert.equal(r.status, 200); assert.match(await r.text(), /app\.js/); assert.equal(r.headers.get("cache-control"), "no-store"); r = await go("/categories", { headers: { cookie: C } }); assert.equal(r.status, 200); assert.match(await r.text(), /categories\.js/); ok("에디터와 카테고리 편집 화면");

const text = (t) => `---\ntitle: ${JSON.stringify(t)}\n---\n본문 ![a](/assets/images/tmp-abc.png)`, png = Buffer.from("iVBORw0KGgoAAAANSUhEUg==", "base64");
const up = async (to) => (await (await post(`/api/upload/${to}`, { content: png.toString("base64"), encoding: "base64" }, C)).json()).sha;
const img = await up("drafts"), D = gh.repos["B0neh3ad/blog-drafts"], B = gh.repos["B0neh3ad/B0neh3ad.github.io"];
r = await post("/api/drafts/test1", { text: text("한글"), title: "한글", images: { "tmp-abc.png": img }, base: null }, C); const s1 = (await r.json()).sha;
assert.equal(r.status, 200); assert.equal(D.files.get("drafts/test1/index.md"), s1); assert.ok(D.files.has("drafts/test1/tmp-abc.png")); ok("임시저장: 글과 이미지");
assert.deepEqual(Buffer.from(await (await go(`/api/drafts/blob/${img}`, { headers: { cookie: C } })).arrayBuffer()), png); ok("이미지 내려받기");
assert.equal((await post("/api/drafts/test1", { text: text("다른"), title: "", images: {}, base: null }, C)).status, 409); ok("다른 기기에서 바뀐 글 409");
gh.race = 1; r = await post("/api/drafts/test1", { text: text("둘째"), title: "둘째", images: {}, base: s1 }, C); assert.equal(r.status, 200); assert.ok(D.files.has("drafts/test1/tmp-abc.png")); const s2 = (await r.json()).sha; ok("동시에 저장돼도 다시 시도, 모르는 이미지는 보존");
assert.equal((await post("/api/drafts/test1", { text: "---\n---\n본문만", title: "", images: {}, base: s2 }, C)).status, 200); assert.ok(!D.files.has("drafts/test1/tmp-abc.png")); ok("본문에서 뺀 이미지 정리");
assert.equal((await post("/api/drafts/test1/delete", { base: s1 }, C)).status, 409); assert.equal((await post("/api/drafts/test1/delete", {}, C)).status, 200); assert.equal(D.files.size, 1); ok("초안 삭제");
D.isPrivate = false; assert.equal((await post("/api/drafts/test2", { text: text("a"), title: "", images: {}, base: null }, C)).status, 502); assert.equal((await post("/api/upload/drafts", {}, C)).status, 502); D.isPrivate = true; ok("초안 저장소가 공개면 저장하지 않음");

const before = B.files.size, bi = await up("blog"), good = { path: "_posts/frontend/2026-12-30-worker-test.md", text: "---\ntitle: a\n---\n\n본문\n", title: "a", images: [{ path: "assets/images/worker-test-1.png", sha: bi }] };
for (const bad of [{ path: "_config.yml" }, { path: "_posts/../x/2026-12-30-a.md" }, { path: "_posts/nope/2026-12-30-a.md" }, { images: [{ path: "index.html", sha: bi }] }, { text: "본문" }, { title: " " }]) assert.equal((await post("/api/posts", { ...good, ...bad }, C)).status, 400, JSON.stringify(bad));
assert.equal((await post("/api/posts", { ...good, path: "_posts/frontend/2026-12-30-what-is-redux.md" }, C)).status, 409); assert.equal(B.files.size, before); ok("잘못된 경로와 중복 주소 거부");
gh.race = 1; r = await post("/api/posts", good, C); assert.equal(r.status, 201); assert.equal(B.files.size, before + 2); assert.equal(B.message, "Add post: a"); assert.equal((await post("/api/posts", good, C)).status, 409); ok("발행: 글과 이미지를 커밋 하나로");
const cat = { name: "독서", slug: "reading", group: "Web & App Development" }, cp = { ...good, path: "_posts/reading/2026-12-30-first.md", images: [], category: cat }, n0 = B.files.size, nav0 = B.files.get("_data/navigation.yml");
for (const [c, code] of [[{ name: "Frontend" }, 409], [{ slug: "boj" }, 409], [{ slug: "../x" }, 409], [{ slug: "other" }, 400], [{ group: 'a"b' }, 409], [{ name: "" }, 409]]) assert.equal((await post("/api/posts", { ...cp, category: { ...cat, ...c } }, C)).status, code, JSON.stringify(c));
assert.equal((await post("/api/posts", { ...cp, path: "_posts/boj/2026-12-30-first.md", category: { ...cat, slug: "boj" } }, C)).status, 409); assert.equal(B.files.get("_data/navigation.yml"), nav0); assert.equal(B.files.size, n0); ok("잘못되거나 겹치는 새 카테고리 거부");
gh.race = 1; r = await post("/api/posts", cp, C); assert.equal(r.status, 201); assert.equal(B.files.size, n0 + 2); const body = (p) => gh.blobs.get(B.files.get(p)).toString();
assert.match(body("_pages/categories/category-reading.md"), /taxonomy: "독서"/); assert.match(body("_data/navigation.yml"), /github-pages\n      - title: "독서"\n        url: \/categories\/reading\n/); assert.equal((await post("/api/posts", { ...cp, path: "_posts/reading/2026-12-30-second.md" }, C)).status, 409);
assert.equal((await post("/api/posts", { ...cp, path: "_posts/reading/2026-12-30-second.md", category: null }, C)).status, 201); ok("새 카테고리: 글, 페이지, 메뉴를 커밋 하나로");
const cats = async () => (await (await go("/api/categories", { headers: { cookie: C } })).json()).data.repository, now = await cats(), head = now.ref.target.oid, n1 = B.files.size;
const posts = now.object.entries.flatMap((d) => d.object.entries.map((f) => ({ path: `_posts/${d.name}/${f.name}`, text: f.object.text }))), pages = Object.fromEntries(now.pages.entries.map((f) => [`_pages/categories/${f.name}`, f.object.text]));
const was = readEntries(now.nav.text, posts).map((e, i) => ({ ...e, gid: `g${i}` })), next = structuredClone(was); next[0].items[0].name = "Front"; const [boj] = next[2].items.splice(0, 1), edit = plan({ nav: now.nav.text, posts, pages, before: was, entries: next, gone: { BOJ: { ...boj, to: "etc" } } }).files;
for (const files of [[], [{ path: "_config.yml", text: "x" }], [{ path: "_posts/../../x.md", text: "x" }], [{ path: "_posts/boj/2021-08-12-boj-1009.md", text: null }], [{ path: "_data/navigation.yml", text: null }], [{ path: "_data/navigation.yml", text: "" }]]) assert.equal((await post("/api/categories", { base: head, files }, C)).status, 400, JSON.stringify(files));
assert.equal((await post("/api/categories", { base: "0".repeat(40), files: edit }, C)).status, 409); gh.race = 1; assert.equal((await post("/api/categories", { base: head, files: edit }, C)).status, 409); assert.equal((await cats()).nav.text, now.nav.text); ok("카테고리 편집: 정해진 파일만, 글 삭제와 그 사이 바뀐 블로그는 거부");
r = await post("/api/categories", { base: (await cats()).ref.target.oid, files: edit }, C); assert.equal(r.status, 200); assert.equal((await r.json()).commit, B.head); assert.equal(B.files.size, n1 - 1); assert.equal(B.message, "Edit categories");
assert.match(body("_pages/categories/category-frontend.md"), /taxonomy: "Front"/); assert.ok(!B.files.has("_pages/categories/category-boj.md")); assert.match(body("_posts/etc/2021-08-12-boj-1009.md"), /permalink: \/boj\/:title\//); ok("카테고리 편집: 이름 변경과 삭제를 커밋 하나로");
const priv = async () => (await (await go("/api/private", { headers: { cookie: C } })).json()).data.repository, P1 = "private/posts/2026-12-31-diary.md", note = "---\ntitle: \"일기\"\n---\n본문\n", pimg = await up("drafts");
r = await post("/api/private", { files: [{ path: P1, text: note }, { path: "private/images/diary-1.png", sha: pimg }, { path: "private/categories.json", text: '[{"name":"일기"}]' }], expect: {}, message: "비공개" }, C); assert.equal(r.status, 200); assert.equal((await priv()).posts.entries[0].object.text, note); assert.ok(![...B.files.keys()].some((k) => k.includes("diary"))); ok("비공개 글은 비공개 저장소에만");
for (const f of [{ path: "drafts/a/index.md", text: "x" }, { path: "private/posts/../../x", text: "x" }, { path: "private/images/a.svg", sha: pimg }, { path: P1, text: "" }]) assert.equal((await post("/api/private", { files: [f], expect: {} }, C)).status, 400, JSON.stringify(f));
assert.equal((await post("/api/private", { files: [{ path: P1, text: note + "x" }], expect: {} }, C)).status, 409); D.isPrivate = false; assert.equal((await post("/api/private", { files: [{ path: P1, text: null }], expect: {} }, C)).status, 502); D.isPrivate = true; ok("비공개 글: 잘못된 경로, 다른 기기의 변경, 공개 저장소 거부");
const pub = "_posts/frontend/2026-12-30-worker-test.md", H = async () => (await cats()).ref.target.oid, cut = { files: [{ path: pub, text: null }, { path: "assets/images/worker-test-1.png", text: null }] };
assert.equal((await post("/api/categories", { base: await H(), ...cut }, C)).status, 400); assert.ok(B.files.has(pub));
await post("/api/private", { files: [{ path: "private/posts/2026-12-30-worker-test.md", text: body(pub) }], expect: {} }, C); assert.equal((await post("/api/categories", { base: await H(), ...cut }, C)).status, 400);
await post("/api/private", { files: [{ path: "private/images/worker-test-1.png", sha: B.files.get("assets/images/worker-test-1.png") }], expect: {} }, C); assert.equal((await post("/api/categories", { base: await H(), ...cut }, C)).status, 200); assert.ok(!B.files.has(pub) && D.files.has("private/images/worker-test-1.png")); assert.equal(B.message, "Move post"); ok("비공개로 전환: 사본이 모두 있을 때만 공개 저장소에서 지움");
assert.equal((await go("/private")).headers.get("location"), "/login?next=private"); assert.equal((await go("/api/private")).status, 401); assert.match(await (await go("/private", { headers: { cookie: C } })).text(), /private\.js/); ok("비공개 글 화면은 로그인해야 열림");
gh.down = true; assert.equal((await go("/api/drafts", { headers: { cookie: C } })).status, 502); gh.down = false; ok("GitHub 장애는 502");
const live = gh.tokens.size; r = await go("/auth/logout", { method: "POST", headers: { origin: O, cookie: C } }); assert.equal(r.status, 204); await new Promise((r) => setTimeout(r, 300)); assert.equal(gh.tokens.size, live - 1);
r = await go("/api/drafts", { headers: { cookie: C } }); assert.notEqual(r.status, 200); ok("로그아웃하면 토큰 폐기, 훔친 쿠키도 무효");
if (process.argv.includes("--keep")) { console.log("시험 서버:", O); await new Promise(() => {}); }
process.exit(0);
