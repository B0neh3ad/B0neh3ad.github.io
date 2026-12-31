// 초안 상태 + 이 브라우저(IndexedDB)에 자동 저장. 기기 사이 동기화는 sync.js가 맡는다.
import { autoSlug, validate, findCategory, isPrivate, IMAGE_TYPES } from "./post-format.js";
import { BLOG, toBase64 } from "./remote.js";
import { prepareImage } from "./image.js";

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open("write", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("drafts", { keyPath: "id" });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
let db;
export const tx = async (mode, fn) => {
  db ??= await open();
  return new Promise((ok, no) => { const t = db.transaction("drafts", mode), r = fn(t.objectStore("drafts")); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); });
};

export const id = () => Math.random().toString(36).slice(2, 10);
// 비공개 글을 고치는 초안은 열 때마다 비공개에서 시작한다. 공개는 발행 화면에서 다시 골라야 한다
const safe = (d) => (d.origin ? { ...d, private: true } : d);
export const blank = () => ({ id: id(), title: "", body: "", category: "", newCategory: null, private: false, origin: null, tags: [], slug: "", slugTouched: false, toc: false, math: false, images: {}, updated: 0 });
export const isEmpty = (d) => !d.title.trim() && !d.body.trim();

export const store = {
  draft: blank(), meta: { groups: [], categories: [], tags: [], slugs: [] }, errors: {}, savedAt: 0, dirty: false,
  subs: new Set(), timer: 0,

  on(fn) { this.subs.add(fn); fn("init"); },
  emit(why) { for (const f of this.subs) f(why); },

  async load() {
    const late = JSON.parse(localStorage.getItem("wp-pending") ?? "null");
    const cur = late?.id ?? localStorage.getItem("wp-current");
    const d = cur && (await tx("readonly", (s) => s.get(cur)));
    if (d) { this.draft = safe(d); this.savedAt = d.updated; }
    if (late && late.updated > (d?.updated ?? 0)) { this.draft = { ...safe(late), images: { ...d?.images } }; this.dirty = true; await this.save(); }
    localStorage.removeItem("wp-pending");
  },
  list: async () => (await tx("readonly", (s) => s.getAll())).sort((a, b) => b.updated - a.updated),

  set(patch, why = "edit") {
    Object.assign(this.draft, patch);
    if ("category" in patch && this.isPrivate()) this.draft.private = true; // 비공개 카테고리를 거친 글은 직접 고르기 전에는 공개되지 않는다
    if ("slug" in patch) this.draft.slugTouched = Boolean(patch.slug);
    if ("title" in patch && !this.draft.slugTouched) this.draft.slug = autoSlug(this.draft.title);
    if (Object.keys(this.errors).length) this.errors = validate(this.draft, this.meta); // 한 번 제출한 뒤에는 고치는 즉시 오류가 사라진다
    this.dirty = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 700);
    this.emit(why);
  },
  async save() {
    clearTimeout(this.timer);
    if (!this.dirty || isEmpty(this.draft)) { return; }
    this.draft.updated = Date.now(); this.dirty = false;
    try {
      await tx("readwrite", (s) => s.put(this.draft));
      localStorage.setItem("wp-current", this.draft.id);
      this.savedAt = this.draft.updated;
    } catch (e) { this.dirty = true; this.savedAt = -1; }
    this.emit("saved");
  },
  async open(d) { await this.save(); this.reset((await tx("readonly", (s) => s.get(d.id))) ?? d); },
  async fresh() { await this.save(); this.reset(blank()); localStorage.removeItem("wp-current"); this.emit("saved"); },
  reset(d) { this.draft = safe(d); this.errors = {}; this.savedAt = d.updated; this.dirty = false; localStorage.setItem("wp-current", d.id); this.emit("replace"); },
  async remove(key) {
    const gone = await tx("readonly", (s) => s.get(key));
    if (gone) { const t = JSON.parse(localStorage.getItem("wp-removed") ?? "{}"); t[key] = gone.sync?.sha ?? null; localStorage.setItem("wp-removed", JSON.stringify(t)); } // 다음 동기화 때 GitHub에서도 지운다
    await tx("readwrite", (s) => s.delete(key));
    if (key === this.draft.id) { this.dirty = false; this.reset(blank()); localStorage.removeItem("wp-current"); }
    this.emit("saved");
  },
  check() { this.errors = validate(this.draft, this.meta); this.emit("errors"); return Object.keys(this.errors).length === 0; },
  isPrivate() { return isPrivate(this.draft, this.meta); },
  category() { return findCategory(this.draft, this.meta); },

  async addImage(file) {
    if (!IMAGE_TYPES.includes(file.type)) throw new Error("PNG, JPG, GIF, WebP 이미지만 넣을 수 있습니다");
    const draft = this.draft, img = await prepareImage(file), base64 = await toBase64(img), key = id();
    if (this.draft !== draft) throw new Error("다른 글을 열어 이미지를 넣지 않았습니다");
    draft.images[key] = { type: img.type, base64 };
    return `/assets/images/tmp-${key}.${img.type.split("/")[1]}`;
  },
  // 아직 올리지 않은 이미지는 초안 안의 데이터로 보여준다
  resolve(src) {
    const m = src.match(/^\/assets\/images\/tmp-([a-z0-9]+)\./), img = m && this.draft.images[m[1]];
    return img ? `data:${img.type};base64,${img.base64}` : /^\/(?!\/)/.test(src) ? BLOG + src : src;
  },
};
// 페이지를 떠나는 순간에는 IndexedDB 쓰기가 끝나지 않을 수 있어, 바로 써지는 localStorage에 글을 남기고 다음에 열 때 합친다
addEventListener("pagehide", () => {
  if (!store.dirty || isEmpty(store.draft)) return;
  try { localStorage.setItem("wp-pending", JSON.stringify({ ...store.draft, images: {}, updated: Date.now() })); } catch {}
  store.save();
});
document.addEventListener("visibilitychange", () => { if (document.hidden) store.save(); });
