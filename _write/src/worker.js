// 글쓰기 페이지 서버 (Cloudflare Worker). 로그인을 확인하고, 주인의 토큰으로 GitHub에 읽기·쓰기를 대신한다.
import { seal, unseal, rand, sha256 } from "./session.js";
import { github, fail } from "./github.js";
import { SECURITY } from "./security.mjs";

const HOURS8 = 8 * 3600, SID = "__Host-write", OAUTH = "__Host-write-oauth", MAX = 40 << 20, PAGES = ["/categories", "/private"];
const cookies = (req) => Object.fromEntries((req.headers.get("cookie") ?? "").split(/;\s*/).map((c) => { const i = c.indexOf("="); return [c.slice(0, i), c.slice(i + 1)]; }));
const cookie = (k, v, age) => `${k}=${v}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const go = (to, ...set) => { const h = new Headers({ location: to }); for (const s of set) h.append("set-cookie", s); return new Response(null, { status: 302, headers: h }); };

function endpoints(env) {
  // 시험할 때만 바꾼다(test/). 배포 설정에는 없다.
  const web = env.GITHUB_WEB || "https://github.com", api = env.GITHUB_API || "https://api.github.com";
  return { web, api, headers: { accept: "application/vnd.github+json", "user-agent": "blog-write", "x-github-api-version": "2022-11-28" } };
}
const revoke = (env, token) => {
  const { api, headers } = endpoints(env);
  return fetch(`${api}/applications/${env.GITHUB_CLIENT_ID}/token`, { method: "DELETE", headers: { ...headers, authorization: `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}` }, body: JSON.stringify({ access_token: token }) })
    .then((r) => { if (!r.ok) console.error("revoke failed", r.status); }, (e) => console.error("revoke failed", e.message));
};

async function auth(req, env, ctx, url, me) {
  const gh = endpoints(env), back = `${url.origin}/auth/callback`;
  if (url.pathname === "/auth/login" && req.method === "GET") {
    const state = rand(), verifier = rand();
    const q = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: back, state, scope: "offline_access", allow_signup: "false", code_challenge: await sha256(verifier), code_challenge_method: "S256" });
    return go(`${gh.web}/login/oauth/authorize?${q}`, cookie(OAUTH, await seal(env.SESSION_SECRET, "oauth", { state, verifier, next: PAGES.find((x) => x === `/${url.searchParams.get("next")}`) ?? "/" }, 600), 600));
  }
  if (url.pathname === "/auth/callback" && req.method === "GET") {
    const clear = cookie(OAUTH, "", 0), st = await unseal(env.SESSION_SECRET, "oauth", cookies(req)[OAUTH] ?? ""), code = url.searchParams.get("code");
    if (!st || st.state !== url.searchParams.get("state") || !code) return go("/login?error=state", clear);
    try {
      const t = await (await fetch(`${gh.web}/login/oauth/access_token`, { method: "POST", headers: { accept: "application/json", "user-agent": "blog-write" }, body: new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: back, code_verifier: st.verifier }) })).json();
      if (!t.access_token) throw new Error(t.error);
      const r = await fetch(`${gh.api}/user`, { headers: { ...gh.headers, authorization: `Bearer ${t.access_token}` } });
      if (!r.ok) throw new Error(`user ${r.status}`);
      const u = await r.json();
      if (String(u.id) !== env.OWNER_ID) { ctx.waitUntil(revoke(env, t.access_token)); return go(`/login?denied=${encodeURIComponent(u.login)}`, clear); }
      const age = Math.min(HOURS8, t.expires_in ?? HOURS8); // 갱신용 토큰은 보관하지 않는다. 만료되면 다시 로그인한다
      return go(st.next, clear, cookie(SID, await seal(env.SESSION_SECRET, "session", { login: u.login, token: t.access_token }, age), age));
    } catch (e) { console.error("login failed", e.message); return go("/login?error=github", clear); }
  }
  if (url.pathname === "/auth/logout" && req.method === "POST") {
    if (me) ctx.waitUntil(revoke(env, me.token));
    return new Response(null, { status: 204, headers: { "set-cookie": cookie(SID, "", 0) } });
  }
  return json({}, 404);
}

async function read(req) {
  if (Number(req.headers.get("content-length")) > MAX) throw fail(413, "파일이 너무 큽니다");
  const b = await req.arrayBuffer(); if (b.byteLength > MAX) throw fail(413, "파일이 너무 큽니다");
  return b;
}
const parse = async (req) => { const b = await read(req); try { return JSON.parse(new TextDecoder().decode(b)); } catch { throw fail(400, "요청을 읽을 수 없습니다"); } };
const relay = (r, type) => { if (!r.ok) throw new Error(`github ${r.status}`); return new Response(r.body, { headers: { "content-type": type } }); };

async function api(req, env, url, me) {
  if (!me) return json({ error: "로그인이 필요합니다" }, 401);
  const gh = endpoints(env), p = url.pathname, get = req.method === "GET";
  const repo = github({ blogRepo: env.BLOG_REPO, draftsRepo: env.DRAFTS_REPO, request: (method, path, body, accept) => fetch(gh.api + path, { method, body, headers: { ...gh.headers, ...(accept && { accept }), authorization: `Bearer ${me.token}` } }) });
  let m;
  try {
    if (get && p === "/api/posts") return relay(await repo.posts(), "application/json");
    if (get && p === "/api/categories") return relay(await repo.categories(), "application/json");
    if (get && p === "/api/private") return relay(await repo.private(), "application/json");
    if (get && (m = p.match(/^\/api\/blog\/blob\/(\w+)$/))) return relay(await repo.blogImage(m[1]), "application/octet-stream");
    if (get && p === "/api/drafts") return relay(await repo.drafts(), "application/json");
    if (get && (m = p.match(/^\/api\/drafts\/blob\/(\w+)$/))) return relay(await repo.draftBlob(m[1]), "application/octet-stream");
    if (req.method !== "POST") return json({}, 404);
    if ((m = p.match(/^\/api\/upload\/(drafts|blog)$/))) return relay(await repo.upload(m[1], await read(req)), "application/json");
    if (p === "/api/private") return json(await repo.savePrivate(await parse(req)));
    if (p === "/api/categories") return json(await repo.saveCategories(await parse(req)));
    if (p === "/api/posts") return json(await repo.publish(await parse(req)), 201);
    if ((m = p.match(/^\/api\/drafts\/([a-z0-9]+)(\/delete)?$/))) return json(await (m[2] ? repo.removeDraft : repo.saveDraft)(m[1], await parse(req)));
    return json({}, 404);
  } catch (e) {
    if (e.code === 401) return json({ error: e.message }, 401, { "set-cookie": cookie(SID, "", 0) });
    if (typeof e.code === "number") return json({ error: e.message }, e.code);
    console.error("api", p, e.message);
    return json({ error: "GitHub에 연결하지 못했습니다" }, 502);
  }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    // 외부 사이트가 로그인된 브라우저를 이용해 글을 쓰지 못하게 한다
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers.get("origin") !== url.origin) return json({ error: "bad origin" }, 403);
    const me = await unseal(env.SESSION_SECRET, "session", cookies(req)[SID] ?? "");
    let res;
    if (url.pathname.startsWith("/auth/")) res = await auth(req, env, ctx, url, me);
    else if (url.pathname.startsWith("/api/")) res = await api(req, env, url, me);
    else if (url.pathname === "/") res = me ? await env.ASSETS.fetch(req) : go("/login");
    else if (PAGES.includes(url.pathname)) res = me ? await env.ASSETS.fetch(req) : go(`/login?next=${url.pathname.slice(1)}`);
    else return env.ASSETS.fetch(req);
    res = new Response(res.body, res);
    res.headers.set("cache-control", "no-store");
    for (const [k, v] of Object.entries(SECURITY)) res.headers.set(k, v);
    return res;
  },
};
