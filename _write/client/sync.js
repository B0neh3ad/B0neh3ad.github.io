// 기기 사이 동기화. 원칙: 이 기기의 저장이 먼저이고, 어느 쪽 글도 말없이 덮어쓰지 않는다.
// draft.sync = { sha: 마지막으로 맞춘 GitHub 버전, updated: 그때의 저장 시각 }
import { store, tx, id as newId, isEmpty } from "./store.js";
import { toast } from "./ui.js";
import { listDrafts, saveDraft, deleteDraft, draftImage } from "./remote.js";

const IDLE = 30_000;
export const syncState = { running: false, error: "", expired: false, last: 0 };
export const isSynced = (d) => Boolean(d.sync?.sha) && d.sync.updated === d.updated;
const changed = (d) => d.sync?.updated !== d.updated && !isEmpty(d);
export const needsSync = () => syncState.running || changed(store.draft) || Object.keys(removed()).length > 0;
const get = (k) => tx("readonly", (s) => s.get(k)), put = (d) => tx("readwrite", (s) => s.put(d));
const removed = () => JSON.parse(localStorage.getItem("wp-removed") ?? "{}");
const setRemoved = (fn) => { const t = removed(); fn(t); localStorage.setItem("wp-removed", JSON.stringify(t)); };

// 겹침(409)은 오류가 아니라 결과로 다룬다
const conflict = (e) => { if (e.status === 409) return { conflict: true }; throw e; };

// 올리거나 내려받는 사이에 사용자가 더 쓴 내용을 잃지 않도록, 열려 있는 글은 화면의 객체에 바로 반영한다
async function patch(key, p) {
  if (store.draft.id === key) { Object.assign(store.draft, p); if (await get(key)) await put(store.draft); return; }
  const d = await get(key); if (d) await put({ ...d, ...p });
}
// 이미지를 올린 결과를 기억해 다음 저장에서 다시 올리지 않는다
async function keepShas(d) {
  const now = store.draft.id === d.id ? store.draft : await get(d.id); if (!now) return;
  let hit = false;
  for (const [k, i] of Object.entries(d.images)) if (i.sha && now.images[k] && !now.images[k].sha) { now.images[k].sha = i.sha; hit = true; }
  if (hit && await get(d.id)) await put(now);
}
async function push(d) {
  const sent = d.updated, r = await saveDraft(d, d.sync?.sha ?? null).catch(conflict);
  if (r.conflict) return false;
  if (d.id in removed()) setRemoved((t) => { t[d.id] = r.sha; }); // 올리는 사이에 지운 글
  await patch(d.id, { sync: { sha: r.sha, updated: sent } });
  await keepShas(d);
  return true;
}
async function download(r, local) {
  const images = {};
  for (const i of r.images) images[i.key] = local?.images?.[i.key] ?? { type: i.type, base64: await draftImage(i.sha), sha: i.sha };
  const { sha, ...d } = r;
  return { ...d, images, sync: { sha, updated: r.updated } };
}
const same = (a, b) => ["title", "body", "category", "slug", "toc", "math"].every((k) => a[k] === b[k]) && a.tags.join("\n") === b.tags.join("\n") && ["newCategory", "origin"].every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null)) && Boolean(a.private) === Boolean(b.private);

async function run() {
  const remote = await listDrafts();
  const gone = removed();
  for (const [key, sha] of Object.entries(gone)) {
    const r = remote.find((x) => x.id === key);
    if (r) {
      const out = await deleteDraft(key, sha, r.title).catch(conflict);
      if (out.conflict) toast("다른 기기에서 고친 글이라 지우지 않았습니다"); else remote.splice(remote.indexOf(r), 1);
    }
    setRemoved((t) => { delete t[key]; });
  }
  for (const r of remote) {
    if (r.id in removed()) continue;
    let l = await get(r.id);
    if (l?.sync?.sha === r.sha) continue;
    if (l && same(l, r)) { await patch(r.id, { sync: { sha: r.sha, updated: l.updated } }); continue; }
    const fresh = await download(r, l); // 여기서 시간이 걸리므로 이 기기의 상태를 다시 읽는다
    if (store.draft.id === r.id) await store.save();
    l = await get(r.id);
    if (r.id in removed() || (store.draft.id === r.id && store.dirty)) continue; // 지금 막 쓰는 중이면 다음 동기화에서
    if (l && changed(l)) {
      // 양쪽에서 고쳤다: 이 기기의 글은 새 글로 떼어 놓고, GitHub의 글은 원래 자리에 둔다
      const copy = { id: newId(), sync: null, conflict: true };
      if (store.draft.id === r.id) { Object.assign(store.draft, copy); await put(store.draft); localStorage.setItem("wp-current", copy.id); } else await put({ ...l, ...copy });
      await put(fresh);
      toast("다른 기기에서 고친 내용이 있어 두 글을 모두 남겼습니다");
    } else {
      await put(fresh);
      if (store.draft.id === r.id) { store.reset(fresh); toast("다른 기기에서 쓴 내용을 불러왔습니다"); }
    }
  }
  const ids = new Set(remote.map((r) => r.id));
  for (const d of await store.list()) {
    if (!d.sync?.sha || ids.has(d.id)) continue;
    // 다른 기기에서 지우거나 발행한 글. 이 기기에서 더 고쳤다면 새 글로 남긴다
    if (changed(d) || (store.draft.id === d.id && store.dirty)) { await patch(d.id, { sync: null }); continue; }
    await tx("readwrite", (s) => s.delete(d.id));
    if (store.draft.id === d.id) { await store.fresh(); toast("다른 기기에서 지우거나 발행한 글입니다"); }
  }
  for (const d of await store.list()) if (changed(d) && !(d.id in removed())) await push(d); // 409면 다음 동기화에서 겹침으로 처리
}

let chain = Promise.resolve(), waiting = null, idle = 0;
const locked = (fn) => (chain = chain.then(async () => {
  syncState.running = true; store.emit("sync");
  try { await fn(); syncState.error = ""; syncState.expired = false; syncState.last = Date.now(); } catch (e) { syncState.error = `${e.message}. 이 기기에는 저장돼 있습니다`; syncState.expired = e.status === 401; }
  syncState.running = false; store.emit("saved");
}));
// 이미 기다리는 동기화가 있으면 그것을 함께 기다린다
export const sync = () => (waiting ??= locked(() => { waiting = null; return run(); }));
export const pushCurrent = () => locked(async () => { const d = await get(store.draft.id); if (d && changed(d)) await push(d); });

export function startSync() {
  sync();
  store.on((w) => { if (w === "saved" || w === "init" || w === "sync" || w === "errors" || w === "sheet") return; clearTimeout(idle); idle = setTimeout(sync, IDLE); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) store.save().then(sync); else if (Date.now() - syncState.last > 5000) sync(); });
  addEventListener("online", sync);
}
