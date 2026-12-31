// dist/ 를 만든다: 묶은 스크립트 + 화면 + 블로그와 같은 스타일. 블로그 스타일을 바꾸면 다시 배포해야 반영된다.
import { build } from "esbuild";
import { rm, mkdir, cp, writeFile } from "node:fs/promises";
import { SECURITY } from "./src/security.mjs";
process.chdir(import.meta.dirname);
await rm("dist", { recursive: true, force: true });
await mkdir("dist/blog", { recursive: true });
await build({ entryPoints: { app: "client/main.js", categories: "client/categories.js", private: "client/reader.js" }, bundle: true, format: "esm", minify: true, outdir: "dist", loader: { ".woff2": "dataurl", ".woff": "empty", ".ttf": "empty" } });
await cp("static", "dist", { recursive: true });
for (const f of ["base", "calm"]) await cp(`../assets/css/redesign/${f}.css`, `dist/blog/${f}.css`);
await cp("../assets/images/favicon.svg", "dist/favicon.svg");
await writeFile("dist/_headers", `/*\n${Object.entries(SECURITY).map(([k, v]) => `  ${k}: ${v}`).join("\n")}\n  x-robots-tag: noindex\n`);
