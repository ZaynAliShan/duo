/** "Last time, then fresh" (mockups/loading/duo-loading-options.html, option 3, picked 8 Dec): what each page last
 *  showed is kept on this device, so coming back paints it at once and the live copy replaces it a moment later.
 *  Memory first (instant between pages), IndexedDB behind it (survives closing the app).
 *  - Keys carry the build: a new deploy never paints data in the shape an older build fetched.
 *  - Keys carry the person (and pages add the couple): a shared phone never shows one account's money to another.
 *  - Sign-out wipes everything (lib/session.js); records older than two weeks go on the next start. */
const DB = "duo-pages", STORE = "pages";
const BUILD = process.env.DUO_BUILD || "dev";
const KEEP_MS = 14 * 24 * 3600 * 1000;
const mem = new Map();
let warming = null, warmedFor = null, dbP = null;

export const cacheKey = (userId, name, deps = []) => `${BUILD}|${userId}|${name}|${JSON.stringify(deps)}`;

/** "2:14 pm" today, "7 Dec, 2:14 pm" before — for "offline · last saved …". */
export function savedLabel(at, now = Date.now()) {
  if (!at) return "";
  const d = new Date(at), n = new Date(now);
  let h = d.getHours() % 12 || 12;
  const time = `${h}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() < 12 ? "am" : "pm"}`;
  if (d.toDateString() === n.toDateString()) return time;
  return `${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })}, ${time}`;
}

function openDb() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") return rej(new Error("no IndexedDB"));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error("blocked"));
  });
}
const db = () => (dbP ||= openDb().catch((e) => { dbP = null; throw e; }));

/** The remembered copy for a key, if memory has it: { data, at }. */
export function peek(key) { return (key && mem.get(key)) || null; }

/** Load this person's remembered pages into memory, once; everyone else's (and old builds', and anything older
 *  than two weeks) is deleted on the way. Resolves after at most `cap` ms — a slow disk never holds the app up. */
export function warm(userId, cap = 600) {
  if (!userId) return Promise.resolve();
  if (warmedFor !== userId || !warming) {
    warmedFor = userId;
    const pre = `${BUILD}|${userId}|`, old = Date.now() - KEEP_MS;
    warming = (async () => {
      try {
        const d = await db();
        await new Promise((res) => {
          const t = d.transaction(STORE, "readwrite"), r = t.objectStore(STORE).openCursor();
          r.onsuccess = () => {
            const c = r.result; if (!c) return;
            if (String(c.key).startsWith(pre) && c.value?.at > old) { if (!mem.has(c.key)) mem.set(c.key, c.value); }
            else c.delete();
            c.continue();
          };
          t.oncomplete = res; t.onerror = res; t.onabort = res;
        });
      } catch {}
    })();
  }
  return Promise.race([warming, new Promise((r) => setTimeout(r, cap))]);
}
/** Resolves once the device's copy is in memory (or there is none). */
export const whenWarm = () => warming || Promise.resolve();

/** Keep what a page just fetched. Memory at once; the disk write waits for an idle moment. */
export function remember(key, data) {
  if (!key || data == null) return;
  const rec = { data, at: Date.now() };
  mem.set(key, rec);
  const write = async () => { try { const d = await db(); d.transaction(STORE, "readwrite").objectStore(STORE).put(rec, key); } catch {} };
  if (typeof window === "undefined") return;
  (window.requestIdleCallback || ((f) => setTimeout(f, 200)))(write);
}
export async function forget(key) {
  mem.delete(key);
  try { const d = await db(); d.transaction(STORE, "readwrite").objectStore(STORE).delete(key); } catch {}
}

/** Sign-out: nothing of this person stays on the device. */
export async function forgetAll() {
  mem.clear(); warming = null; warmedFor = null;
  try { (await dbP)?.close(); } catch {}
  dbP = null;
  if (typeof indexedDB === "undefined") return;
  await new Promise((res) => { try { const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = () => res(); } catch { res(); } });
}
