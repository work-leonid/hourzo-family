import { validCity } from "../shared/clock.js";
import { household } from "../shared/local.js";
import { day, iso, validRange, validFlex, weekDay } from "../shared/dates.js";
function valid(p, y, people) {
  return (
    p &&
    (p.annual == null || typeof p.annual === "boolean") &&
    typeof p.name === "string" &&
    p.name.trim() &&
    p.name.length <= 60 &&
    validRange(p, y) &&
    validFlex(p, y) &&
    (p.category == null ||
      (Number.isInteger(p.category) && p.category >= 0 && p.category < 13)) &&
    [0, 1, 2, 3].includes(p.kind) &&
    [0, 1, 2, 3, 4].includes(p.c) &&
    (p.note == null || (typeof p.note === "string" && p.note.length <= 3000)) &&
    (!p.url ||
      (typeof p.url === "string" &&
        /^https?:\/\//i.test(p.url) &&
        URL.canParse(p.url))) &&
    (!p.time || /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) &&
    (p.timeZone == null || (!!p.time && validCity(p.timeZone))) &&
    (p.people == null ||
      (Array.isArray(p.people) && p.people.every((n) => people.includes(n)))) &&
    (p.skip == null ||
      (Array.isArray(p.skip) &&
        p.skip.every(
          (n) =>
            typeof n === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(n) &&
            Number.isInteger(day(y, n)) &&
            iso(y, day(y, n)) === n,
        ))) &&
    (!p.variant ||
      (typeof p.variant === "string" &&
        p.variant.length <= 60 &&
        p.category === 3)) &&
    (p.birthYear == null ||
      (Number.isInteger(p.birthYear) &&
        p.birthYear >= 1800 &&
        p.birthYear <= y)) &&
    (!p.annual || (p.a === p.b && !p.weekdays?.length && !p.variant)) &&
    (p.weekdays == null ||
      (Array.isArray(p.weekdays) &&
        p.weekdays.every((n) => Number.isInteger(n) && n >= 1 && n <= 7) &&
        (!p.weekdays.length ||
          p.weekdays.some(
            (n) => p.a + ((n - weekDay(y, p.a) + 7) % 7) <= p.b,
          ))))
  );
}

export function validPatch(data, y, people = household) {
  const { upsert, remove } = data ?? {};
  if (
    !Array.isArray(upsert) ||
    !Array.isArray(remove) ||
    !upsert.every((p) => valid(p, y, people))
  )
    return false;
  const ids = [...remove, ...upsert.map((p) => p.id)];
  return (
    ids.length > 0 &&
    new Set(ids).size === ids.length &&
    ids.every(
      (id) =>
        typeof id === "string" &&
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id),
    )
  );
}
