import { calendarFor } from "../shared/recurrence.js";
import { schoolPeriod, topic } from "../shared/events.js";
const $ = (s) => document.querySelector(s),
  board = $("#board"),
  scope = $("#scope"),
  tip = $("#tip"),
  form = $("form"),
  input = $("form input");

let query = new URLSearchParams(location.search);
import { displayZone, eventClock } from "../shared/clock.js";
let zone = displayZone(globalThis.planimo?.prefs.zone);
export const viewingCity = () => zone;
const now = new Date();
export function refreshClock() {
  const next = displayZone(globalThis.planimo?.prefs.zone);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: next }).format(
    new Date(),
  );
  const time = Date.parse(today + "T12:00:00");
  const changed = zone !== next || now.getTime() !== time;
  zone = next;
  now.setTime(time);
  return changed;
}
refreshClock();
const currentYear = now.getFullYear();
let year = /^20[0-9]{2}$/.test(query.get("year"))
  ? +query.get("year")
  : globalThis.planimo
    ? currentYear
    : Math.max(2027, currentYear);
const mobile = matchMedia("(max-width:700px)");
import { household } from "../shared/local.js";
const family = globalThis.planimo?.people ?? household;
const paths = {
  back: "M20 12H4m7-7-7 7 7 7",
  search: "M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  health: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
  cake: "M3 21h18M4 21v-9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9M4 15q2 3 4 0 2-3 4 0t4 0 4 0M8 10V6m4 4V5m4 5V6M8 3v-.5M12 2v-.5M16 3v-.5",
  video: "M3 6h11v12H3zM14 10l7-4v12l-7-4",
  people:
    "M2 20v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M16 4a3 3 0 0 1 0 6M17 13q5 1 5 7",
  weight: "M3 9v6M6 6v12M9 12h6M18 6v12M21 9v6",
  undo: "M4 10h10a6 6 0 0 1 0 12h-3 M10 4l-6 6 6 6",
  filter: "M3 6h6m4 0h8M3 17h11m4 0h3 M9 3v6M15 14v6",
  exact: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6",
  approx: "M3 10c6-7 12 7 18 0M3 16c6-7 12 7 18 0",
  bg: "M3 18h18M5 14V6h14v8",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7",
  ok: "M4 12l5 5L20 6",
};
function icon(button, key, label) {
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML =
    '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[key] +
    '"/></svg>';
}
const kinds = ["Точно", "Примерно"];
const categories = [
  "Каникулы и выходные",
  "Учёба",
  "Встречи",
  "Поездки",
  "Другие",
  "Спорт и занятия",
  "Дни рождения",
  "Здоровье",
  "Дом и быт",
  "Гости",
  "Досуг",
  "Работа",
  "Документы",
];
// Category IDs are persisted in SQLite. Menu order is independent.
function tones(hue) {
  return [
    [0.927, 0.046, 0.32, 0.053],
    [0.39, 0.084, 0.89, 0.061],
    [0.61, 0.115, 0.73, 0.105],
  ].map(([l, c, d, k]) => {
    const value = (a, b) => "oklch(" + a + " " + b + " " + hue + ")";
    return CSS.supports("color", "light-dark(white, black)")
      ? "light-dark(" + value(l, c) + ", " + value(d, k) + ")"
      : value(l, c);
  });
}
const palette = [
  82, 247, 298, 174, 156, 272, 350, 30, 56, 320, 128, 220, 101,
].map(tones);
const order = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 4];
const months =
  "Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь".split(
    " ",
  );
let D, weekday, iso, indexOfDate, segments, dates;
export function setYear(next, params) {
  year = next;
  query = params;
  ({ D, weekday, iso, indexOfDate, segments } = calendarFor(year));
  dates = Array.from({ length: D(12) }, (_, d) => new Date(year, 0, d + 1));
}
setYear(year, query);
const date = (d) => dates[d] ?? new Date(year, 0, d + 1),
  month = (d) => date(d).getMonth();
function formatter(options) {
  const format = new Intl.DateTimeFormat("ru", options);
  const cache = new Map();
  let cachedYear = year;
  return (d) => {
    if (cachedYear !== year) {
      cache.clear();
      cachedYear = year;
    }
    if (!cache.has(d)) cache.set(d, format.format(date(d)));
    return cache.get(d);
  };
}
const shortDate = formatter({ day: "numeric", month: "short" });
const fmt = (d) =>
  shortDate(d) +
  (date(d).getFullYear() === year ? "" : " " + date(d).getFullYear());
