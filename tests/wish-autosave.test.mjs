import assert from "node:assert/strict";
import test from "node:test";
import { autosave } from "../apps/web/wish-autosave.js";

test("edits during an in-flight wish save use the acknowledged revision", async () => {
  let draft = "A",
    saved = "",
    release;
  const writes = [];
  const first = new Promise((resolve) => {
    release = resolve;
  });
  const saver = autosave(
    () => draft !== saved && [saved, draft],
    async (pair) => {
      writes.push(pair);
      await first;
      saved = pair[1];
    },
    () => {},
  );
  const pending = saver.flush();
  draft = "B";
  saver.schedule();
  assert.equal(saver.flush(), pending);
  release();
  assert.equal(await pending, true);
  assert.deepEqual(writes, [
    ["", "A"],
    ["A", "B"],
  ]);
});

test("failed wish saves can be retried with the latest text", async () => {
  let draft = "A",
    saved,
    offline = true;
  const phases = [];
  const saver = autosave(
    () => draft !== saved && draft,
    async (text) => {
      if (offline) throw Error("offline");
      saved = text;
    },
    (phase) => phases.push(phase),
  );
  assert.equal(await saver.flush(), false);
  offline = false;
  draft = "B";
  assert.equal(await saver.flush(), true);
  assert.equal(saved, "B");
  assert.deepEqual(phases, ["saving", "error", "saving", "saved"]);
});
