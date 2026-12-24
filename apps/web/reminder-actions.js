import { rollRoutines } from "./routines.js";
import { pendingForDay } from "./planner-period.js";
import { day, iso } from "../../shared/dates.js";
import { reminderPlan, reminderText } from "./reminder-plan.js";
import { setTaskDone, todayOnDevice, waitingFor } from "./completion.js";

const minute = 60000;
const ttl = 24 * 60 * minute;
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const token = () => crypto.randomUUID().replaceAll("-", "");
export const stale = () =>
  Object.assign(Error("Reminder changed"), { status: 409 });

function project(state, prefs, now, days = 30) {
  return reminderPlan({
    ...prefs,
    now,
    days,
    localRefs: true,
    doc: state.doc,
    uid: state.uid,
    items: state.mine.planner?.items,
  });
}

// Re-project from the original delivery minute. A moved, removed, renamed,
// completed or excluded occurrence must never inherit an old action.
export function currentRef(state, prefs, target) {
  if (!target || state.locked) return false;
  const { origin, ref } = target;
  return project(state, prefs, origin - 1, 2).some(
    (row) =>
      row.at === origin && row.entries.some((entry) => equal(entry.ref, ref)),
  );
}
export function lookup(plan, key, now = Date.now()) {
  const tick = [...(plan?.ticks || []), ...(plan?.recent || [])].find(
    (t) => t.token === key,
  );
  if (!tick || tick.at > now + minute || tick.at + ttl <= now) throw stale();
  return tick;
}
export function actionTarget(plan, key, index, state, now = Date.now()) {
  const tick = lookup(plan, key, now);
  const target = tick.targets?.[index];
  if (!target || target.used || !currentRef(state, plan.prefs, target))
    throw stale();
  return target;
}

export function editReminder(planner, ref, action) {
  const next = structuredClone(planner);
  if (next) rollRoutines(next.items, todayOnDevice());
  const item = next?.items.find((i) => i.id === ref.id && i.type === "task");
  if (
    ref.type !== "task" ||
    !item ||
    item.done ||
    item.title !== ref.title ||
    item.slot !== ref.slot ||
    item.time !== ref.time
  )
    throw stale();
  if (action === "done") {
    if (waitingFor(next, item)) throw stale();
    return setTaskDone(next, item, true);
  }
  if (action !== "tomorrow") throw stale();
  const tomorrow = iso(2000, day(2000, todayOnDevice()) + 1);
  if (item.slot === tomorrow) throw stale();
  item.slot = tomorrow;
  return next;
}

export function scheduleAlerts(
  device,
  prefs,
  state,
  previous,
  lang,
  now = Date.now(),
) {
  const rows = project(state, prefs, now);
  const old = new Map(previous?.ticks.map((t) => [t.at, t]));
  const ticks = rows.map(({ at, entries }) => ({
    at,
    body: reminderText(entries, lang),
    targets: entries
      .filter((e) => e.ref)
      .map(({ ref }) => ({ ref, origin: at })),
    digest: entries.find((e) => ["morning", "evening"].includes(e.type))?.type,
  }));
  const snoozes = (previous?.snoozes || []).filter(
    (s) => s.at > now && !quietAt(prefs, s.at) && currentRef(state, prefs, s),
  );
  for (const { at, ref, origin } of snoozes) {
    let tick = ticks.find((t) => t.at === at);
    if (!tick) {
      tick = { at, body: "", targets: [] };
      ticks.push(tick);
    }
    if (tick.targets.some((t) => equal(t.ref, ref))) continue;
    tick.targets.push({ ref, origin });
    tick.body = [tick.body, reminderText([{ type: "snooze" }], lang)]
      .filter(Boolean)
      .join("\n");
  }
  for (const tick of ticks) {
    const prior = old.get(tick.at);
    tick.token =
      prior &&
      equal(prior.targets, tick.targets) &&
      prior.digest === tick.digest
        ? prior.token
        : token();
  }
  const recent = [
    ...(previous?.recent || []),
    ...(previous?.ticks || []),
  ].filter((t) => t.at <= now && t.at + ttl > now);
  return {
    device,
    prefs,
    lang,
    snoozes,
    recent,
    ticks: ticks.sort((a, b) => a.at - b.at).slice(0, 1024),
  };
}

