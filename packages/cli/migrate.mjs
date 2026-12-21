import {endpoint} from "./endpoint.mjs";
// The source is always opened read-only. Upload only to an explicitly selected,
// empty family. Never infer ownership from a display name or sign-up order.
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { repository } from "../database/calendar.js";
import { validPatch } from "../../server/validate.mjs";
import { topic } from "../../shared/events.js";
export function snapshot(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("BEGIN");
    const calendar = repository(db);
    const years = db
      .prepare("SELECT DISTINCT year FROM calendars ORDER BY year")
      .all()
      .map((r) => r.year);
    const seen = new Set(),
      batches = [],
      people = new Set();
    for (const year of years) {
      const { plans } = calendar.read(year);
      const upsert = plans.filter((p) => !seen.has(p.id));
      for (const p of upsert) {
        if (p.category == null) p.category = topic(p);
        seen.add(p.id);
        for (const name of p.people || []) people.add(name);
      }
      if (!upsert.length) continue;
      const patch = { format: 3, revision: batches.length, upsert, remove: [] };
      assert.ok(
        validPatch(patch, year, [...people]),
        "Source contains invalid events",
      );
      assert.ok(JSON.stringify(patch).length < 950000, "Batch too large");
      batches.push({ year, patch });
    }
    const total = db
      .prepare(
        "SELECT (SELECT count(*) FROM plans)+(SELECT count(*) FROM annual) AS n",
      )
      .get().n;
    assert.equal(seen.size, total, "Unprojectable source records");
    return {
      revision: calendar.revision.get().revision,
      people: [...people],
      batches,
      total,
    };
  } finally {
    db.close();
  }
}
export async function migrate(source, request) {
  for (const { year } of source.batches) {
    const existing = await request(year);
    assert.equal(existing.revision, 0, "Destination already edited");
    assert.equal(existing.plans.length, 0, "Destination must be empty");
  }
  for (const { year, patch } of source.batches) {
    assert.equal((await request(year, patch)).revision, patch.revision + 1);
  }
  for (const { year, patch } of source.batches) {
    const saved = await request(year);
    const map = new Map(saved.plans.map((p) => [p.id, p]));
    for (const p of patch.upsert)
      assert.deepEqual(
        map.get(p.id),
        p,
        "Event verification failed for " + p.id,
      );
  }
  return source.total;
}
if (import.meta.main) {
  const source = snapshot("data/family.sqlite");
  console.log({
    sourceRevision: source.revision,
    total: source.total,
    years: source.batches.map((b) => b.year),
    people: source.people.length,
  });
  if (process.argv[2] === "--apply") {
    const { PLANIMO_FAMILY: id, PLANIMO_KEY: key } = process.env;
    assert.ok(
      id && /^[a-f0-9-]{36}$/.test(id) && key && process.argv[3] === id,
      "Specify the target family twice",
    );
    const count = await migrate(source, async (year, patch) => {
      const res = await fetch(
        endpoint(id)+year,
        {
          redirect: "error",
          headers: {
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
          },
          method: patch ? "PATCH" : "GET",
          body: patch && JSON.stringify(patch),
        },
      );
      if (!res.ok)
        throw Error(
          "Migration failed. Check permissions and person names. HTTP " +
            res.status,
        );
      return res.json();
    });
    console.log("Verified events", count);
  }
}
