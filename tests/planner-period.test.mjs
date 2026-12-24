import test from "node:test";
import assert from "node:assert/strict";
import { day, iso } from "../shared/dates.js";
import {
  amount,
  balances,
  attachProjectPayments,
  moneyEntries,
  collectPeriod,
  nextTask,
  pendingForDay,
  period,
} from "../apps/web/planner-period.js";

const shift = (d, n) => iso(2027, day(2027, d) + n);

test("civil review boundaries include leap day and cross years", () => {
  assert.deepEqual(period("2028-02-29", 1), {
    start: "2028-02-01",
    until: "2028-03-01",
  });
  assert.deepEqual(period("2027-01-26", 6), {
    start: "2026-08-01",
    until: "2027-02-01",
  });
  assert.deepEqual(period("2027-03-01", 12), {
    start: "2027-01-01",
    until: "2028-01-01",
  });
});

test("planned money and currencies stay separate", () => {
  assert.equal(amount("1 230,5"), 123050);
  assert.equal(amount("0.01"), 1);
  for (const bad of ["1 2", "-10", "0.001", "1e4", ""])
    assert.equal(amount(bad), null);
  assert.deepEqual(
    balances([
      { currency: "EUR", cents: -100 },
      { currency: "EUR", cents: 55, planned: true },
      { currency: "EUR", cents: -75, planned: true },
      { currency: "USD", cents: 25 },
    ]),
    [
      { currency: "EUR", income: 0, expense: 100, expected: 55, planned: 75 },
      { currency: "USD", income: 25, expense: 0, expected: 0, planned: 0 },
    ],
  );
});

test("review uses completion date, retains journal links and groups only continuous events", () => {
  const rows = collectPeriod({
    model: {
      items: [
        {
          type: "task",
          slot: "2026-12-31",
          done: true,
          completed: "2027-01-02",
          title: "Done",
        },
        {
          type: "task",
          slot: "2027-01-01",
          done: true,
          completed: "2027-02-01",
          title: "Outside",
        },
        { type: "journal", date: "2027-01-01", id: "j", people: ["A"] },
      ],
      notes: { "2027-01-01": "Entry" },
      links: [{ source: "j", target: "p" }],
    },
    ...period("2027-01-01", 1),
    shift,
    projectFor: () => undefined,
    events: (d) =>
      d < "2027-01-03"
        ? [
            { p: { id: "1", name: "Trip" } },
            { p: { id: "2", name: "Class", weekdays: [5, 6] } },
          ]
        : [],
  });
  assert.equal(rows.length, 5);
  assert.equal(rows.find((r) => r.type === "done").date, "2027-01-02");
  assert.equal(rows.find((r) => r.title === "Trip").end, "2027-01-02");
  assert.deepEqual(rows.find((r) => r.type === "journal").projects, ["p"]);
  assert.deepEqual(rows.find((r) => r.type === "journal").people, ["A"]);
});

test("repeating tasks start from completion and omit the previous deadline", () => {
  const task = {
    type: "task",
    title: "Learn",
    time: "09:30",
    endTime: "10:00",
    slot: "2027-12-01",
    completed: "2028-01-31",
    due: "2027-12-02",
    done: true,
  };
  assert.equal(nextTask(task, "id", shift), undefined);
  for (const [cadence, slot] of [
    ["daily", "2028-02-01"],
    ["weekly", "2028-02-07"],
    ["monthly", "2028-02-29"],
  ]) {
    assert.deepEqual(nextTask({ ...task, cadence }, "id", shift), {
      type: "task",
      title: "Learn",
      time: "09:30",
      endTime: "10:00",
      id: "id",
      slot,
      cadence,
      done: false,
    });
  }
});

test("project payments migrate once and task amounts follow their owner", () => {
  const project = { type: "project", id: "a" };
  const other = { type: "project", id: "b" };
  const task = {
    type: "task",
    title: "Урок",
    slot: "2027-02-02",
    projectId: "a",
    money: { cents: -2000, planned: true, currency: "EUR", date: "2027-01-31" },
  };
  const model = {
    items: [project, other, task],
    operations: [
      { projectId: "a", currency: "EUR", cents: -500 },
      { currency: "USD", cents: 100 },
    ],
  };
  const entries = () =>
    moneyEntries(model, (item) =>
      model.items.find((p) => p.id === item.projectId),
    );
  attachProjectPayments(model);
  attachProjectPayments(model);
  assert.equal(model.operations.length, 1);
  assert.equal(entries().length, 3);
  const [total] = balances(entries().filter((e) => e.project === project));
  assert.equal(total.expense, 500);
  assert.equal(total.planned, 2000);
  task.projectId = "b";
  task.slot = "w2027-02-08";
  const payment = () => entries().find((e) => e.item === task);
  assert.equal(payment().project, other);
  assert.equal(payment().date, "2027-02-08");
  task.money.planned = false;
  assert.equal(payment().date, "2027-01-31");
});

test("morning review waits for the whole week or month and keeps original slots", () => {
  const tasks = Object.freeze(
    ["w2027-12-27", "m2027-12", "2027-12-31", "m2028-01", "later", ""].map(
      (slot) => Object.freeze({ type: "task", slot }),
    ),
  );
  const slots = (today) =>
    pendingForDay(tasks, today, shift).map((item) => item.slot);
  assert.deepEqual(slots("2027-12-31"), []);
  assert.deepEqual(slots("2028-01-02"), ["m2027-12", "2027-12-31"]);
  assert.deepEqual(slots("2028-01-03"), [
    "m2027-12",
    "2027-12-31",
    "w2027-12-27",
  ]);
});

test("morning review shows due tasks once, omitting completed and today's tasks", () => {
  const today = "2028-02-29";
  const task = { type: "task", slot: "later", due: today };
  const previous = { ...task, slot: "2028-02-28", due: "2028-03-01" };
  const items = [
    task,
    { ...task, slot: today },
    { ...task, done: true },
    { ...task, type: "project" },
    { ...task, due: "2028-03-01" },
    previous,
  ];
  assert.deepEqual(pendingForDay(items, today, shift), [previous, task]);
});
