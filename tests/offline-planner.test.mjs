import { test } from "node:test";
import assert from "node:assert/strict";
import { offlinePlanner } from "../apps/web/offline-planner.js";

test("offline drafts survive reload and never replace an independent remote edit", async (t) => {
  const events = new EventTarget();
  t.mock.method(globalThis, "setInterval", () => {});
  globalThis.window = events;
  t.after(() => {
    delete globalThis.window;
  });
  const copies = new Map();
  const cache = {
    async draft(key, value) {
      if (value === null) copies.delete(key);
      else if (value) copies.set(key, structuredClone(value));
      return structuredClone(copies.get(key));
    },
  };
  const base = { version: 1, items: [] },
    next = { ...base, items: ["new"] };
  let resolveConflict;
  let remote = base,
    online = true,
    state,
    allowed = true,
    writes = 0;
  const session = {
    device: { info: { id: "a" } },
    current: () => ({ revision: 1 }),
  };
  function boot() {
    const store = {
      async load() {
        if (!online) throw new TypeError("Network");
        return { mine: { planner: remote } };
      },
      async savePlanner(before, after) {
        if (!online) throw new TypeError("Network");
        assert.deepEqual(before, remote);
        remote = after;
        writes++;
      },
    };
    const resume = offlinePlanner(
      store,
      session,
      cache,
      false,
      () => allowed,
      (s, resolve) => {
        state = s;
        resolveConflict = resolve;
      },
    );
    return { ...store, resume };
  }
  const a = boot();
  await a.resume();
  online = false;
  assert.deepEqual((await a.loadPlanner()).mine.planner, base);
  await a.savePlanner(base, next);
  assert.equal(state, "pending");
  const b = boot();
  await b.resume();
  assert.deepEqual((await b.loadPlanner()).mine.planner, next);
  await assert.rejects(a.savePlanner(base, base), { status: 409 });
  online = true;
  remote = { ...base, items: ["elsewhere"] };
  await b.resume();
  assert.equal(state, "conflict");
  assert.equal(typeof resolveConflict, "function");
  assert.equal(writes, 0);
  assert.deepEqual(copies.get("planner").next, next);
  remote = base;
  await b.resume();
  assert.equal(writes, 1);
  assert.equal(copies.has("planner"), false);
  assert.deepEqual(remote, next);
  online = false;
  await b.savePlanner(next, base);
  online = true;
  remote = { ...base, items: ["updated elsewhere"] };
  await b.resume();
  const stale = resolveConflict;
  await b.savePlanner(base, { ...base, items: ["newer local copy"] });
  await assert.rejects(stale(), { status: 409 });
  await b.resume();
  await resolveConflict();
  assert.equal(state, "");
  assert.equal(copies.has("planner"), false);
  assert.deepEqual(copies.get("planner-copy").planner, remote);
  assert.equal(writes, 1);
  online = false;
  allowed = false;
  await assert.rejects(b.loadPlanner(), TypeError);
  await assert.rejects(b.savePlanner(next, base), TypeError);
});
