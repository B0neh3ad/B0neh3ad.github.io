import { store } from "./store.js";
import { h, toast } from "./ui.js";
import { pushCurrent, sync } from "./sync.js";
import { api, upload, BLOG, loadPrivate, savePrivate } from "./remote.js";
import { postFile, imageFile, removal, ownImages, refs, catsText, CATS } from "./private.js";
import { buildFile, today, SLUG } from "./post-format.js";
import { pagePath } from "./category.js";

// GitHub Pages가 새 글을 올릴 때까지 기다린다. 보통 1분 안팎이다
async function live(url, open) {
  for (const end = Date.now() + 5 * 60_000; open() && Date.now() < end;) {
    if (await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.ok, () => false)) return true;
    await new Promise((r) => setTimeout(r, 5000));
  }
  return false;
}

// 비공개 저장소에 글, 이미지, 새 비공개 카테고리를 커밋 하나로 저장한다
async function keep(d) {
  const priv = await loadPrivate(), o = d.origin, old = o && priv.posts.find((p) => p.file === o.file), slug = o?.slug ?? (SLUG.test(d.slug) ? d.slug : `note-${d.id}`);
  let file = o?.file ?? `${today()}-${slug}.md`; for (let i = 2; !o && priv.posts.some((p) => p.file === file); i++) file = `${today()}-${slug}-${i}.md`;
  const mine = old ? ownImages(old, priv.posts) : [], taken = new Set([...priv.images.keys()].filter((n) => !mine.includes(n)));
  const f = buildFile({ ...d, slug }, store.meta, taken), files = [{ path: postFile(file), text: f.text }];
  for (const i of f.images) files.push({ path: imageFile(i.path.split("/").pop()), sha: i.sha ?? await upload("drafts", i.base64) });
  const now = refs(f.text); for (const n of mine) if (!now.includes(n) && priv.images.has(n)) files.push({ path: imageFile(n), text: null });
  if (f.newCategory && !priv.cats.some((c) => c.name === f.newCategory.name)) files.push({ path: CATS, text: catsText([...priv.cats, f.newCategory]) });
  await savePrivate(files, priv, `Save private post: ${d.title.trim()}`, { [postFile(file)]: old ? o.oid : null });
  return file;
}

let busy = false;
export async function publish() {
  if (busy) return;
  if (!store.check()) {
    const el = document.querySelector("dialog[open] .is-error") ?? document.querySelector(".is-error");
    (el?.querySelector?.("input") ?? el)?.focus?.();
    dispatchEvent(new CustomEvent("publish-blocked"));
    return;
  }
  busy = true;
  const secret = store.isPrivate(), origin = store.draft.origin;
  await store.save();
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  const box = h("div", { class: "dlg__in result" }), dlg = h("dialog", { class: "dlg", "aria-label": "발행" }, box);
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.oncancel = (e) => { if (busy) e.preventDefault(); };
  box.replaceChildren(h("span", { class: "spin" }), h("p", { role: "status" }, "글을 저장하는 중입니다"));
  dlg.showModal();

  const pushed = pushCurrent(); // 목록에서 지우기 전에 마지막 내용을 초안 저장소 기록에 남긴다
  let status = 0, r = {}, f;
  try {
    if (secret) { r = { file: await keep(store.draft) }; status = 200; } else {
    f = buildFile(store.draft, store.meta);
    const images = [];
    for (const i of f.images) images.push({ path: i.path, sha: await upload("blog", i.base64) });
    r = await (await api("/posts", { path: f.path, text: f.text, title: store.draft.title, images, category: f.newCategory })).json(); status = 201; }
  } catch (e) { status = e.status ?? 0; r = { error: e.message }; }
  busy = false;

  if (status === 200) {
    const title = store.draft.title; await pushed; await store.remove(store.draft.id); sync(); dispatchEvent(new Event("published")); dlg.oncancel = null;
    box.replaceChildren(h("h2", {}, "비공개로 저장했습니다"), h("p", { class: "result__title" }, title), h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "새 글"), h("a", { class: "btn btn--main", href: `/private?p=${encodeURIComponent(r.file)}` }, "글 보기")));
    box.querySelector(".btn--main").focus(); return;
  }
  if (status === 201) {
    // 공개된 뒤에 비공개 사본을 지운다
    if (origin) await loadPrivate().then((p) => { const x = p.posts.find((y) => y.file === origin.file); return x && savePrivate(removal(x, p), p, `Publish: ${x.title}`); }).catch(() => toast("비공개 글 목록에 사본이 남아 있습니다"));
    const title = store.draft.title;
    await pushed;
    await store.remove(store.draft.id);
    sync(); dispatchEvent(new Event("published"));
    const url = BLOG + f.url, note = h("p", { class: "result__live", role: "status" }, "블로그에 반영되는 중입니다. 1분쯤 걸리고, 창을 닫아도 발행은 계속됩니다.");
    const view = h("a", { class: "btn btn--main", href: `${url}#write=in`, hidden: true }, "글 보기");
    dlg.oncancel = null;
    box.replaceChildren(
      h("h2", {}, "발행했습니다"), h("p", { class: "result__title" }, title), note,
      h("dl", {}, f.newCategory && [h("dt", {}, "새 카테고리"), h("dd", {}, f.newCategory.name)], h("dt", {}, "파일"), h("dd", {}, [f.path, ...f.images.map((i) => i.path), ...(f.newCategory ? [pagePath(f.newCategory), "_data/navigation.yml"] : [])].map((p) => h("code", {}, p))), h("dt", {}, "커밋"), h("dd", {}, h("code", {}, r.commit.slice(0, 7)))),
      h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "새 글"), view));
    box.querySelector("button").focus();
    if (await live(url, () => dlg.isConnected)) { note.textContent = "블로그에 올라갔습니다."; view.hidden = false; view.focus(); }
    else if (dlg.isConnected) { note.replaceChildren("아직 블로그에 보이지 않습니다. ", h("a", { href: "https://github.com/B0neh3ad/B0neh3ad.github.io/actions", target: "_blank", rel: "noopener" }, "빌드 상태"), "를 확인해 주세요."); view.hidden = false; }
    return;
  }
  const expired = status === 401;
  box.replaceChildren(
    h("h2", {}, expired ? "로그인이 만료됐습니다" : secret ? "저장하지 못했습니다" : "발행하지 못했습니다"),
    h("p", {}, expired ? "쓰던 글은 임시저장돼 있습니다. 다시 로그인하면 이어서 쓸 수 있습니다." : r.error), r.detail && h("pre", {}, r.detail),
    h("div", { class: "row" }, h("button", { type: "button", class: "btn", onclick: () => dlg.close() }, "닫기"), expired ? h("a", { class: "btn btn--main", href: "/auth/login" }, "로그인") : h("button", { type: "button", class: "btn btn--main", onclick: () => { dlg.close(); publish(); } }, "다시 시도")));
}
