import assert from "node:assert/strict"; import fs from "node:fs"; import { Marked } from "marked"; import { widthOf, locate, resize } from "../client/image-size.js";
const md = new Marked({ gfm: true });
const spots = (body) => { let base = 0; return md.lexer(body).flatMap((t) => { const r = locate([t], t.raw, base); base += t.raw.length; return r; }); };
const set = (body, n, w) => { const c = resize(body, spots(body)[n], w); return body.slice(0, c.from) + c.insert + body.slice(c.to); };
const A = "글\n\n![a](/x.png)\n\n끝";
assert.equal(set(A, 0, "50%"), '글\n\n![a](/x.png){: width="50%"}\n\n끝'); assert.equal(set(set(A, 0, "50%"), 0, "75%"), '글\n\n![a](/x.png){: width="75%"}\n\n끝'); assert.equal(set(set(A, 0, "50%"), 0, null), A);
assert.equal(set('![a](/x.png){: .c width="300" height="20"}', 0, "50%"), '![a](/x.png){: .c width="50%"}'); assert.equal(set('![a](/x.png){: .c width="300"}', 0, null), "![a](/x.png){: .c}");
assert.equal(set('<img src="/x.png" width=300 height="10" alt="a">', 0, "50%"), '<img src="/x.png" alt="a" width="50%">'); assert.equal(set('<img src="/x.png" style="width: 30%; color: red" />', 0, "50%"), '<img src="/x.png" style="color: red" width="50%" />'); assert.equal(set('<img src="/x.png" style="width:30%">', 0, null), '<img src="/x.png">');
const same = "`![a](/x.png)` 그리고 ![a](/x.png)\n\n```\n![a](/x.png)\n```\n\n- 하나\n\n      ![a](/x.png)\n\n- ![a](/x.png) ![a](/x.png)\n\n> ![a](/x.png)  \n> 글\n\n| a |\n|---|\n| ![a](/x.png) |\n\n[![a](/x.png)](/y)";
const s = spots(same); assert.equal(s.length, 6); assert.ok(s.every((x) => same.startsWith(x.raw, x.at))); assert.equal(new Set(s.map((x) => x.at)).size, 6); assert.ok(set(same, 0, "50%").startsWith("`![a](/x.png)` 그리고 ![a](/x.png){: width")); assert.ok(set(same, 1, "50%").includes("- ![a](/x.png){: width=\"50%\"} ![a]")); assert.ok(set(same, 5, "50%").endsWith('[![a](/x.png){: width="50%"}](/y)'));
assert.equal(resize("바뀜", { at: 0, raw: "![a](/x.png)" }, "50%"), null);
assert.deepEqual(['width="50%"', "width=300", 'width="300px"', 'style="max-width:10%; width: 40%"', 'alt="x"'].map(widthOf), ["50%", "300", "300", "40%", null]);
// 실제 글: 찾은 자리가 모두 이미지이고, 크기를 줬다 지우면 원문 그대로다
let n = 0; for (const d of fs.readdirSync("../_posts")) if (fs.statSync(`../_posts/${d}`).isDirectory()) for (const f of fs.readdirSync(`../_posts/${d}`)) { const body = fs.readFileSync(`../_posts/${d}/${f}`, "utf8").replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, ""); spots(body).forEach((x, i) => { assert.ok(x && body.startsWith(x.raw, x.at), f); assert.equal(set(set(body, i, "50%"), i, null), body, f); n++; }); }
assert.ok(n > 30); console.log(`이미지 크기 규칙 통과 (글 속 이미지 ${n}개)`);
