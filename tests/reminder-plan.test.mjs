import test from "node:test";
import assert from "node:assert/strict";
import { reminderPlan, reminderText } from "../apps/web/reminder-plan.js";

const event = {
  a: 0,
  b: 0,
  kind: 0,
  category: 4,
  name: "Secret",
  time: "09:00",
};
const task = {
  type: "task",
  slot: "2027-01-01",
  time: "09:00",
  title: "Confidential",
};
const plan = (plans, options = {}) =>
  reminderPlan({
    now: Date.parse("2026-12-31T16:30:00Z"),
    zone: "UTC",
    days: 3,
    doc: { records: plans.map((plan) => ({ year: 2027, plan })) },
    leads: [0],
    ...options,
  });
const dates = (rows) =>
  rows.map((row) => new Date(row.at).toISOString().slice(0, 16));

test("summaries and simultaneous reminders use local counts without private content", () => {
  const rows = plan([event, { ...event, kind: 1 }], {
    items: [task, { ...task, done: true }, { ...task, slot: "2026-12-31" }],
    morning: "09:00",
    evening: "20:00",
    leads: [0, 15, 15],
  });
  assert.doesNotMatch(JSON.stringify(rows), /Secret|Confidential/);
  assert.deepEqual(rows[0].entries, [
    { type: "evening", events: 2, tasks: 1, pending: 1 },
  ]);
  assert.deepEqual(dates(rows).slice(0, 3), [
    "2026-12-31T20:00",
    "2027-01-01T08:45",
    "2027-01-01T09:00",
  ]);
  assert.equal(rows[2].entries.length, 3);
  assert.match(
    reminderText(rows[2].entries, "ru"),
    /Сегодня · задач 1, событий 2 · осталось 1/,
  );
  assert.match(reminderText(rows[1].entries, "en"), /In 15 min · event/);
});

test("city conversion crosses New Year, ranges alert once, tomorrow includes the next day", () => {
  const rows = plan(
    [{ ...event, b: 2, time: "01:00", timeZone: "Asia/Tokyo" }],
    {
      now: Date.parse("2026-12-31T00:00Z"),
      morning: "08:00",
    },
  );
  assert.equal(rows[0].entries[0].events, 1);
  assert.deepEqual(
    dates(rows.filter((row) => row.entries.some((e) => e.type === "event"))),
    ["2026-12-31T16:00"],
  );
});

test("weekly alerts respect skips, holidays, participants and active travel option", () => {
  const weekly = {
    ...event,
    b: 20,
    weekdays: [5],
    noHolidays: true,
    skip: ["2027-01-08"],
  };
  const rows = plan(
    [
      weekly,
      { ...event, category: 0, time: "" },
      { ...event, people: ["Other"] },
      { ...event, category: 3, variant: "Draft" },
    ],
    { days: 20, people: ["Me"] },
  );
  assert.deepEqual(dates(rows), ["2027-01-15T09:00"]);
});

test("DST gaps skip nonexistent times and fall-back alerts fire once", () => {
  const options = { zone: "America/New_York", days: 1 };
  assert.deepEqual(
    plan([], {
      ...options,
      now: Date.parse("2027-03-14T05:00Z"),
      morning: "02:30",
    }),
    [],
  );
  assert.deepEqual(
    dates(
      plan([], {
        ...options,
        now: Date.parse("2027-11-07T04:00Z"),
        morning: "01:30",
      }),
    ),
    ["2027-11-07T05:30"],
  );
});

test("quiet hours use local delivery time, wrap at midnight and include digests", () => {
  const options = {
    zone: "Asia/Dubai",
    quiet: { start: "22:00", end: "08:00" },
    morning: "07:00",
    evening: "22:00",
    leads: [0, 5],
  };
  const rows = plan(
    [
      { ...event, time: "08:00" },
      { ...event, time: "22:00" },
    ],
    options,
  );
  assert.deepEqual(dates(rows), ["2027-01-01T04:00", "2027-01-01T17:55"]);
  assert.deepEqual(
    dates(plan([event], { quiet: { start: "09:00", end: "10:00" } })),
    [],
  );
});

test("per-device overrides isolate tasks from events and respect participant filters", () => {
  const a = { ...event, id: "same", people: ["A"] },
    b = { ...event, id: "b", people: ["B"] };
  const items = [{ ...task, id: "same" }];
  const collected = [];
  const overrides = {
    "task/same": [5, 60],
    "event/same": [],
    "event/b": [30, 15],
  };
  const rows = plan([a, b], {
    items,
    overrides,
    people: ["B"],
    collect: (item) => collected.push(item),
  });
  assert.deepEqual(
    dates(rows).map((d) => d.slice(-5)),
    ["08:00", "08:30", "08:45", "08:55"],
  );
  assert.deepEqual(
    collected.map((x) => x.key),
    ["task/same", "event/b"],
  );
  assert.deepEqual(
    dates(plan([a, b], { items, people: ["A"], overrides })).map((d) =>
      d.slice(-5),
    ),
    ["08:00", "08:55"],
  );
  assert.equal(plan([a, b], { items, people: ["A"] })[0].entries.length, 2);
  assert.doesNotMatch(JSON.stringify(rows), /same|Confidential|Secret/);
});

test("custom task intervals follow a recurring series across completion", () => {
  const items = [
    { ...task, id: "first", done: true, cadence: "daily", nextId: "second" },
    { ...task, id: "second", done: true, cadence: "daily", nextId: "third" },
    { ...task, id: "third", cadence: "daily" },
  ];
  const seen = [];
  const rows = plan([], {
    items,
    overrides: { "task/first": [30, 5] },
    collect: (entry) => seen.push(entry.key),
  });
  assert.deepEqual(seen, ["task/first"]);
  assert.deepEqual(dates(rows), ["2027-01-01T08:30", "2027-01-01T08:55"]);
});
