import assert from "node:assert/strict";
import test from "node:test";
import { pendingPatch, replayYear } from "../apps/web/offline-calendar.js";

const shared = { id: "a", annual: true, name: "Anniversary" };
const other = { id: "b", name: "Trip" };
const changed = { ...shared, name: "Birthday" };
const draft = { revision: 1, saved: [shared, other], plans: [changed] };
test("offline patch preserves unrelated additions and drops acknowledged changes", () => {
  const extra = { id: "c", name: "Added elsewhere" };
  assert.deepEqual(
    pendingPatch(draft, { revision: 5, plans: [other, extra, shared] }),
    { format: 3, revision: 5, upsert: [changed], remove: ["b"] },
  );
  assert.deepEqual(
    pendingPatch(draft, {
      revision: 6,
      plans: [{ name: "Birthday", annual: true, id: "a" }, extra],
    }),
    { format: 3, revision: 6, upsert: [], remove: [] },
  );
});
test("conflicting edits and removals never silently restore or delete an event", () => {
  for (const plans of [
    [other],
    [shared, { ...other, name: "Moved elsewhere" }],
    [{ ...shared, name: "Changed elsewhere" }],
  ]) {
    assert.equal(pendingPatch(draft, { revision: 4, plans }), null);
  }
});
test("inactive year retains its draft if the version changes during replay", async () => {
  let clears = 0,
    writes = 0,
    active = 2027;
  const cache = {
    async draft(year, value) {
      assert.equal(year, 2028);
      if (value === null) clears++;
      return draft;
    },
  };
  const session = {
    async transport(url, options) {
      assert.equal(url, "/api/2028");
      if (!options)
        return Response.json({ revision: 5, plans: [shared, other] });
      writes++;
      assert.equal(JSON.parse(options.body).revision, 5);
      return new Response(null, { status: 409 });
    },
  };
  const replay = () => replayYear(cache, session, "/api/", 2028, () => active);
  assert.equal(await replay(), "pending");
  active = 2028;
  await replay();
  assert.equal(clears, 0);
  assert.equal(writes, 1);
});
