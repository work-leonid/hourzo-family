import { test } from "node:test";
import assert from "node:assert/strict";
import { taskPhotos } from "../packages/private/task-photos.js";
import { makeDevice } from "../packages/private/device.js";
import { wishStore } from "../packages/private/wishes.js";

test("photo bytes and item details stay out of family data, repeated references share immutable bytes", async () => {
  const device = await makeDevice("demo", "owner", "browser");
  const doc = { devices: [device.info], records: [] };
  const local = new Map(),
    remote = new Map();
  let packet,
    uploads = 0;
  const call = async ({ op, personal, photos, id, data }) => {
    if (op === "readWishes") return packet;
    if (op === "saveWishes") {
      for (const key of photos?.removed || []) remote.delete(key);
      packet = personal;
    } else if (op === "putTaskPhoto") {
      uploads++;
      remote.set(id, data);
    } else if (op === "readTaskPhoto") return remote.get(id);
    else assert.fail(op);
  };
  const cache = async (id, data) => {
    if (data === undefined) return local.get(id);
    if (data === null) local.delete(id);
    else local.set(id, data);
  };
  const photos = taskPhotos(call, cache, () => true);
  const store = wishStore(
    { device, call, load: async () => doc },
    false,
    "owner",
    photos,
  );
  const bytes = new TextEncoder().encode("sample image bytes");
  const photo = {
    ...(await photos.create(bytes)),
    url: "https://example.org/private-item",
    favorite: true,
  };
  const task = {
    id: "first",
    type: "task",
    title: "shopping",
    photos: [photo],
  };
  const first = { version: 1, items: [task], links: [] };
  await store.savePlanner(undefined, first);
  assert.equal(uploads, 1);
  assert.equal(doc.workspace, undefined);
  for (const data of [
    JSON.stringify(packet),
    remote.get(photo.id),
    local.get(photo.id),
  ]) {
    assert(!data.includes(photo.key));
    assert(!data.includes(photo.url));
    assert(!data.includes("sample image bytes"));
  }
  local.clear();
  const reopened = (await store.load()).mine.planner.items[0].photos[0];
  const result = await photos.read(reopened);
  assert.deepEqual(
    Buffer.from(result.src.split(",")[1], "base64"),
    Buffer.from(bytes),
  );
  assert(result.cached);
  const copy = {
    ...first,
    items: [{ ...task, id: "copy", photos: [{ ...photo, size: "M" }] }],
  };
  await store.savePlanner(first, copy);
  assert.equal(uploads, 1);
  assert.equal(remote.size, 1);
  await store.savePlanner(copy, { ...first, items: [] });
  assert.equal(remote.size, 0);
  assert.equal(local.size, 0);
});
