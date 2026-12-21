// Civil dates are offsets from January 1. UTC arithmetic avoids DST gaps.
export const iso = (year, d) =>
  new Date(Date.UTC(year, 0, 1 + d)).toISOString().slice(0, 10);
export const day = (year, s) =>
  (Date.parse(s) - Date.UTC(year, 0, 1)) / 86400000;
export const yearLength = (y) => day(y, y + 1 + "-01-01");
export function weekDay(year, d) {
  return new Date(Date.UTC(year, 0, d + 1)).getUTCDay() || 7;
}
export function datesFor(year) {
  const D = (m, d = 1) =>
    (Date.UTC(year, m, d) - Date.UTC(year, 0, 1)) / 86400000;
  const jan1 = weekDay(year, 0);
  const stamps = Array.from({ length: D(12) }, (_, d) => iso(year, d));
  return {
    D,
    weekday: (d) => ((jan1 + (d % 7) + 6) % 7) + 1,
    iso: (d) => stamps[d] ?? iso(year, d),
    indexOfDate: (s) => day(year, s),
  };
}
export function annualFor(year, p) {
  const md =
    p.anniversary === "02-29" && yearLength(year) === 365
      ? "02-28"
      : p.anniversary;
  const d = day(year, year + "-" + md);
  return { ...p, a: d, b: d };
}

// A non-recurring range can straddle New Year and keeps both original endpoints.
export function validRange(p, y) {
  const { a, b } = p;
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    a > b ||
    b < 0 ||
    a >= yearLength(y)
  )
    return false;
  if (a >= 0 && b < yearLength(y)) return true;
  if (p.annual || p.weekdays?.length || p.flexMonth) return false;
  return a < 0
    ? y > 2000 && a >= -yearLength(y - 1) && b < yearLength(y)
    : y < 2099 && b < yearLength(y) + yearLength(y + 1);
}
export function flexBounds(y, month) {
  return [
    day(y, month + "-01"),
    day(y, month + "-01") +
      new Date(Date.UTC(y, Number(month.slice(5)), 0)).getUTCDate() -
      1,
  ];
}
export function validFlex(p, y) {
  if (!p.flexMonth) return true;
  if (
    typeof p.flexMonth !== "string" ||
    !/^20\d\d-(0[1-9]|1[0-2])$/.test(p.flexMonth) ||
    !p.flexMonth.startsWith(y + "-") ||
    p.weekdays?.length ||
    p.annual ||
    p.kind % 2 !== 1
  )
    return false;
  const [a, b] = flexBounds(y, p.flexMonth);
  return p.a >= a && p.b <= b;
}
