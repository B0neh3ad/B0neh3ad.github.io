// 시험용 가짜 GitHub: 저장소 두 개를 메모리에 두고, 서버가 쓰는 API만 흉내 낸다.
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
const sha1 = (t, b) => createHash("sha1").update(`${t} ${b.length}\0`).update(b).digest("hex"), rand = () => randomBytes(20).toString("hex");
export const CLIENT = { id: "test-client", secret: "test-client-secret" };
const BLOG = new URL("../../", import.meta.url).pathname;
export function start(port, back) {
  const blobs = new Map(), codes = new Map(), tokens = new Map(), log = [];
  const put = (b) => { const s = sha1("blob", b); blobs.set(s, b); return s; };
  const repos = { "B0neh3ad/B0neh3ad.github.io": { isPrivate: false, files: new Map() }, "B0neh3ad/blog-drafts": { isPrivate: true, files: new Map([["README.md", put(Buffer.from("x"))]]) } };
  const walk = (d) => { for (const n of readdirSync(BLOG + d)) { const p = `${d}/${n}`; if (statSync(BLOG + p).isDirectory()) walk(p); else repos["B0neh3ad/B0neh3ad.github.io"].files.set(p, put(readFileSync(BLOG + p))); } };
  walk("_posts"); walk("assets/images"); walk("_data"); walk("_pages/categories");
  const trees = new Map(), commits = new Map();
  for (const r of Object.values(repos)) { r.tree = rand(); trees.set(r.tree, r.files); r.head = rand(); commits.set(r.head, { tree: r.tree }); }
  const ls = (files, dir) => { const m = new Map(); for (const [p, s] of files) { if (dir && !p.startsWith(dir + "/")) continue; const rest = dir ? p.slice(dir.length + 1) : p, i = rest.indexOf("/"); m.set(i < 0 ? rest : rest.slice(0, i), i < 0 ? s : null); } return m.size ? [...m].map(([name, s]) => ({ name, oid: s ?? rand(), object: s ? { text: blobs.get(s).toString("utf8"), isTruncated: false } : { entries: ls(files, dir ? `${dir}/${name}` : name) } })) : null; };
  const state = { repos, blobs, log, tokens, race: 0, down: false };
  const srv = http.createServer(async (q, s) => {
    const u = new URL(q.url, "http://x"), parts = []; for await (const c of q) parts.push(c);
    const raw = Buffer.concat(parts), send = (c, b) => { s.writeHead(c, { "content-type": "application/json" }); s.end(JSON.stringify(b)); };
    log.push(`${q.method} ${u.pathname}`);
    if (u.pathname === "/login/oauth/authorize") {
      const as = u.searchParams.get("as") ?? "B0neh3ad", code = rand(); codes.set(code, { as, ch: u.searchParams.get("code_challenge") });
      s.writeHead(302, { location: `${u.searchParams.get("redirect_uri")}?${new URLSearchParams({ code, state: u.searchParams.get("state") })}` }); return s.end();
    }
    if (u.pathname === "/login/oauth/access_token") {
      const p = new URLSearchParams(raw.toString()), c = codes.get(p.get("code")); codes.delete(p.get("code"));
      if (!c || p.get("client_secret") !== CLIENT.secret || createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url") !== c.ch) return send(200, { error: "bad_verification_code" });
      const t = `ghu_${rand()}`; tokens.set(t, c.as); return send(200, { access_token: t, expires_in: 28800, refresh_token: "x" });
    }
    if (q.method === "DELETE" && u.pathname.startsWith("/applications/")) { tokens.delete(JSON.parse(raw).access_token); s.writeHead(204); return s.end(); }
    const as = tokens.get((q.headers.authorization ?? "").replace("Bearer ", "")); if (!as) return send(401, {});
    if (u.pathname === "/user") return send(200, { id: as === "B0neh3ad" ? 78327074 : 1, login: as });
    if (state.down) return send(503, {});
    if (u.pathname === "/graphql") {
      const { query, variables: v } = JSON.parse(raw), r = repos[`${v.owner}/${v.name}`], obj = (e) => { const x = ls(r.files, e.replace("main:", "")); return x && { entries: x }; };
      const o = { isPrivate: r.isPrivate, ref: { target: { oid: r.head, tree: { oid: r.tree, entries: ls(r.files, "") } } } };
      if (v.path) o.object = obj(v.path); if (query.includes('"main:_posts"')) o.object = obj("main:_posts");
      const blob = (e) => { const s = r.files.get(e.replace("main:", "")); return s ? { oid: s, text: blobs.get(s).toString("utf8") } : null; };
      if (query.includes("pages:")) o.pages = obj("main:_pages/categories"); if (query.includes("nav:")) o.nav = blob("_data/navigation.yml"); if (v.page) { o.page = blob(v.page); o.dirs = obj("main:_posts"); }
      if (v.dir) { o.posts = obj(v.dir); o.images = obj("main:assets/images"); }
      return send(200, { data: { repository: o } });
    }
    const m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/git\/(\w+)(?:\/(.+))?$/), r = m && repos[m[1]]; if (!r) return send(404, {});
    if (m[2] === "blobs" && q.method === "GET") { const b = blobs.get(m[3]); if (!b) return send(404, {}); s.writeHead(200); return s.end(b); }
    const b = JSON.parse(raw);
    if (m[2] === "blobs") return send(201, { sha: put(Buffer.from(b.content, b.encoding)) });
    if (m[2] === "trees") {
      const f = new Map(trees.get(b.base_tree));
      for (const e of b.tree) { if (e.sha === null) { if (!f.delete(e.path)) return send(422, {}); } else { if (e.sha && !blobs.has(e.sha)) return send(422, {}); f.set(e.path, e.sha ?? put(Buffer.from(e.content))); } }
      const t = rand(); trees.set(t, f); return send(201, { sha: t });
    }
    if (m[2] === "commits") { const c = rand(); commits.set(c, b); return send(201, { sha: c }); }
    if (m[2] === "refs") {
      if (state.race > 0) { state.race--; const h = rand(); commits.set(h, { tree: r.tree }); r.head = h; }
      const c = commits.get(b.sha); if (c.parents[0] !== r.head || b.force) return send(422, {});
      r.head = b.sha; r.tree = c.tree; r.files = trees.get(c.tree); r.message = c.message; return send(200, {});
    }
    send(404, {});
  });
  return new Promise((ok) => srv.listen(port, "127.0.0.1", () => ok(Object.assign(state, { close: () => srv.close() }))));
}
