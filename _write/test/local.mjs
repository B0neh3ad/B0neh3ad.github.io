// 로컬에서 전체를 써 보는 환경: node test/local.mjs → 블로그 http://localhost:4200, 글쓰기 http://localhost:8799
// .local/ 에 저장소 사본을 만들고 진짜 서버 코드를 가짜 GitHub에 연결한다. 실제 저장소와 배포된 서버에는 닿지 않는다. 다시 켜면 처음 상태가 된다.
import http from "node:http"; import fs from "node:fs/promises"; import path from "node:path"; import { execFile, spawn } from "node:child_process"; import { promisify } from "node:util";
const run = promisify(execFile), W = path.resolve(import.meta.dirname, ".."), REPO = path.resolve(W, ".."), BOX = path.join(W, ".local"), SITE = path.join(W, ".local-site"), B = 4200, P = 8799, G = 8798, BLOG = `http://localhost:${B}`, LIVE = "https://b0neh3ad.github.io";
const env = { ...process.env, PATH: `/opt/homebrew/opt/ruby/bin:${process.env.PATH}`, BUNDLE_GEMFILE: `${REPO}/Gemfile`, LANG: "en_US.UTF-8", WRANGLER_SEND_METRICS: "false", CI: "1" };
await fs.rm(BOX, { recursive: true, force: true }); await run("git", ["clone", "-q", REPO, BOX]); await run("git", ["-C", BOX, "remote", "remove", "origin"]);
const { stdout } = await run("git", ["-C", REPO, "-c", "core.quotepath=false", "ls-files", "-m", "-o", "--exclude-standard"]);
for (const f of stdout.split("\n").filter((f) => f && !/^(\.claude|_write-prototype)\//.test(f))) await fs.cp(`${REPO}/${f}`, `${BOX}/${f}`); // 아직 커밋하지 않은 수정
await fs.writeFile(`${BOX}/_local.yml`, `url: ${BLOG}\nwrite_url: http://localhost:${P}\n`); await fs.symlink(`${W}/node_modules`, `${BOX}/_write/node_modules`);
for (const f of await fs.readdir(`${BOX}/_write`, { recursive: true })) if (!f.startsWith("node_modules") && /\.(js|mjs|html)$/.test(f)) { const p = `${BOX}/_write/${f}`, t = await fs.readFile(p, "utf8"); if (t.includes(LIVE)) await fs.writeFile(p, t.replaceAll(LIVE, BLOG)); }
const sec = `${BOX}/_write/src/security.mjs`; await fs.writeFile(sec, (await fs.readFile(sec, "utf8")).replace("img-src 'self'", `img-src 'self' ${BLOG}`)); // 로컬 블로그는 http라 이미지가 막힌다
const site = () => run("bundle", ["exec", "jekyll", "build", "-q", "-s", BOX, "-d", SITE, "--config", `${BOX}/_config.yml,${BOX}/_local.yml`], { cwd: REPO, maxBuffer: 1 << 26, env });
await Promise.all([site(), run("node", ["build.mjs"], { cwd: `${BOX}/_write` })]);
const { start, CLIENT } = await import(`${BOX}/_write/test/fake-github.mjs`), gh = await start(G);
let known = new Map(gh.repos["B0neh3ad/B0neh3ad.github.io"].files), queue = Promise.resolve();
gh.onCommit = (repo, files) => { if (!repo.endsWith("github.io")) return; queue = queue.then(async () => {
  for (const [f, s] of files) if (known.get(f) !== s) { await fs.mkdir(path.dirname(`${BOX}/${f}`), { recursive: true }); await fs.writeFile(`${BOX}/${f}`, gh.blobs.get(s)); }
  for (const f of known.keys()) if (!files.has(f)) await fs.rm(`${BOX}/${f}`, { force: true });
  known = new Map(files); await site();
}).catch((e) => console.error("빌드 실패", e.stderr ?? e)); };
const vars = { GITHUB_WEB: `http://127.0.0.1:${G}`, GITHUB_API: `http://127.0.0.1:${G}`, GITHUB_CLIENT_ID: CLIENT.id, GITHUB_CLIENT_SECRET: CLIENT.secret, SESSION_SECRET: "x".repeat(40) };
const w = spawn("npx", ["wrangler", "dev", "--local", "--port", String(P), "--ip", "127.0.0.1", ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { cwd: `${BOX}/_write`, env, detached: true, stdio: ["ignore", "ignore", "inherit"] });
process.on("exit", () => { try { process.kill(-w.pid); } catch {} }); for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(0));
const TYPE = { html: "text/html; charset=utf-8", css: "text/css", js: "text/javascript", svg: "image/svg+xml", json: "application/json", xml: "application/xml", jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
http.createServer(async (q, s) => {
  const p = decodeURIComponent(new URL(q.url, BLOG).pathname); let f = path.join(SITE, p), st = f.startsWith(SITE) && await fs.stat(f).catch(() => null);
  const head = { "cache-control": "no-store", "access-control-allow-origin": "*" };
  if (st?.isDirectory()) { if (!p.endsWith("/")) { s.writeHead(301, { location: `${encodeURI(p)}/` }); return s.end(); } f = path.join(f, "index.html"); st = await fs.stat(f).catch(() => null); }
  if (!st) { s.writeHead(404, { ...head, "content-type": TYPE.html }); return s.end(await fs.readFile(`${SITE}/404.html`).catch(() => "404")); }
  s.writeHead(200, { ...head, "content-type": TYPE[f.split(".").pop()] ?? "application/octet-stream" }); s.end(await fs.readFile(f));
}).listen(B, "localhost", () => console.log(`블로그 ${BLOG}, 글쓰기 http://localhost:${P}`));
