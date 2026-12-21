import { legacyTopic } from "./local.js";
export function topic(p) {
  if (Number.isInteger(p.category)) return p.category;
  if (p.trip) return 3;
  return legacyTopic(p);
}
export const schoolPeriod = (p) =>
  topic(p) === 1 && !p.weekdays?.length && p.b - p.a + 1 > 21;
export const inVariant = (p, variant) =>
  topic(p) !== 3 || (p.variant || "") === variant;
export const forPeople = (p, who) =>
  !who.length || !p.people?.length || who.some((n) => p.people.includes(n));
export function changes(before, after) {
  const old = new Map(before.map((p) => [p.id, p]));
  const upsert = [];
  for (const p of after) {
    const prev = old.get(p.id);
    old.delete(p.id);
    if (prev !== p && JSON.stringify(prev) !== JSON.stringify(p))
      upsert.push(p);
  }
  return { upsert, remove: [...old.keys()] };
}
