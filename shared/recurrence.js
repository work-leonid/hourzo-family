import { datesFor, yearLength } from "./dates.js";
import { schoolPeriod, topic } from "./events.js";

// Each immutable event list gets one holiday index, shared by all views.
export function calendarFor(year) {
  const dates = datesFor(year),
    { weekday, iso } = dates;
  const indexes = new WeakMap();
  function matches(p, d) {
    return p.weekdays.includes(weekday(d)) && !p.skip?.includes(iso(d));
  }
  function holidays(list) {
    if (indexes.has(list)) return indexes.get(list);
    const off = new Uint8Array(yearLength(year));
    for (const p of list) {
      if (topic(p) !== 0) continue;
      for (let d = Math.max(0, p.a); d <= Math.min(off.length - 1, p.b); d++) {
        if (p.weekdays?.length && !matches(p, d)) continue;
        off[d] = Math.max(off[d], p.kind % 2 ? 1 : 2);
      }
    }
    indexes.set(list, off);
    return off;
  }
  function segments(p, start, end, list) {
    const weekly = !!p.weekdays?.length,
      school = schoolPeriod(p),
      tentative = p.kind % 2 === 1;
    if (!weekly && !school) return [[start, end, tentative]];
    const off = holidays(list),
      result = [];
    for (let d = start; d <= end; d++) {
      if (weekly) {
        if (matches(p, d) && !(p.noHolidays && off[d] === 2))
          result.push([d, d, tentative]);
        continue;
      }
      if (weekday(d) > 5 || off[d] === 2) continue;
      const maybe = tentative || off[d] === 1,
        last = result.at(-1);
      if (last && last[1] === d - 1 && last[2] === maybe) last[1] = d;
      else result.push([d, d, maybe]);
    }
    return result;
  }
  return { ...dates, segments };
}
