import test from "node:test";
import assert from "node:assert/strict";
import {
  scheduleAlerts,
  lookup,
  actionTarget,
  snooze,
  editReminder,
  dailyBrief,
  moveRemaining,
} from "../apps/web/reminder-actions.js";
import { todayOnDevice } from "../apps/web/completion.js";
const now = new Date(2027, 0, 1, 8, 0);
const at = now.getTime();
const task = {
  id: "a",
  type: "task",
  title: "Return book",
  slot: "2027-01-01",
  time: "08:00",
  due: "2027-01-01",
  cadence: "daily",
};
const state = (items = [task], events = []) => ({
  mine: { planner: { items, version: 1, links: [] } },
  doc: { records: events.map((plan) => ({ plan, year: 2027 })) },
});
const plan = (data, previous, stamp = at - 30000, prefs = { leads: [0] }) =>
  scheduleAlerts("phone", prefs, data, previous, "en", stamp);
test("tokens survive refresh but not a different task at the same time", () => {
  const p = plan(state());
  const key = p.ticks[0].token;
  assert.equal(plan(state(), p).ticks[0].token, key);
  assert.notEqual(plan(state([{ ...task, id: "b" }]), p).ticks[0].token, key);
  const after = plan(state(), p, at + 30000);
  assert.equal(lookup(after, key, at + 61000).targets[0].ref.id, "a");
  for (const patch of [
    { done: true },
    { title: "Changed" },
    { slot: "2027-01-02" },
    { id: "b" },
    { time: "09:00" },
  ])
    assert.throws(
      () =>
        actionTarget(after, key, 0, state([{ ...task, ...patch }]), at + 61000),
      { status: 409 },
    );
  assert.throws(() => lookup(after, key, at + 86400000), { status: 409 });
});
test("10 and 60 minute snoozes persist, cannot replay, and are removed on completion", () => {
  for (const minutes of [10, 60]) {
    const data = state();
    const p = plan(data);
    const key = p.ticks[0].token;
    const target = actionTarget(p, key, 0, data, at);
    assert.equal(snooze(p, target, minutes, at), at + minutes * 60000);
    const after = plan(data, p, at + 5000);
    assert.equal(after.ticks[0].at, at + minutes * 60000);
    assert.throws(() => actionTarget(after, key, 0, data, at + 6000), {
      status: 409,
    });
    assert.equal(
      plan(state([{ ...task, done: true }]), after, at + 10000).ticks.length,
      0,
    );
    assert.equal(
      plan(data, after, at + 10000).ticks[0].token,
      after.ticks[0].token,
    );
  }
  const p = plan(state());
  p.prefs.quiet = { start: "08:10", end: "10:00" };
  assert.throws(() => snooze(p, p.ticks[0].targets[0], 10, at), {
    quiet: true,
  });
});
test("completing the correct recurring task preserves the project and creates one next task", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at });
  const data = state([task, { id: "p", type: "project", title: "Home" }]);
  data.mine.planner.links = [{ source: "a", target: "p", kind: "partOf" }];
  const ref = plan(data).ticks[0].targets[0].ref;
  const next = editReminder(data.mine.planner, ref, "done");
  assert.equal(next.items.length, 3);
  assert.equal(next.items[2].slot, "2027-01-02");
  assert.equal(next.links[1].target, "p");
  assert.throws(() => editReminder(next, ref, "done"), { status: 409 });
  const moved = editReminder(data.mine.planner, ref, "tomorrow");
  assert.equal(moved.items[0].due, "2027-01-01");
  assert.equal(moved.items[0].slot, "2027-01-02");
  assert.throws(() => editReminder(moved, ref, "tomorrow"), { status: 409 });
  assert.equal(task.slot, "2027-01-01");
});
test("daily review separates deadlines from unscheduled work and applies only explicitly selected moves", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at });
  const event = {
    id: "e",
    a: 0,
    b: 0,
    kind: 0,
    category: 2,
    name: "Call",
    time: "09:30",
  };
  const data = state(
    [
      task,
      { ...task, id: "b", slot: "2026-12-31" },
      { ...task, id: "c", done: true, completed: "2027-01-01" },
      { ...task, id: "d", slot: "2027-01-03" },
    ],
    [
      event,
      { ...event, id: "e2", a: 1, b: 1, important: true },
      { ...event, id: "e3", category: 3, a: 3, b: 3 },
    ],
  );
  const brief = dailyBrief(data);
  assert.equal(brief.today, todayOnDevice());
  assert.equal(brief.todayEvents[0].title, "Call");
  assert(brief.tomorrowEvents[0].important);
  assert.equal(brief.prepare.length, 1);
  assert.equal(brief.done, 1);
  assert.equal(brief.due.length, 3);
  assert.deepEqual(
    brief.remaining.map((i) => i.id),
    ["b", "a"],
  );
  const chosen = [brief.remaining[0]];
  const moved = moveRemaining(data, {}, chosen, brief.today);
  assert.equal(moved.items[1].slot, "2027-01-02");
  assert.equal(moved.items[0].slot, brief.today);
  assert.throws(
    () =>
      moveRemaining(
        { ...data, mine: { planner: moved } },
        {},
        chosen,
        brief.today,
      ),
    { status: 409 },
  );
  assert.equal(
    moveRemaining(data, {}, chosen, brief.today, false).items[1].slot,
    brief.today,
  );
});
