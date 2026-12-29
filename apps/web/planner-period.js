import {occurrence} from "./routines.js";
import { day, iso, weekDay } from "../../shared/dates.js";

export const shiftDate = (date, n) => iso(2000, day(2000, date) + n);
export const monday = date => shiftDate(date, 1 - weekDay(2000, day(2000, date)));
export const monthKey = date => "m" + date.slice(0, 7);
export const weekKey = date => "w" + monday(date);

// Dates here are civil dates. A six-month review ends with the selected month.
export function monthAt(date, delta = 0) {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 10);
}
export function period(date, count) {
  const start =
    count === 12 ? date.slice(0, 4) + "-01-01" : monthAt(date, 1 - count);
  return { start, until: monthAt(start, count) };
}

// Monetary values use integer hundredths, never a floating point running sum.
export function amount(raw) {
  const value = raw.trim();
  if (
    /\s/.test(value) &&
    !/^\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?$/.test(value)
  )
    return null;
  const m = value.replace(/\s/g, "").match(/^(\d{1,12})(?:[.,](\d{1,2}))?$/);
  return m ? Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0")) : null;
}
export function balances(entries) {
  const totals = new Map();
  for (const entry of entries) {
    const key = entry.currency;
    if (!totals.has(key))
      totals.set(key, {
        currency: key,
        income: 0,
        expense: 0,
        expected: 0,
        planned: 0,
      });
    const field =
      entry.cents > 0
        ? entry.planned
          ? "expected"
          : "income"
        : entry.planned
          ? "planned"
          : "expense";
    totals.get(key)[field] += Math.abs(entry.cents);
  }
  return [...totals.values()];
}

// Aggregate values at read time so moving or renaming a task cannot leave a stale copy.
export function moneyEntries(model, projectFor) {
  const entries = [];
  for (const item of model.items) {
    if (item.type === "task" && item.money) {
      const project = projectFor(item);
      const slot = item.slot || "";
      const plannedDate = slot.startsWith("w")
        ? slot.slice(1)
        : slot.startsWith("m")
          ? slot.slice(1) + "-01"
          : slot;
      entries.push({
        ...item.money,
        item,
        project,
        title: item.title,
        people: item.people?.length ? item.people : project?.people,
        date:
          item.money.planned && /^\d{4}-/.test(plannedDate)
            ? plannedDate
            : item.money.date,
      });
    }
    if (item.type === "project")
      for (const value of item.payments || [])
        entries.push({
          ...value,
          project: item,
          title: value.title || item.title,
          people: value.people?.length ? value.people : item.people,
        });
  }
  // Legacy standalone records remain accessible until assigned to a project.
  for (const value of model.operations || [])
    entries.push({ ...value, legacy: value });
  return entries;
}

export function attachProjectPayments(model) {
  if (!model.operations?.length) return;
  const projects = new Map(
    model.items.filter((i) => i.type === "project").map((i) => [i.id, i]),
  );
  model.operations = model.operations.filter((value) => {
    const p = projects.get(value.projectId);
    if (!p) return true;
    (p.payments ??= []).push(value);
    return false;
  });
  if (!model.operations.length) delete model.operations;
}

