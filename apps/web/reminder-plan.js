import { routineDates } from "./routines.js";
import { convertTime, deviceCity } from "../../shared/clock.js";
import { day, iso } from "../../shared/dates.js";
import { schoolPeriod } from "../../shared/events.js";
import { schedule } from "../../shared/planning.js";
import { readYear } from "../../packages/private/document.js";
import { pendingForDay } from "./planner-period.js";

const shift = (date, n) => iso(2000, day(2000, date) + n);
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
const minute = 60000;
function instant(date, time, zone) {
  if (!clock.test(time)) return null;
  const utc = convertTime(date, time, zone, "UTC");
  return utc && Date.parse(utc.day + "T" + utc.time + ":00Z");
}

// All projections run on the trusted device. Keep the lock-screen summary
// independent of titles, people, notes, links, and stable record identifiers.
export function reminderPlan({
  doc,
  uid,
  items = [],
  now = Date.now(),
  zone = deviceCity(),
  days = 30,
  morning,
  evening,
  leads = [],
  overrides = {},
  quiet,
  collect,
  collectDay,
  localRefs = false,
  variant = "",
  people = [],
}) {
  const utc = new Date(now).toISOString();
  const first = convertTime(
    utc.slice(0, 10),
    utc.slice(11, 16),
    "UTC",
    zone,
  ).day;
  const end = shift(first, days);
  const offsets = (values) =>
    new Set(values.filter((n) => Number.isInteger(n) && n >= 0 && n <= 1440));
  const defaults = offsets(leads);
  const quietClock =
    quiet && clock.test(quiet.start) && clock.test(quiet.end)
      ? new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          hourCycle: "h23",
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;
  const buckets = new Map();
  const summaries = new Map();
  function summary(date) {
    if (!summaries.has(date)) summaries.set(date, { tasks: 0, events: 0 });
    return summaries.get(date);
  }
  function add(at, entry) {
    if (at == null || at <= now) return;
    if (!buckets.has(at)) {
      if (quietClock) {
        const time = quietClock.format(at);
        const { start, end } = quiet;
        if (
          start < end
            ? time >= start && time < end
            : start > end && (time >= start || time < end)
        )
          return;
      }
      buckets.set(at, []);
    }
    buckets.get(at).push(entry);
  }
  // Recurring tasks get a new id when completed. Keep a single local rule
  // for the series without adding private preferences to the shared document.
  const priorTask = new Map(
    items
      .filter((item) => item.type === "task" && item.nextId && item.cadence)
      .map((item) => [item.nextId, item.id]),
  );
  function series(id) {
    const seen = new Set();
    while (priorTask.has(id) && !seen.has(id)) {
      seen.add(id);
      id = priorTask.get(id);
    }
    return id;
  }
  function remind(at, type, item) {
    if (at == null || at <= now) return;
    const key = type + "/" + (type === "task" ? series(item.id) : item.id);
    if (collect && item.id && at < until)
      collect({
        key,
        at,
        type,
        title: type === "task" ? item.title : item.name,
      });
    const values = overrides[key];
    for (const lead of Array.isArray(values) ? offsets(values) : defaults) {
      const due = at - lead * minute;
      if (due <= now || due >= until) continue;
      const entry = { type, lead };
      if (localRefs && item.id)
        entry.ref = {
          id: item.id,
          at,
          type,
          title: type === "task" ? item.title : item.name,
          ...(type === "task" ? { slot: item.slot, time: item.time } : {}),
        };
      add(due, entry);
    }
  }
  const until = instant(end, "00:00", zone) ?? instant(end, "01:00", zone);
  const tasks = items.filter((item) => item.type === "task" && !item.done);
  for (const source of tasks)
    for (const slot of routineDates(source, first, shift(end, 1))) {
      const task = slot === source.slot ? source : { ...source, slot };
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(task.slot) ||
        task.slot < first ||
        task.slot > shift(end, 1)
      )
        continue;
      summary(task.slot).tasks++;
      for (const time of new Set(
        [task.time, ...(task.alertTimes || [])].filter(Boolean),
      ))
        remind(instant(task.slot, time, zone), "task", task);
    }
  // A shared reminder is projected only on its recipient's device. Respect
  // the same quiet hours and delivery rules as other timed items.
  if (uid)
    for (const item of doc.assignments || []) {
      if (item.to !== uid || item.done || item.slot < first || item.slot > end)
        continue;
      summary(item.slot).tasks++;
      if (item.time)
        remind(instant(item.slot, item.time, zone), "assignment", {
          id: item.id,
          name: item.title,
        });
    }
  // A timed event in another city can fall on a different local day or year.
  let year, events;
  for (
    let date = shift(first, -2);
    date <= shift(end, 3);
    date = shift(date, 1)
  ) {
    const y = Number(date.slice(0, 4));
    if (y !== year) {
      year = y;
      events = schedule(y, readYear(doc, y).plans, { variant, people });
    }
    const d = day(y, date);
    for (const { p, tentative } of events.get(d) || []) {
      const starts = p.a === d || p.weekdays?.length || schoolPeriod(p);
      const source = p.timeZone || zone;
      const local =
        starts && p.time && source !== zone
          ? convertTime(date, p.time, source, zone)
          : null;
      summary(local?.day || date).events++;
      collectDay?.({
        date: local?.day || date,
        time: starts ? local?.time || p.time || "" : "",
        title: p.name,
        tentative,
        important: !!p.important,
        category: p.category,
        starts,
        people: p.people || [],
      });
      if (!tentative && starts && p.time)
        remind(instant(date, p.time, source), "event", p);
    }
  }
  for (let date = first; date < end; date = shift(date, 1)) {
    if (morning)
      add(instant(date, morning, zone), {
        type: "morning",
        ...summary(date),
        pending: pendingForDay(tasks, date, shift).length,
      });
    if (evening)
      add(instant(date, evening, zone), {
        type: "evening",
        ...summary(shift(date, 1)),
        pending: pendingForDay(tasks, date, shift).length + summary(date).tasks,
      });
  }
  return [...buckets]
    .sort(([a], [b]) => a - b)
    .slice(0, 1024)
    .map(([at, entries]) => ({ at, entries }));
}

