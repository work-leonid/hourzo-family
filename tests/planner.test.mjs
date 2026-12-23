import test from "node:test";
import assert from "node:assert/strict";
import { makeDevice } from "../packages/private/device.js";
import { wishStore } from "../packages/private/wishes.js";

test("personal planner is encrypted, preserves wishes and rejects stale edits", async () => {
  const device = await makeDevice("fixture", "user", "browser");
  const doc = { devices: [device.info], records: [] };
  let packet;
  const session = {
    device,
    load: async () => doc,
    call: async ({ op, personal }) => {
      if (op === "readWishes") return packet;
      assert.equal(op, "saveWishes");
      packet = personal;
    },
  };
  const store = wishStore(session);
  const next = {
    version: 1,
    items: [],
    links: [],
    notes: { "2027-01-01": "PRIVATE_NOTE" },
  };
  await store.savePlanner(undefined, next);
  assert(!JSON.stringify(packet).includes("PRIVATE_NOTE"));
  assert.equal(doc.workspace, undefined);
  const wish = {
    id: crypto.randomUUID(),
    type: "wish",
    visibility: "private",
    owner: "user",
    size: 1,
    title: "Wish",
    year: 2027,
  };
  await store.change(undefined, wish);
  assert.deepEqual((await store.load()).mine.planner, next);
  await assert.rejects(store.savePlanner(undefined, next), { status: 409 });
  await store.savePlanner(next, { ...next, notes: {} });
  assert.deepEqual((await store.load()).personal, [wish]);
  await assert.rejects(
    wishStore(session, true).savePlanner(next, next),
    /Read only/,
  );
  const other = await makeDevice("fixture", "user", "browser");
  await assert.rejects(
    wishStore({ ...session, device: other }).savePlanner(undefined, next),
    /Locked/,
  );
});

test("calendar additions only save the confirmed event, with date and time", async () => {
  const device = await makeDevice("fixture", "user", "browser");
  const doc = { devices: [device.info], revision: 3, records: [], history: [] };
  let stored;
  const session = {
    device,
    load: async () => doc,
    store: async (op, next) => {
      assert.equal(op, "save");
      stored = next;
    },
  };
  const plan = {
    name: "Class",
    a: 42,
    b: 42,
    time: "17:30",
    category: 4,
    c: 0,
    kind: 0,
  };
  await assert.rejects(
    wishStore(session, true).addFamilyEvent(2027, plan),
    /Read only/,
  );
  await assert.rejects(
    wishStore(session).addFamilyEvent(2027, { ...plan, time: "29:00" }),
    /Invalid change/,
  );
  assert.equal(stored, undefined);
  const next = await wishStore(session).addFamilyEvent(2027, plan);
  assert.equal(next, stored);
  assert.equal(next.revision, 4);
  const { id, ...saved } = next.records[0].plan;
  assert.ok(id);
  assert.deepEqual(saved, plan);
  assert.equal(next.records[0].year, 2027);
});

test("inline calendar edits keep the id, respect permissions and preserve other family changes", async () => {
  const plan = { id: crypto.randomUUID(), name: "Dinner", a: 30, b: 30,
    c: 1, kind: 0, time: "17:00", timeZone: "Asia/Baku", note: "New note" };
  let current = { revision: 1, records: [{ year: 2027, plan }], history: [] };
  const session = {
    device: { info: { uid: "user" } },
    load: async () => current,
    store: async (_, doc) => {
      current = doc;
    },
  };
  const original = { ...plan, note: "Old note" };
  const save = (viewer) => wishStore(session, viewer).editFamilyEvent(2027, original, "Lunch", "");
  await assert.rejects(save(true), /Read only/);
  await save(false);
  assert.equal(current.records.length, 1);
  const updated = current.records[0].plan;
  assert.equal(updated.id, plan.id);
  assert.equal(updated.name, "Lunch");
  assert.equal(updated.note, "New note");
  assert.equal(updated.timeZone, undefined);
  assert.equal(updated.time, undefined);
  await assert.rejects(save(false), { status: 409 });
});
