import { calendarFor } from "./recurrence.js";
import { topic, forPeople, inVariant, schoolPeriod } from "./events.js";

export function schedule(
  year,
  plans,
  { people = [], variant = "", skipRoutine = false, exclude } = {},
) {
  const { segments, D } = calendarFor(year);
  const days = new Map();
  for (const p of plans) {
    if (
      (exclude && p.id === exclude) ||
      !inVariant(p, variant) ||
      !forPeople(p, people)
    )
      continue;
    if (skipRoutine && p.weekdays?.length && !p.important) continue;
    for (const [a, b, tentative] of segments(
      p,
      Math.max(p.a, 0),
      Math.min(D(12) - 1, p.b),
      plans,
    )) {
      for (let d = a; d <= b; d++) {
        if (!days.has(d)) days.set(d, []);
        days.get(d).push({ p, tentative });
      }
    }
  }
  return days;
}
export const blocks = (p) => p.important || topic(p) !== 0;
export function freeWindows(days, start, end, min) {
  const result = [];
  let a = start;
  for (let d = start; d <= end + 1; d++) {
    if (d <= end && !days.get(d)?.some(({ p }) => blocks(p))) continue;
    if (d - a >= min) result.push({ a, b: d - 1, days: d - a });
    a = d + 1;
  }
  return result;
}
export function conflicts(days, a, b) {
  const hits = new Set(),
    holidays = new Set();
  for (let d = a; d <= b; d++) {
    for (const { p } of days.get(d) || []) (blocks(p) ? hits : holidays).add(p);
  }
  let school = null;
  for (const [d, items] of days) {
    if (
      d > b &&
      (school === null || d < school) &&
      items.some(({ p }) => schoolPeriod(p))
    )
      school = d;
  }
  return { hits: [...hits], holidays: [...holidays], school };
}
