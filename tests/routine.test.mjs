import { test } from "node:test";
import assert from "node:assert/strict";
import { wishStore } from "../packages/private/wishes.js";
import { scheduleAlerts } from "../apps/web/reminder-actions.js";
import { setTaskDone } from "../apps/web/completion.js";

test("a recurring checklist resets independently and retains its project", () => {
  const item = {
    type: "task",
    id: "one",
    title: "Breakfast",
    cadence: "daily",
    checklist: [{ title: "Milk", done: true }],
  };
  let model = {
    items: [item, { type: "project", id: "p" }],
    links: [{ source: "one", target: "p", kind: "partOf" }],
  };
  model = setTaskDone(model, item, true);
  const next = model.items.at(-1);
  assert.equal(next.checklist[0].done, false);
  assert.equal(model.links.at(-1).source, next.id);
  assert.equal(item.checklist[0].done, true);
  model = setTaskDone(model, item, false);
  assert.equal(model.items.length, 2);
});

test("assignments share only selected fields, enforce ownership and schedule only for the recipient", async () => {
  let doc = {
    devices: ["from", "to", "other"].map((uid) => ({ uid, kind: "browser" })),
    records: [],
    revision: 1,
  };
  const store = (uid, viewer = false) =>
    wishStore(
      {
        device: { info: { uid } },
        call:async ()=>({}),
        load: async () => doc,
        store: async (op, next) => {
          doc = next;
        },
      },
      viewer,
    );
  const input = {
    to: "to",
    slot: "2027-01-02",
    time: "10:00",
    title: "Print",
    description: "private",
    money: 42,
    checklist: ["private"],
  };
  const sender = store("from"),
    recipient = store("to");
  await assert.rejects(store("from", true).assignTask("a", undefined, input));
  await sender.assignTask("a", undefined, input);
  const [assignment] = doc.assignments;
  assert.match(assignment.signal,/^[a-f0-9]{32}$/);
  assert.deepEqual(assignment, {
    signal:assignment.signal,
    id: "a",
    title: "Print",
    slot: input.slot,
    time: input.time,
    from: "from",
    to: "to",
    done: false,
  });
  const ticks = (uid) =>
    scheduleAlerts(
      "device",
      { zone: "UTC", leads: [0] },
      { uid, doc, mine: {} },
      null,
      "en",
      Date.parse("2027-01-01T00:00Z"),
    ).ticks;
  assert.equal(ticks("from").length, 0);
  assert.equal(ticks("other").length, 0);
  assert.equal(ticks("to")[0].at, Date.parse("2027-01-02T10:00Z"));
  assert(!ticks("to")[0].body.includes("Print"));
  await assert.rejects(
    store("other").assignTask("a", assignment, { done: true }),
  );
  await recipient.assignTask("a", assignment, { done: true, title: "Changed" });
  assert.equal(doc.assignments[0].title, "Print");
  assert.equal(ticks("to").length, 0);
  await assert.rejects(sender.assignTask("a", assignment, null));
  await sender.assignTask("a", doc.assignments[0], null);
  assert.deepEqual(doc.assignments, []);
});