export function collectPeriod({
  model,
  start,
  until,
  events,
  shift,
  projectFor,
  scheduled = false,
}) {
  const rows = [];
  const put = (date, type, title, extra = {}) => {
    if (date >= start && date < until && title?.trim())
      rows.push({ date, type, title, ...extra });
  };
  const journals = new Map();
  for (const item of model.items) {
    if (item.type === "task") {
      // The feed follows the scheduled date. The standalone report tracks completions.
      if (scheduled && !item.done && item.due && item.due !== item.slot)
        put(item.due, "deadline", item.title, {
          item, project: projectFor(item), people: item.people,
        });
      const when = (!scheduled && item.done && item.completed) || item.slot;
      if (!when) continue;
      const date = when.startsWith("m")
        ? when.slice(1) + "-01"
        : when.startsWith("w")
          ? when.slice(1)
          : when;
      put(date, item.done ? "done" : "task", item.title, {
        item,
        project: projectFor(item),
        people: item.people,
        period: when !== date,
      });
    }
    if (item.type === "project") {
      for (const entry of item.entries || [])
        put(entry.date, "note", entry.text, {
          project: item,
          people: item.people,
        });
      if (item.deadline)
        put(item.deadline, "deadline", item.title, {
          project: item,
          people: item.people,
        });
    }
    if (item.type === "journal") journals.set(item.date, item);
  }
  for (const [d, text] of Object.entries(model.notes || {})) {
    const journal = journals.get(d);
    const ids = journal
      ? model.links.filter((l) => l.source === journal.id).map((l) => l.target)
      : [];
    put(d, "journal", text, { projects: ids, people: journal?.people });
  }
  for (const [d, text] of Object.entries(model.reflections || {}))
    put(d, "reflection", text);
  for (const op of moneyEntries(model, projectFor))
    put(op.date, "money", op.title, {
      operation: op,
      item: op.item,
      project: op.project,
      people: op.people,
    });
  const previous = new Map();
  for (let d = start; d < until; d = shift(d, 1)) {
    for (const { p, tentative } of events(d)) {
      const last = previous.get(p.id);
      if (!p.weekdays?.length && last && shift(last.end, 1) === d) {
        last.end = d;
        continue;
      }
      const row = {
        date: d,
        end: d,
        type: "event",
        title: p.name,
        people: p.people,
        time: p.time,
        tentative,
      };
      previous.set(p.id, row);
      rows.push(row);
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

// Repeat from completion, so missed days never create a backlog.
export function nextTask(task, id, shift) {
  const { cadence, completed } = task;
  if (!completed || !["daily", "weekly", "monthly","schedule"].includes(cadence)) return;
  let slot;
  if (cadence==="schedule") {
    slot=occurrence(task.routine,shift(task.slot>completed?task.slot:completed,1));
    if(!slot)return;
  } else if (cadence === "monthly") {
    const last = shift(monthAt(completed, 2), -1);
    slot =
      monthAt(completed, 1).slice(0, 8) +
      [last.slice(-2), completed.slice(-2)].sort()[0];
  } else slot = shift(completed, cadence === "daily" ? 1 : 7);
  const next = { id, type: "task", slot, done: false };
  for (const key of [
    "title",
    "time",
    "endTime",
    "part",
    "approx",
    "minutes",
    "people",
    "autoPeople",
    "cadence","routine","alertTimes","description",
  ])
    if (task[key] !== undefined) next[key] = structuredClone(task[key]);
  if (task.checklist) next.checklist = task.checklist.map(({ title }) => ({title, done:false}));
  return next;
}


// Times of day are ordering hints only. Keep the original words on screen.
export function taskOrderTime(task) {
  return task.time ||
    { morning: "08:00", afternoon: "13:00", evening: "18:00" }[task.part] ||
    "24:00";
}

// A flexible task remains on time through the last day of its slot.
// Keep references to the originals so review actions use the normal undo path.
export function pendingForDay(items, today, shift) {
  const pending = [];
  for (const item of items) {
    if (item.type !== "task" || item.done || item.slot === today) continue;
    let date = item.due && item.due <= today ? item.due : "";
    if (!date) {
      const slot = item.slot || "";
      if (/^w\d{4}-\d{2}-\d{2}$/.test(slot)) date = shift(slot.slice(1), 6);
      else if (/^m\d{4}-\d{2}$/.test(slot))
        date = shift(monthAt(slot.slice(1), 1), -1);
      else if (/^\d{4}-\d{2}-\d{2}$/.test(slot)) date = slot;
      if (!date || date >= today) continue;
    }
    pending.push({ item, date });
  }
  return pending
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ item }) => item);
}
