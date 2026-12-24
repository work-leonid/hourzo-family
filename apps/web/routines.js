import { day, iso } from "../../shared/dates.js";

const offset = (slot, n) => iso(2000, day(2000, slot) + n);
const dated = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
export function occurrence(rule, from) {
  if (!rule || !dated(rule.start) || !dated(from)) return;
  const base = [from, rule.start, rule.resume || ""].sort().at(-1);
  if (!dated(base)) return;
  if (rule.days?.length) {
    for (let i = 0; i < 7; i++) {
      const d = offset(base, i);
      if (rule.days.includes(new Date(d + "T12:00:00Z").getUTCDay() || 7))
        return d;
    }
    return;
  }
  const interval = Math.max(1, Math.min(365, Math.trunc(rule.interval) || 1));
  const delta = day(2000, base) - day(2000, rule.start);
  return offset(base, (interval - (delta % interval)) % interval);
}
export function rollRoutines(items, today) {
  let changed = false;
  for (const task of items) {
    if (task.done || !task.routine || task.slot >= today || !dated(task.slot))
      continue;
    const slot = occurrence(task.routine, today);
    if (!slot) continue;
    task.slot = slot;
    for (const step of task.checklist || []) step.done = false;
    changed = true;
  }
  return changed;
}
export function routineDates(item, first, last) {
  if (!item.routine || !dated(item.slot)) return [item.slot];
  const dates = [];
  let slot = item.slot >= first ? item.slot : occurrence(item.routine, first);
  while (slot && slot <= last && dates.length < 64) {
    dates.push(slot);
    slot = occurrence(item.routine, offset(slot, 1));
  }
  return dates;
}