export function reminderText(entries, lang) {
  const t = (ru, en) => (lang === "ru" ? ru : en);
  const lines = [];
  const groups = new Map();
  for (const item of entries) {
    if (item.type === "snooze") {
      lines.push(t("Повторное напоминание", "Snoozed reminder"));
      continue;
    }
    if (item.type === "morning" || item.type === "evening") {
      const when =
        item.type === "morning"
          ? t("Сегодня", "Today")
          : t("Завтра", "Tomorrow");
      lines.push(
        when +
          " · " +
          t("задач", "tasks") +
          " " +
          item.tasks +
          ", " +
          t("событий", "events") +
          " " +
          item.events +
          (item.pending
            ? " · " + t("осталось", "unfinished") + " " + item.pending
            : ""),
      );
    } else {
      const key = item.type + "/" + item.lead;
      if (!groups.has(key)) groups.set(key, { ...item, count: 0 });
      groups.get(key).count++;
    }
  }
  for (const { type, lead, count } of groups.values()) {
    const when = lead
      ? t("Через ", "In ") + lead + t(" мин", " min")
      : t("Сейчас", "Now");
    const name =
      type === "assignment"
        ? t("поручение", "assignment")
        : type === "task"
          ? t("задача", "task")
          : t("событие", "event");
    const plural =
      type === "assignment"
        ? t("поручений", "assignments")
        : type === "task"
          ? t("задач", "tasks")
          : t("событий", "events");
    lines.push(when + " · " + (count === 1 ? name : plural + " " + count));
  }
  return lines.join("\n");
}
