import test from "node:test";
import assert from "node:assert/strict";
import { captureTags, draftBook, splitLines } from "../apps/web/task-flow.js";
import {
  occurrence,
  rollRoutines,
  routineDates,
} from "../apps/web/routines.js";
import { taskPhotos } from "../packages/private/task-photos.js";

test("capture accepts one unambiguous recipient and leaves URL fragments and numbers intact", () => {
  const people = [{ name: "Анна", userId: "a" }];
  assert.deepEqual(
    captureTags('Договор #3 #"Мой проект" @анна https://example.org/#x', people),
    {
      title: "Договор #3 https://example.org/#x",
      project: "Мой проект",
      recipient: "a",
    },
  );
  assert.equal(
    captureTags("Текст @анна", [...people, ...people]).title,
    "Текст @анна",
  );
  assert.deepEqual(splitLines("- [ ] One\r\n2. Two\n\n• Three"), [
    "One",
    "Two",
    "Three",
  ]);
});
test("draft writes serialize snapshots, restore the latest edit and clear on submit", async () => {
  let stored = null;
  const access = async (k, v) => (v === undefined ? stored : (stored = v));
  const drafts = await draftBook(access, assert.fail);
  drafts.set("quick", { text: "a" });
  drafts.set("quick", { text: "b", parsedTitle: { incomplete: true } });
  await drafts.saved();
  const reopened = await draftBook(access, assert.fail);
  assert.deepEqual(reopened.get("quick"), { text: "b" });
  reopened.delete("quick");
  await reopened.saved();
  assert.equal(stored, null);
});
test("repeats preserve the interval across years and skip paused or missed days", () => {
  const rule = { start: "2026-12-31", interval: 3 };
  assert.equal(occurrence(rule, "2027-01-01"), "2027-01-03");
  const item = {
    slot: rule.start,
    routine: { ...rule, resume: "2027-01-04" },
    checklist: [{ done: true }],
  };
  assert.equal(rollRoutines([item], "2027-01-01"), true);
  assert.equal(item.slot, "2027-01-06");
  assert.equal(item.checklist[0].done, false);
  assert.deepEqual(routineDates(item, "2027-01-01", "2027-01-10"), [
    "2027-01-06",
    "2027-01-09",
  ]);
  assert.equal(occurrence({ ...rule, days: [1] }, "2027-01-01"), "2027-01-04");
});
test("attachment parts survive moving from a task to a project note and can be read offline", async () => {
  const cache = new Map(),
    uploaded = [];
  const photos = taskPhotos(
    async (req) => uploaded.push(req),
    async (k, v) => (v === undefined ? cache.get(k) : cache.set(k, v)),
    () => true,
  );
  const bytes = new Uint8Array(800001).fill(123);
  const file = await photos.createFile(new File([bytes], "example.pdf"));
  const task = { items: [{ files: [file] }] };
  const note = { items: [{ entries: [{ files: [file] }] }] };
  const first = await photos.prepare(null, task);
  assert.equal(first.added.length, 3);
  assert.deepEqual(await photos.prepare(task, note), {
    added: [],
    removed: [],
  });
  assert.deepEqual(
    new Uint8Array(await (await photos.readFile(file)).arrayBuffer()),
    bytes,
  );
  assert.equal(uploaded.length, 3);
  assert.deepEqual((await photos.prepare(note, null)).removed, first.added);
});