const dayCount = new Intl.NumberFormat("ru", {
  style: "unit",
  unit: "day",
  unitDisplay: "long",
});
// Count the full inclusive event, even when the grid splits it across rows.
export function durationLabel(p, minimum = 5) {
  const days = p.b - p.a + 1;
  if (days < minimum || p.weekdays?.length || schoolPeriod(p)) return "";
  return " · " + dayCount.format(days);
}
const period = (p) =>
  fmt(p.a) + (p.a === p.b ? "" : " — " + fmt(p.b) + durationLabel(p, 2));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function el(parent, cls, txt = "", tag = "div") {
  const x = document.createElement(tag);
  x.className = cls;
  x.textContent = txt;
  parent.append(x);
  return x;
}
function place(x, i, n, w = 1) {
  x.style.left = (i / n) * 100 + "%";
  x.style.width = (w / n) * 100 + "%";
  return x;
}
function action(root, name, fn) {
  let x = el(root, "", name, "button");
  x.onclick = fn;
  return x;
}
function float(x, e) {
  x.hidden = false;
  x.style.left =
    clamp(e.clientX + 10, 5, innerWidth - x.offsetWidth - 8) + "px";
  x.style.top =
    clamp(e.clientY + 18, 5, innerHeight - x.offsetHeight - 8) + "px";
}
const plural = new Intl.PluralRules("ru");
function countText(n) {
  return (
    n +
    " " +
    ({ one: "событие", few: "события", many: "событий" }[plural.select(n)] ||
      "событий")
  );
}
const dayLabel = formatter({ weekday: "short", day: "numeric", month: "long" });
function displayName(p) {
  if (topic(p) !== 6 || !p.birthYear)
    return (p.proposedBy ? "? " : "") + p.name;
  const age = year - p.birthYear;
  return (
    p.name +
    " · " +
    age +
    " " +
    ({ one: "год", few: "года", many: "лет" }[plural.select(age)] || "лет")
  );
}
export function clockLabel(p, d = p.a) {
  return eventClock(
    iso(p.weekdays?.length ? d : p.a),
    p.time,
    p.timeZone,
    viewingCity(),
    "ru",
  );
}
function describe(p, tentative, d = p.a) {
  const title =
    /^\d+\?$/.test(p.name) && p.note?.includes("Рамазан-байрам")
      ? "Рамазан-байрам"
      : p.name === "15:00" && topic(p) === 1
        ? "Занятия до 15:00"
        : displayName(p);
  const detail = [];
  if (p.timeZone && p.time && title.includes(p.time))
    detail.push(clockLabel(p, d));
  if (tentative) detail.push("Под вопросом");
  if (p.weekdays?.length) detail.push("Каждую неделю");
  else if (p.a !== p.b && !schoolPeriod(p))
    detail.push(fmt(p.a) + " — " + fmt(p.b) + durationLabel(p));
  else if (topic(p) === 6) detail.push("День рождения");
  if (p.people?.length) detail.push(p.people.join(", "));
  return [
    (p.important ? "★ " : "") +
      (p.time && p.name !== p.time && !title.includes(p.time)
        ? clockLabel(p, d) + " · "
        : "") +
      title,
    detail.join(" · "),
  ];
}

export {
  $,
  icon,
  order,
  categories,
  action,
  el,
  kinds,
  palette,
  family,
  clamp,
  form,
  tip,
  board,
  scope,
  months,
  D,
  date,
  place,
  year,
  now,
  segments,
  fmt,
  period,
  displayName,
  countText,
  mobile,
  dayLabel,
  weekday,
  describe,
  float,
  indexOfDate,
  month,
  iso,
  input,
  query,
  currentYear,
};

const tripColors = [palette[3], tones(247), tones(38), tones(128), tones(300)];
const assigned = new WeakMap();
export function assignTones(plans) {
  const until = new Map();
  let changed = false;
  for (const p of [...plans].sort((a, b) => a.a - b.a || a.b - b.b)) {
    const id = topic(p);
    const hash = Array.from(p.name).reduce(
      (n, c) => (n * 31 + c.codePointAt(0)) >>> 0,
      0,
    );
    const choices =
      id === 3
        ? tripColors
        : [palette[id], ...tripColors.filter((x) => x !== palette[id])];
    let best,
      score = Infinity;
    for (let i = 0; i < choices.length; i++) {
      const candidate =
        choices[(i + (id === 3 ? hash % choices.length : 0)) % choices.length];
      const end = until.get(candidate) ?? -Infinity;
      const cost = end < p.a ? 0 : end - p.a + 1;
      if (cost < score) {
        score = cost;
        best = candidate;
      }
      if (!score) break;
    }
    until.set(best, Math.max(p.b, until.get(best) ?? -Infinity));
    if (assigned.has(p) && assigned.get(p) !== best) changed = true;
    assigned.set(p, best);
  }
  return changed;
}
export function eventColors(p) {
  return assigned.get(p) || palette[topic(p)];
}
export function mark(id, dimOthers = true) {
  board.classList.toggle("highlight", dimOthers && id != null);
  board
    .querySelectorAll(".bar")
    .forEach((x) => x.classList.toggle("marked", x.dataset.id === String(id)));
}
