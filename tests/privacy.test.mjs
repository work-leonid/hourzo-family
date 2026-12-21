import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { vault, calendarCodec, protectExisting } from "../apps/api/privacy.js";
import { repository } from "../packages/database/calendar.js";

test("Existing cloud rows migrate once, preserve history, and remain isolated between families", () => {
  const db = new DatabaseSync(":memory:");
  const schema = readFileSync("apps/api/calendar.ts", "utf8")
    .split("sql.exec(`")[1]
    .split("`")[0];
  db.exec(schema);
  const sql = {
    exec: (q, ...params) => {
      const rows = db.prepare(q).all(...params);
      return { toArray: () => rows };
    },
  };
  const old = repository(db);
  const p = {
    id: randomUUID(),
    a: 363,
    b: 370,
    name: "Trip 🌳",
    kind: 1,
    c: 0,
    note: "Private note",
    people: ["Private member"],
    time: "10:00",
    timeZone: "Asia/Baku",
  };
  const birthday = {
    id: randomUUID(),
    a: 8,
    b: 8,
    annual: true,
    name: "Private birthday",
    kind: 0,
    c: 1,
  };
  old.write(2027, { upsert: [p, birthday], remove: [] }, "Private author");
  const original = [old.read(2027), old.read(2028), old.history(2027)];
  const key = randomBytes(32).toString("hex");
  const box = vault(key, "calendar/family-1"),
    codec = calendarCodec(box);
  const upgrade = () => {
    db.exec("BEGIN");
    try {
      protectExisting(sql, box, codec);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  const plain = db.prepare("SELECT * FROM plans").get();
  db.exec(
    "CREATE TRIGGER fail BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT,'test'); END",
  );
  assert.throws(upgrade, /test/);
  assert.deepEqual(db.prepare("SELECT * FROM plans").get(), plain);
  db.exec("DROP TRIGGER fail");
  upgrade();
  upgrade();
  const secure = repository(db, codec);
  assert.deepEqual(
    [secure.read(2027), secure.read(2028), secure.history(2027)],
    original,
  );
  assert.equal(
    secure.write(
      2027,
      { upsert: [{ ...p, name: "Private edit" }], remove: [] },
      "Private author",
    ),
    true,
  );
  assert.equal(secure.history(2027).entries[0].items[0].before.name, p.name);
  for (const table of ["plans", "annual", "history"]) {
    const rows = db.prepare("SELECT * FROM " + table).all();
    assert.doesNotMatch(JSON.stringify(rows), /Trip|Private|12-30|Asia\/Baku/);
    assert.throws(() =>
      calendarCodec(vault(key, "calendar/family-2")).decode(table, rows[0]),
    );
  }
  assert.throws(() =>
    protectExisting(
      sql,
      vault(randomBytes(32).toString("hex"), "calendar/family-1"),
      codec,
    ),
  );
  db.close();
});
