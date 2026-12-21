import { iso, day, annualFor, yearLength } from "./dates.js";

// Store changes in their editing year. Project them into the year being viewed.
export function project(event, source, year) {
  if (!event) return null;
  if (event.annual)
    return event.birthYear > year ? null : annualFor(year, event);
  const a = day(year, iso(source, event.a)),
    b = day(year, iso(source, event.b));
  if (a >= yearLength(year) || b < 0) return null;
  return { ...event, a, b };
}
export function historyEntry(row, year) {
  const items = JSON.parse(row.items)
    .map((item) => {
      const before = project(item.before, row.year, year),
        after = project(item.after, row.year, year);
      // A move out of this year must be reversed in its original view.
      const originOnly = !!((item.before && !before) || (item.after && !after));
      return { before, after, originOnly };
    })
    .filter((x) => x.before || x.after);
  return { ...row, items };
}
export function inverse(plans, items) {
  const result = new Map(plans.map((p) => [p.id, p]));
  for (const { before, after, originOnly } of items) {
    if (originOnly) throw Error("Восстанови изменение в исходном году");
    if (before) result.set(before.id, before);
    else result.delete(after.id);
  }
  return [...result.values()];
}