function quietAt(prefs, at) {
  const { start, end } = prefs.quiet || {};
  const time = new Date(at).toTimeString().slice(0, 5);
  return (
    start &&
    end &&
    start !== end &&
    (start < end ? time >= start && time < end : time >= start || time < end)
  );
}
export function snooze(plan, target, minutes, now = Date.now()) {
  if (![10, 60].includes(minutes)) throw stale();
  const at = Math.ceil(now / minute) * minute + minutes * minute;
  if (quietAt(plan.prefs, at))
    throw Object.assign(Error("Quiet hours"), { quiet: true });
  plan.snoozes = (plan.snoozes || []).filter((s) => !equal(s.ref, target.ref));
  plan.snoozes.push({ at, origin: target.origin, ref: target.ref });
  target.used = true;
  return at;
}

export function dailyBrief(state, prefs = {}, now = new Date()) {
  const today = todayOnDevice(now);
  const shift = (date, n) => iso(2000, day(2000, date) + n);
  const tomorrow = shift(today, 1);
  const planner = state.mine.planner || {};
  const tasks = structuredClone(
    (planner.items || []).filter((i) => i.type === "task"),
  );
  rollRoutines(tasks, today);
  const delegated = new Set(
    (state.doc.assignments || [])
      .filter((a) => a.from === state.uid && !a.done)
      .map((a) => a.id),
  );
  const blocked = tasks.filter(
    (i) => !i.done && (delegated.has(i.id) || waitingFor({ items: tasks }, i)),
  );

  const events = [];
  reminderPlan({
    doc: state.doc,
    people: prefs.people,
    variant: prefs.variant,
    now: now.getTime(),
    days: 4,
    collectDay: (item) => events.push(item),
  });
  const byTime = (a, b) => (a.time || "24:00").localeCompare(b.time || "24:00");
  const open = tasks.filter((i) => !i.done && !blocked.includes(i));
  const todayTasks = open.filter((i) => i.slot === today).sort(byTime);
  const upcoming = [
    ...events.filter((e) => e.date === today && !e.tentative),
    ...todayTasks,
  ]
    .filter((i) => i.time && new Date(today + "T" + i.time) > now)
    .sort(byTime)[0];
  const remaining = [
    ...pendingForDay(open, today, shift),
    ...todayTasks,
  ].filter(
    (task) => !/^\d{4}-\d{2}-\d{2}$/.test(task.slot) || task.slot <= today,
  );
  const done = tasks.filter(
    (i) =>
      i.done && (i.completed === today || (!i.completed && i.slot === today)),
  ).length;
  return {
    today,
    tomorrow,
    blocked,
    nextTime: upcoming?.time,
    gapMinutes: upcoming
      ? Math.floor((new Date(today + "T" + upcoming.time) - now) / 60000)
      : null,
    done,
    remaining: remaining.filter((i) => !i.routine),
    todayTasks,
    tomorrowTasks: open.filter((i) => i.slot === tomorrow).sort(byTime),
    due: open
      .filter((i) => i.due && i.due <= tomorrow)
      .sort((a, b) => a.due.localeCompare(b.due)),
    focus: planner.focus?.[today],
    todayEvents: events.filter((e) => e.date === today).sort(byTime),
    tomorrowEvents: events.filter((e) => e.date === tomorrow).sort(byTime),
    prepare: events.filter(
      (e) =>
        e.starts &&
        e.date > tomorrow &&
        e.date <= shift(today, 3) &&
        (e.important || e.category === 3),
    ),
  };
}

export function moveRemaining(state, prefs, expected, today, evening = true) {
  const current = dailyBrief(state, prefs);
  if (!expected.length || current.today !== today || state.locked)
    throw stale();
  const ids = new Set();
  for (const task of expected) {
    if (
      !task.id ||
      !current.remaining.some((i) => i.id === task.id && equal(i, task))
    )
      throw stale();
    ids.add(task.id);
  }
  const next = structuredClone(state.mine.planner);
  for (const item of next.items)
    if (ids.has(item.id))
      item.slot = evening ? current.tomorrow : current.today;
  return next;
}
