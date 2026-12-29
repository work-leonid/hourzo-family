import test from "node:test";
import assert from "node:assert/strict";
import { planningPeriod, weekSpans } from "../apps/web/plan-board.js";

const date = "2027-01-01";
const period = (options) =>
  planningPeriod({
    date,
    today: date,
    events: () => [],
    items: [],
    ...options,
  });
const task = (slot, extra = {}) => ({ type: "task", slot, ...extra });

test("month bars join consecutive dates of one event with the same certainty", () => {
  const event = (id, tentative = false, weekdays = []) => ({
    p: { id, a: 0, b: 30, name: "Каникулы", weekdays },
    tentative,
  });
  const days = [
    [event("a"), event("b")],
    [event("a"), event("c")],
    [event("a", true), event("c")],
    [event("a", true)],
    [],
    [event("a", true), event("b", false, [6, 7])],
    [event("a", true), event("b", false, [6, 7])],
  ].map(plans => ({ plans }));
  const spans = weekSpans(days);
  assert.deepEqual(
    spans.map(s => [s.entries[0].p.id, s.start, s.end, s.tentative]),
    [["a", 0, 1, false], ["c", 1, 2, false], ["a", 2, 3, true], ["a", 5, 6, true]],
  );
  assert.equal(spans[1].entries[1], days[2].plans[1]);
});

test("flexible tasks leave days free and carry over only after their period ends", () => {
  const tickets = task("w2026-12-28");
  const album = task("m2027-01");
  const items = [tickets, album];
  for (const month of [true, false]) {
    const plan = period({ month, items });
    assert(
      plan.days.every(
        (d) => d.load === 0 && !d.tasks.length && !d.deadlines.length,
      ),
    );
  }
  const pending = (today) => period({ date: today, today, items }).pending;
  assert.deepEqual(pending("2027-01-03"), []);
  assert.deepEqual(pending("2027-01-04"), [tickets]);
  assert.deepEqual(pending("2027-01-31"), [tickets]);
  assert.deepEqual(pending("2027-02-01"), [tickets, album]);
});

test("weekly and monthly plans share slots across years and leap days", () => {
  const item = task("w2026-12-28");
  const week = period({ items: [item] });
  assert.deepEqual(week.related, ["m2026-12", "m2027-01"]);
  assert.equal(week.start, "2026-12-28");
  assert.equal(week.days.at(-1).date, "2027-01-03");
  assert.equal(week.group(week.slot)[0], item);
  for (const date of ["2026-12-31", "2027-01-01"]) {
    const plan = period({ date, month: true, items: [item] });
    assert.equal(plan.days.length, 31);
    assert.equal(
      plan.weeks.find((w) => w.slot === week.slot).days.length,
      date === "2026-12-31" ? 4 : 3,
    );
    assert.equal(plan.group(week.slot)[0], item);
    assert.deepEqual(plan.pending, []);
  }
  assert.equal(period({ date: "2028-02-05", month: true }).days.length, 29);
});

test("deadlines are distinct from slots, carry-over excludes tasks already shown", () => {
  const old = task("w2026-12-14", { due: "2027-01-02" });
  const items = [
    old,
    task("2026-12-30"),
    task("inbox", { due: date }),
    task("2026-12-12", { done: true }),
    task(date, { due: date }),
    task("m2026-12"),
    { type: "project", deadline: date },
  ];
  const plan = period({ items });
  assert.deepEqual(plan.pending, [old]);
  assert.deepEqual(plan.days[4].deadlines, [items[2], items[6]]);
  assert.deepEqual(plan.days[5].deadlines, [old]);
  assert.deepEqual(plan.days[4].tasks, [items[4]]);
  assert.equal(plan.days[4].load, 1);
});

test("displayed load includes future routine days and incoming tasks without making copies", () => {
  const routine = task("2026-12-22", {
    routine: { days: [2, 5], start: "2026-12-22" },
    time: "10:00",
    people: ["A"],
  });
  const before = structuredClone(routine);
  const plan = period({
    items: [routine],
    assigned: [{ slot: date, time: "13:00" }],
    events: (d) => [
      { p: { category: 0 } },
      { p: { category: 2, time: "10:00", people: [d === date ? "A" : "B"] } },
      { p: { category: 2, time: "10:00", timeZone: "Asia/Baku" } },
    ],
  });
  assert.deepEqual(plan.days[4].repeats, [routine]);
  assert.equal(plan.days[4].load, 4);
  assert.equal(plan.days[4].clash, true);
  assert.equal(plan.days[1].clash, false);
  assert.deepEqual(routine, before);
});
