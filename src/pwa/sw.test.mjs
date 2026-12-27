import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ORIGIN = "https://archik2025.github.io";
const BASE = ORIGIN + "/hearth-household-assistant/";

function loadWorker({ online = true, cacheNames = [], pages = [] } = {}) {
  const handlers = {}, stored = new Map(), deleted = [], navigated = [];
  const cache = { addAll: async () => {}, put: async (key, value) => { stored.set(key, value); } };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: async () => {},
    clients: {
      claim: async () => {},
      matchAll: async () => pages.map(url => ({ url, navigate: async to => { navigated.push(to); } })),
    },
  };
  vm.runInNewContext(readFileSync(new URL("../../sw.js", import.meta.url), "utf8"), {
    self, URL, Request: class { constructor(url) { this.url = url; } },
    caches: {
      open: async () => cache, keys: async () => cacheNames,
      delete: async key => { deleted.push(key); }, match: async key => stored.get(key),
    },
    fetch: async () => {
      if (!online) throw new TypeError("offline");
      return { ok: true, body: "fresh", clone() { return this; } };
    },
  });
  const request = async (url, method = "GET") => {
    let response; const waits = [];
    handlers.fetch({ request: { url, method }, respondWith: p => { response = p; }, waitUntil: p => waits.push(p) });
    const result = await response;
    await Promise.all(waits);
    return result;
  };
  const activate = async () => {
    let wait; handlers.activate({ waitUntil: p => { wait = p; } });
    await wait; await new Promise(resolve => setImmediate(resolve));
  };
  return { request, activate, stored, deleted, navigated };
}

test("Supabase and other cross-origin requests are never handled or cached", async () => {
  const sw = loadWorker();
  assert.equal(await sw.request("https://example.supabase.co/auth/v1/user"), undefined);
  assert.equal(await sw.request("https://example.supabase.co/rest/v1/household_members"), undefined);
  assert.equal(sw.stored.size, 0);
});

test("a cached shell never hides a newer deploy", async () => {
  const sw = loadWorker();
  sw.stored.set("/hearth-household-assistant/app.js", { body: "stale" });
  assert.equal((await sw.request(BASE + "app.js")).body, "fresh");
});

test("the cached shell is used offline", async () => {
  const sw = loadWorker({ online: false });
  sw.stored.set("/hearth-household-assistant/", { body: "cached" });
  assert.equal((await sw.request(BASE + "?swiggy=connected")).body, "cached");
});

test("sign-in parameters are not written to cache keys", async () => {
  const sw = loadWorker();
  await sw.request(BASE + "?code=secret");
  assert.deepEqual([...sw.stored.keys()], ["/hearth-household-assistant/"]);
});

test("upgrading from a broken worker clears its cache and reloads stuck pages once", async () => {
  const sw = loadWorker({ cacheNames: ["hearth-shell-v3", "hearth-shell-v14", "other"], pages: [BASE + "#", BASE + "#access_token=x"] });
  await sw.activate();
  assert.deepEqual(sw.deleted, ["hearth-shell-v3"]);
  assert.deepEqual(sw.navigated, [BASE]);

  const current = loadWorker({ cacheNames: ["hearth-shell-v14"], pages: [BASE] });
  await current.activate();
  assert.deepEqual(current.navigated, []);
});
