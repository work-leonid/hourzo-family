import { currencySymbols } from "./currencies.js";
import { day, iso, weekDay } from "./dates.js";

export const weekdays = [
  /понедельник|monday|(?:пн|mon)\.?/iu,
  /вторник|tuesday|(?:вт|tue)\.?/iu,
  /сред[ау]|wednesday|(?:ср|wed)\.?/iu,
  /четверг|thursday|(?:чт|thu)\.?/iu,
  /пятниц[ау]|friday|(?:пт|fri)\.?/iu,
  /суббот[ау]|saturday|(?:сб|sat)\.?/iu,
  /воскресенье|sunday|(?:вс|sun)\.?/iu,
];
export const englishMonths =
  "january february march april may june july august september october november december".split(
    " ",
  );
// Both calendar events and tasks use local wall-clock times.
export function normalizedTime(value) {
  const match = value.match(/^(\d{1,2})(?:[:. ]?(\d{2}))?$/);
  if (!match || +match[1] > 23 || +match[2] > 59) return "";
  return match[1].padStart(2, "0") + ":" + (match[2] || "00");
}

// Monday = 1. An explicit "next" always points into the next calendar week.
export function weekdayOffset(from, to, next) {
  const delta = 7 + to - from;
  return next ? delta : delta % 7;
}

const relative = new Map([
  ["сегодня", 0],
  ["завтра", 1],
  ["послезавтра", 2],
  ["вчера", -1],
  ["today", 0],
  ["tomorrow", 1],
  ["yesterday", -1],
]);
const months =
  "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split(
    " ",
  );
const names = [...months, ...englishMonths].join("|");
const week = weekdays.map((re) => re.source).join("|");
const datePattern = new RegExp(
  [
    "(?:^|[\\s,])(?:(?:в|во|на|on|for)\\s+)?(?:",
    "(?<relative>" + [...relative.keys()].join("|") + ")",
    "|(?:(?<next>следующую|следующий|следующее|след\\.?|next)\\s+)?(?<weekday>" +
      week +
      ")",
    "|(?<day>\\d{1,2})\\s+(?<month>" +
      names +
      ")(?:\\s+(?<year>\\d{4})(?:\\s+г\\.?)?)?",
    "|(?<numeric>\\d{1,2}\\.\\d{1,2}(?:\\.\\d{4})?)",
    ")(?=$|[\\s,])",
  ].join(""),
  "giu",
);

function remove(text, match) {
  const before = text.slice(0, match.index).trimEnd();
  const after = text.slice(match.index + match[0].length).trimStart();
  if (!before) return after.replace(/^,\s*/, "");
  if (!after) return before.replace(/,$/, "");
  return before + (after.startsWith(",") ? "" : " ") + after;
}

function calendarDay(today, year, month, date) {
  if (month < 1 || month > 12 || date < 1 || date > 31) return null;
  const first = year || Number(today.slice(0, 4));
  // Leap days can be eight years apart across a century.
  for (let y = first; y <= first + (year ? 0 : 8); y++) {
    const candidate = [
      y,
      String(month).padStart(2, "0"),
      String(date).padStart(2, "0"),
    ].join("-");
    if ((year || candidate >= today) && iso(y, day(y, candidate)) === candidate)
      return candidate;
  }
  return null;
}

// Decimal amounts such as "12.05 ₾" also look like calendar dates.
const units = new Set(
  Object.entries(currencySymbols)
    .flat()
    .map((unit) => unit.toLowerCase()),
);
function isDecimalAmount(match) {
  if (!match.groups.numeric) return false;
  const unit = match.input
    .slice(match.index + match[0].length)
    .trimStart()
    .split(/\s+/, 1)[0];
  return units.has(unit.toLowerCase());
}

// The caller supplies today's civil date, independent of the selected view.
export function parseDatePhrase(text, today) {
  const matches = [...text.matchAll(datePattern)].filter(
    (match) => !isDecimalAmount(match),
  );
  if (matches.length !== 1) return null;
  const [match] = matches;
  const prefix = text.slice(0, match.index).trimEnd();
  if (
    /(?:^|\s)(?:до|к|не|после|с|по|by|until|not|from|через|каждую|каждый|каждое)$/iu.test(
      prefix,
    )
  )
    return null;
  const title = remove(text, match);
  if (!title) return null;
  const g = match.groups;
  let date;
  if (g.relative || g.weekday) {
    const y = Number(today.slice(0, 4)),
      base = day(y, today);
    const offset = g.relative
      ? relative.get(g.relative.toLowerCase())
      : weekdayOffset(
          weekDay(y, base),
          weekdays.findIndex((re) => re.test(g.weekday)) + 1,
          !!g.next,
        );
    date = iso(y, base + offset);
  } else {
    const [d, m, y] = g.numeric
      ? g.numeric.split(".").map(Number)
      : [
          Number(g.day),
          ([...months, ...englishMonths].indexOf(g.month.toLowerCase()) % 12) +
            1,
          Number(g.year),
        ];
    if ((g.year || g.numeric?.split(".").length === 3) && y < 1000) return null;
    date = calendarDay(today, y, m, d);
  }
  return date ? { title, date } : null;
}

const periods = new Map([
  ["утром", "morning"],
  ["днем", "afternoon"],
  ["вечером", "evening"],
  ["morning", "morning"],
  ["afternoon", "afternoon"],
  ["evening", "evening"],
]);
const clockPattern =
  /(?:^|[\s,])(?:(?<approx>примерно|около|around|≈|~)\s*)?(?:(?<prep>в|с|at|from)\s+)?(?<from>\d{1,2}(?::\d{2})?)(?:\s*(?:[-–—]|\sдо\s|\sto\s)\s*(?<to>\d{1,2}(?::\d{2})?))?(?:\s+(?<period>утра|вечера|am|pm))?(?=$|[\s,])/giu;
const partPattern =
  /(?:^|[\s,])(утром|дн[её]м|вечером|morning|afternoon|evening)(?=$|[\s,])/giu;

export function parseTimePhrase(text) {
  const clocks = [...text.matchAll(clockPattern)].filter(
    ({ groups: g }) => g.prep || g.period || g.from.includes(":"),
  );
  const parts = [...text.matchAll(partPattern)];
  if (clocks.length + parts.length !== 1) return null;
  const match = clocks[0] || parts[0];
  const title = remove(text, match);
  if (
    !title ||
    /(?:^|\s)(?:не|до|к|после|not|by|until)$/iu.test(text.slice(0, match.index))
  )
    return null;
  if (parts.length)
    return {
      title,
      part: periods.get(match[1].toLowerCase().replace("ё", "е")),
    };
  const { approx, prep, from, to, period } = match.groups;
  const tail = text.slice(match.index + match[0].length);
  if (/^(с|from)$/i.test(prep) && !to) return null;
  if (/^\s*(?:[-–—]|(?:до|to)\s)/i.test(tail)) return null;
  if (
    !from.includes(":") &&
    /^\s+(?:минут|час|дн|этап|класс|раз|билет|лет|год)/iu.test(tail)
  )
    return null;
  let time = normalizedTime(from);
  const endTime = to && normalizedTime(to);
  if (!time || (to && (!endTime || endTime <= time))) return null;
  if (period) {
    const h = Number(time.slice(0, 2));
    if (to || h < 1 || h > 12) return null;
    time =
      String((h % 12) + (/вечера|pm/iu.test(period) ? 12 : 0)).padStart(
        2,
        "0",
      ) + time.slice(2);
  }
  return { title, time, endTime, approx: !!approx };
}
