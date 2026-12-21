import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { openCalendar } from "../server/database.mjs";
import { dailyBackup } from "../server/backups.mjs";
import { calendarFor } from "../shared/recurrence.js";
import { changes } from "../shared/events.js";
import { validPatch } from "../server/validate.mjs";

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "family-db-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const event = (name, a, b = a) => ({
  name,
  a,
  b,
  kind: 0,
  c: 1,
  id: randomUUID(),
});
const update = (db, y, upsert, remove = []) =>
  db.patch(y, { revision: db.version(), format: 3, upsert, remove });

test("Миграция без потери данных и повторный запуск с теми же ID", (t) => {
  const dir = temp(t),
    path = join(dir, "family.sqlite");
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE plans(year INTEGER,position INTEGER,title TEXT,start_date TEXT,end_date TEXT,kind INTEGER,color INTEGER,trip INTEGER,linked INTEGER,PRIMARY KEY(year,position));
 CREATE TABLE calendars(year INTEGER PRIMARY KEY,revision INTEGER);
 INSERT INTO calendars VALUES(2027,41);
 INSERT INTO plans VALUES(2027,5,'Поездка','2027-02-01','2027-02-10',1,2,1,1);
 CREATE TABLE annual(position INTEGER PRIMARY KEY,value TEXT NOT NULL);
 INSERT INTO annual(value) VALUES('{"name":"День рождения","annual":true,"kind":0,"c":1,"anniversary":"02-29"}');`);
  old.close();
  let db = openCalendar(dir);
  const original = db.read(2027);
  assert.equal(original.revision, 41);
  const [trip, birthday] = original.plans;
  assert.equal(trip.name, "Поездка");
  assert.equal(trip.a, 31);
  assert.equal(trip.b, 40);
  assert.equal(trip.pair, false);
  assert.ok(birthday.id && trip.id && birthday.id !== trip.id);
  assert.equal(birthday.a, 58);
  assert.equal(db.read(2028).plans[0].a, 59);
  assert.equal(db.read(2028).plans[0].id, birthday.id);
  db.close();
  db = openCalendar(dir);
  assert.deepEqual(db.read(2027), original);
  update(db, 2027, [{ ...birthday, name: "Праздник" }]);
  assert.equal(db.read(2028).plans[0].a, 59);
  assert.equal(db.read(2028).plans[0].name, "Праздник");
  db.close();
});

test("Правка обновляет ровно одну строку, конфликт откатывает транзакцию", (t) => {
  const dir = temp(t),
    db = openCalendar(dir),
    a = event("A", 1),
    b = event("B", 2);
  update(db, 2027, [a, b]);
  const probe = new DatabaseSync(join(dir, "family.sqlite"));
  probe.exec(`CREATE TABLE audit(op TEXT, id TEXT);
 CREATE TRIGGER change AFTER UPDATE ON plans BEGIN INSERT INTO audit VALUES('change',new.id); END;
 CREATE TRIGGER create_event AFTER INSERT ON plans BEGIN INSERT INTO audit VALUES('create',new.id); END;
 CREATE TRIGGER remove_event AFTER DELETE ON plans BEGIN INSERT INTO audit VALUES('delete',old.id); END;`);
  const before = db.read(2027);
  const next = structuredClone(before.plans);
  next[0].name = "A2";
  const patch = changes(before.plans, next);
  assert.deepEqual(patch, { upsert: [next[0]], remove: [] });
  assert.ok(db.patch(2027, { ...before, ...patch }));
  assert.deepEqual(
    probe
      .prepare("SELECT * FROM audit")
      .all()
      .map((r) => [r.op, r.id]),
    [["change", a.id]],
  );
  assert.equal(db.patch(2027, { ...before, ...patch }), null);
  const snapshot = db.read(2027);
  assert.equal(
    update(db, 2027, [{ ...a, name: "Rollback" }], [randomUUID()]),
    null,
  );
  assert.deepEqual(db.read(2027), snapshot);
  assert.equal(update(db, 2028, [event("Rollback", 0), a]), null);
  assert.deepEqual(db.read(2028).plans, []);
  assert.equal(update(db, 2028, [], [b.id]), null);
  assert.equal(db.version(), snapshot.revision);
  update(db, 2027, [], [a.id]);
  assert.equal(db.read(2027).plans[0].id, b.id);
  update(db, 2027, [{ ...b, annual: true }]);
  assert.equal(db.read(2028).plans[0].id, b.id);
  update(db, 2027, [b]);
  assert.equal(db.read(2028).plans.length, 0);
  assert.equal(db.read(2027).plans[0].id, b.id);
  assert.equal(validPatch({ upsert: [a], remove: [a.id] }, 2027), false);
  assert.equal(validPatch({ upsert: [a, a], remove: [] }, 2027), false);
  assert.equal(
    validPatch({ upsert: [{ ...b, skip: ["2027-02-29"] }], remove: [] }, 2027),
    false,
  );
  probe.close();
  db.close();
});

test("Снимки открываются, повтор в тот же день безопасен, хранятся 30 копий", (t) => {
  const dir = temp(t),
    db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE marker(x);INSERT INTO marker VALUES(42)");
  const folder = join(dir, "backups");
  for (let d = 1; d <= 32; d++) {
    const date = new Date(2027, 0, d);
    const file = dailyBackup(db, dir, date);
    if (d === 1) writeFileSync(join(folder, "manual.sqlite"), "preserve");
    assert.equal(dailyBackup(db, dir, date), undefined);
    const copy = new DatabaseSync(file, { readOnly: true });
    assert.equal(copy.prepare("SELECT x FROM marker").get().x, 42);
    copy.close();
  }
  const files = readdirSync(folder);
  assert.equal(files.length, 31);
  assert.ok(files.includes("manual.sqlite"));
  assert.ok(!files.includes("daily-2027-01-02.sqlite"));
  assert.ok(files.includes("daily-2027-01-03.sqlite"));
  db.close();
});

test("Учёба, пропущенные повторения и неопределённые выходные", () => {
  const { segments, D, iso, weekday } = calendarFor(2027);
  const school = { ...event("Учёба", 0, D(5, 18)), category: 1 };
  const holiday = {
    ...event("Выходной", 0, 90),
    category: 0,
    weekdays: [1],
    skip: ["2027-01-11"],
  };
  const training = { ...event("Зал", 0, 18), weekdays: [1], noHolidays: true };
  const maybe = { ...event("Праздник", D(0, 12)), category: 0, kind: 1 };
  const list = [holiday, maybe, training, school];
  assert.equal(weekday(0), 5);
  assert.equal(iso(10), "2027-01-11");
  assert.deepEqual(segments(training, 0, 18, list), [[10, 10, false]]);
  assert.deepEqual(segments(school, 3, 12, list), [
    [4, 7, false],
    [10, 10, false],
    [11, 11, true],
    [12, 12, false],
  ]);
  const trip = event("Поездка", 0, 31);
  assert.deepEqual(segments(trip, 10, 13, list), [[10, 13, false]]);
});

import { schedule, freeWindows, conflicts } from "../shared/planning.js";
import { inverse } from "../shared/history.js";
import { validFlex, validRange } from "../shared/dates.js";

test("Планирование учитывает семью, пропуски, каникулы, школу и вариант поездки", () => {
  const plans = [
    { ...event("Школа", 14, 100), category: 1 },
    { ...event("Каникулы", 0, 16), category: 0 },
    { ...event("Занятие", 0, 30), category: 5, people: ["Иван"], weekdays: [1] },
    { ...event("Резерв", 0, 7), category: 3, variant: "Б" },
    { ...event("Праздник", 8), category: 0, important: true },
  ];
  const days = schedule(2027, plans, { people: ["Анна"] });
  assert.deepEqual(freeWindows(days, 0, 25, 7), [
    { a: 0, b: 7, days: 8 },
    { a: 9, b: 16, days: 8 },
  ]);
  assert.equal(freeWindows(days, 0, 25, 14).length, 0);
  assert.deepEqual(
    freeWindows(
      schedule(2027, plans, { variant: "Б", skipRoutine: true }),
      0,
      25,
      7,
    ),
    [{ a: 9, b: 16, days: 8 }],
  );
  assert.equal(freeWindows(schedule(2027, plans), 0, 25, 7).length, 0);
  const preview = conflicts(days, 4, 13);
  assert.equal(preview.school, 17);
  assert.deepEqual(
    preview.hits.map((p) => p.name),
    ["Праздник"],
  );
  assert.deepEqual(
    preview.holidays.map((p) => p.name),
    ["Каникулы"],
  );
  const flex = { ...event("Лето", 185, 205), kind: 1, flexMonth: "2027-07" };
  assert.equal(validFlex(flex, 2027), true);
  assert.equal(validFlex({ ...flex, b: 212 }, 2027), false);
  assert.equal(validFlex({ ...flex, kind: 0 }, 2027), false);
  assert.equal(validFlex({ ...flex, flexMonth: "2027-08" }, 2027), false);
});
test("Один ID через Новый год, история и восстановление после перезапуска", (t) => {
  const dir = temp(t);
  let db = openCalendar(dir);
  const p = event("Зима", 358, 374),
    q = event("Встреча", 2);
  assert.ok(validRange(p, 2027));
  assert.ok(!validRange({ ...p, annual: true }, 2027));
  update(db, 2027, [p, q]);
  assert.equal(db.read(2028).plans.length, 1);
  const next = db.read(2028).plans[0];
  assert.equal(next.id, p.id);
  assert.equal(next.a, -7);
  assert.equal(next.b, 9);
  update(db, 2028, [{ ...next, b: 12 }]);
  db.close();
  db = openCalendar(dir);
  assert.equal(db.read(2027).plans[0].b, 377);
  const history = db.history(2027);
  assert.equal(history.entries.length, 2);
  assert.equal(history.entries[0].items[0].before.b, 374);
  const current = db.read(2027).plans;
  const patch = changes(current, inverse(current, history.entries[0].items));
  update(db, 2027, patch.upsert, patch.remove);
  assert.equal(db.read(2028).plans[0].b, 9);
  assert.equal(db.history(2028).entries.length, 3);
  const saved = db.read(2027).plans[1];
  assert.equal(saved.name, q.name);
  update(db, 2028, [], [p.id]);
  assert.equal(db.read(2027).plans.length, 1);
  update(db, 2027, [db.history(2027).entries[0].items[0].before]);
  assert.equal(db.read(2028).plans[0].id, p.id);
  assert.equal(db.history(2027, 3).entries.length, 2);
  db.close();
});
