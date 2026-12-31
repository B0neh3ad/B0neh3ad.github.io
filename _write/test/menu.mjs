import assert from "node:assert/strict"; import { readFileSync as rd, readdirSync } from "node:fs";
import { readEntries, writeMenu, plan, catsOf, checkNew, categoryOf, NAV } from "../client/menu.js"; import { parsePost, readPrivate, hidePlan, ownImages, removal, CATS } from "../client/private.js"; import { readGroups } from "../client/category.js";
const R = new URL("../../", import.meta.url).pathname, nav = rd(R + NAV, "utf8"), posts = [], pages = {};
for (const d of readdirSync(R + "_posts")) for (const f of readdirSync(`${R}_posts/${d}`)) if (f.endsWith(".md")) posts.push({ path: `_posts/${d}/${f}`, text: rd(`${R}_posts/${d}/${f}`, "utf8") });
for (const f of readdirSync(R + "_pages/categories")) pages[`_pages/categories/${f}`] = rd(`${R}_pages/categories/${f}`, "utf8");
const start = () => { const e = readEntries(nav, posts); e.forEach((x, i) => { x.gid = `g${i}`; }); return e; }, before = start(), go = (entries, gone = {}) => plan({ nav, posts, pages, before, entries, gone });
assert.deepEqual(posts.filter((p) => !categoryOf(p.text)).map((p) => p.path), ["_posts/etc/2025-07-07-debug-using-gdb.md"]); // 머리말이 없는 글: 건드리지 않는다 assert.deepEqual(before.map((e) => e.title), ["Web & App Development", "AI", "Algorithm", "etc"]);
assert.deepEqual(readGroups(writeMenu(nav, before)), readGroups(nav)); assert.equal(writeMenu(nav, before).split("# Portfolio")[1], nav.split("# Portfolio")[1]); assert.deepEqual(go(start()), { files: [], notes: [], hide: [], secret: [] });
let e = start(); e[0].items[0].name = "프런트엔드"; let r = go(e); // 이름: 숨긴 글 포함 21개 + 페이지 + 메뉴
assert.equal(r.files.length, 23); const one = r.files.find((f) => f.path.endsWith("what-is-redux.md")); assert.match(one.text, /- 프런트엔드\n/); assert.match(one.text, /\npermalink: \/frontend\/:title\/\n---/); assert.ok(r.files.some((f) => f.path.startsWith("_posts/__hidden/")));
const src = posts.find((p) => p.path === one.path).text; assert.equal(one.text.replace("프런트엔드", "Frontend").replace("\npermalink: /frontend/:title/", ""), src);
e = start(); e[0].items[3].name = "Git"; r = go(e); assert.equal(r.files.length, 5); assert.equal(r.files[0].text.match(/^permalink:.*$/gm).length, 1); // 이미 주소가 적힌 글
e = start(); e[0].items[0].name = "FRONTEND"; assert.ok(!go(e).files[0].text.includes("permalink"));
e = start(); const [boj] = e[2].items.splice(0, 1), etc = e[3].items[0]; r = go(e, { BOJ: { ...boj, to: "etc" } }); // 삭제: 글 30개 이동
assert.equal(r.files.filter((f) => f.text === null).length, 31); assert.equal(r.files.filter((f) => f.path.startsWith("_posts/etc/")).length, 30); assert.match(r.files.find((f) => f.path.startsWith("_posts/etc/")).text, /permalink: \/boj\/:title\//); assert.match(r.files.at(-1).text, /"Algorithm"\n    children: \[\]/); assert.deepEqual(r.notes, [["삭제", "BOJ", 30, "etc", 0]]);
e.splice(3, 1); r = go(e, { BOJ: { ...boj, to: "etc" }, etc: { ...etc, to: "AI" } }); assert.equal(r.files.filter((f) => f.path.startsWith("_posts/AI/")).length, 34 + (posts.filter((p) => categoryOf(p.text) === "etc").length - 4)); // 옮긴 곳도 삭제
assert.equal(checkNew({ name: "새 BOJ", slug: "boj" }, e, { BOJ: { ...boj, to: "AI" } }).slug, "이미 쓰고 있는 주소입니다"); assert.deepEqual(checkNew({ name: "독서", slug: "reading" }, e, {}), {});
e = start(); e.reverse(); assert.deepEqual(go(e).notes.map((x) => x[0]), ["순서"]); e = start(); e.push({ gid: "n", title: "책", items: [{ id: "+1", isNew: true, name: "독서", slug: "reading", dir: "reading" }] }); assert.deepEqual(go(e).notes.map((x) => x[0]), ["추가", "그룹 추가"]); assert.equal(go(e).files.length, 2);
e = start(); const w = e.shift(); e[0].items.push(...w.items); assert.deepEqual(go(e).notes.map((x) => x[0]), ["그룹 삭제", "순서"]); assert.equal(catsOf(e).length, 8);
e = start(); e[1].items[0].name = "LLM"; r = go(e); assert.deepEqual(r.notes, [["이름", "AI → LLM", 1, null, 0]]); assert.match(r.files.at(-1).text, /- title: "AI"\n    children:\n      - title: "LLM"/); // 그룹 이름은 따로
e = start(); e[1].title = "머신러닝"; r = go(e); assert.deepEqual(r.files.map((f) => f.path), [NAV]); assert.deepEqual(r.notes, [["그룹 이름", "AI → 머신러닝"]]);
// 비공개
const diary = "---\ntitle: \"첫 일기\"\n\ncategories:\n  - 일기\n---\n\n본문 ![](/assets/images/note-a-1.png)\n", old = posts.find((p) => p.path.endsWith("what-is-redux.md")).text;
const repo = { isPrivate: true, posts: { entries: [{ name: "2026-12-31-note-a.md", oid: "p1", object: { text: diary } }, { name: "2024-01-01-secret.md", oid: "p2", object: { text: old } }] }, cats: { oid: "c", text: '[{"name":"일기"}]' }, images: { entries: [{ name: "note-a-1.png", oid: "i1" }] } }, priv = readPrivate(repo);
assert.throws(() => readPrivate({ ...repo, isPrivate: false })); assert.deepEqual(priv.posts.map((p) => [p.title, p.category, p.date, p.slug]), [["첫 일기", "일기", "2026-12-31", "note-a"], [parsePost(old).title, "Frontend", "2024-01-01", "secret"]]);
assert.deepEqual(removal(priv.posts[0], priv).map((f) => f.path), ["private/posts/2026-12-31-note-a.md", "private/images/note-a-1.png"]); assert.deepEqual(ownImages(priv.posts[0], [{ text: diary }]), []);
for (const p of posts) { const x = parsePost(p.text); if (x) assert.ok(x.title && x.body && x.category, p.path); }
const start2 = () => { const e = readEntries(nav, posts, priv); e.forEach((x, i) => { x.gid ??= `g${i}`; }); return e; }, before2 = start2(), go2 = (entries, gone = {}) => plan({ nav, posts, pages, before: before2, entries, gone, priv });
r = go2(start2()); assert.deepEqual([r.files, r.notes, r.hide, r.secret], [[], [], [], []]); assert.ok(!writeMenu(nav, start2()).includes("일기"));
e = start2(); e[4].items.push(...e[1].items.splice(0, 1)); r = go2(e); assert.deepEqual(r.notes, [["비공개로", "AI", 1, null, 0]]); assert.equal(r.hide.length, 1); assert.deepEqual(r.files.map((f) => [f.path, f.text === null]), [["_pages/categories/category-ai.md", true], [NAV, false]]); assert.match(r.secret[0].text, /"slug": "ai"/); assert.equal(r.hide[0].text, posts.find((p) => p.path === r.hide[0].path).text);
e = start2(); const [d0] = e[4].items.splice(0, 1); Object.assign(d0, { slug: "diary", dir: "diary" }); e[0].items.push(d0); r = go2(e); assert.deepEqual(r.notes, [["공개로", "일기", 0, null, 1]]); assert.equal(r.hide.length, 0); assert.ok(!r.files.some((f) => f.path.startsWith("_posts/"))); assert.deepEqual(r.secret, [{ path: CATS, text: "[]\n" }]); // 글은 비공개로 남는다
e = start2(); e[4].items[0].name = "하루"; r = go2(e); assert.equal(r.files.length, 0); assert.match(r.secret[0].text, /- 하루\n---/); assert.ok(!r.secret[0].text.includes("permalink"));
e = start2(); e[0].items[0].name = "Front"; r = go2(e); assert.deepEqual(r.notes, [["이름", "Frontend → Front", 21, null, 1]]); assert.match(r.secret[0].text, /permalink: \/frontend\/:title\//);
const imgs = new Map([["a-1.png", "x"], ["shared-1.png", "y"], ["logo.png", "z"]]), P = [{ path: "_posts/a/2024-01-01-a.md", text: "/assets/images/a-1.png /assets/images/shared-1.png /assets/images/logo.png" }, { path: "_posts/a/2024-01-02-b.md", text: "/assets/images/shared-1.png" }], hp = hidePlan([P[0]], P, imgs);
assert.equal(hp.copy.length, 3); assert.deepEqual(hp.drop.map((f) => f.path), ["_posts/a/2024-01-01-a.md", "assets/images/a-1.png"]); // 함께 쓰는 이미지는 공개 쪽에도 남긴다
console.log("카테고리 편집 규칙 통과");
