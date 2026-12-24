import { legacyTopic } from "./local.js";
export function topic(p) {
  if (Number.isInteger(p.category)) return p.category;
  if (p.trip) return 3;
  return legacyTopic(p);
}
export function birthdayLabel(plan, year, lang) {
  const age = plan.birthYear ? year - plan.birthYear : null;
  const en = lang === "en";
  const label = en ? "Birthday" : "День рождения";
  if (age == null || age < 0) return label;
  const unit = en ? (age === 1 ? "year" : "years")
    : ({ one: "год", few: "года" }[new Intl.PluralRules(lang).select(age)] || "лет");
  return label + " · " + age + " " + unit;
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

// SQLite returns event fields in storage order, which can differ from the editor.
export function sameEvent(a, b) {
  if (!a || !b) return a === b;
  const fields = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of fields)
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) return false;
  return true;
}

export function conflictingIds(base, updates, removed, plans) {
  const remoteById = new Map(plans.map((p) => [p.id, p]));
  return [...updates.keys(), ...removed].filter(
    (id) =>
      !sameEvent(base.get(id), remoteById.get(id)) &&
      !sameEvent(updates.get(id), remoteById.get(id)),
  );
}
