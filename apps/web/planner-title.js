import { currencySymbols } from "../../shared/currencies.js";
import { amount } from "./planner-period.js";
import {
  parseDatePhrase,
  parseTimePhrase,
} from "../../shared/schedule-text.js";

export function taskTitleTime(text) {
  return formatTaskTime(parseTimePhrase(text));
}
function formatTaskTime(match) {
  if (!match || match.part) return match;
  const { title, time, endTime, approx } = match;
  return {
    title,
    time: (approx ? "≈ " : "") + time + (endTime ? "–" + endTime : ""),
  };
}

// Match complete names only. Exact names take precedence over inflections,
// and an ambiguous first name never selects several family members.
const nameKey = (text) =>
  text.toLowerCase().replaceAll("ё", "е").trim().replace(/\s+/g, " ");
function caseForms(name) {
  if (!/^[а-я]{2,}$/.test(name)) return [];
  const stem = name.slice(0, -1);
  if (name.endsWith("а"))
    return [/[гкхжчшщ]$/.test(stem) ? "и" : "ы", "е", "у", "ой", "ою"].map(
      (end) => stem + end,
    );
  if (name.endsWith("я"))
    return ["и", "е", "ю", "ей", "ею"].map((end) => stem + end);
  if (name.endsWith("й")) return ["я", "ю", "ем", "е"].map((end) => stem + end);
  if (/[бвгджзклмнпрстфхцчшщ]$/.test(name))
    return ["а", "у", "ом", "е"].map((end) => name + end);
  return [];
}

export function familyMentions(names) {
  const forms = new Map();
  function register(key, name, priority) {
    if (!key) return;
    const prev = forms.get(key);
    if (!prev || priority > prev.priority) forms.set(key, { name, priority });
    else if (priority === prev.priority && prev.name !== name) prev.name = null;
  }
  for (const name of names) {
    const key = nameKey(name),
      first = key.split(" ")[0];
    register(key, name, 3);
    register(first, name, 2);
    for (const variant of caseForms(first)) register(variant, name, 1);
  }
  const lengths = [
    ...new Set([...forms.keys()].map((key) => key.split(" ").length)),
  ].sort((a, b) => b - a);
  return (text) => {
    const words =
      nameKey(text).match(/[\p{L}\p{N}_]+(?:[-'’][\p{L}\p{N}_]+)*/gu) || [];
    const result = new Set();
    for (let i = 0; i < words.length; i++) {
      for (const size of lengths) {
        if (i + size > words.length) continue;
        const match = forms.get(words.slice(i, i + size).join(" "));
        if (!match) continue;
        if (match.name) result.add(match.name);
        i += size - 1;
        break;
      }
    }
    return result;
  };
}

// Older tasks only stored the combined list. Infer its source once from the old title.
export function taskParticipants(item, mentions, draft = {}) {
  const original = mentions(item.title || "");
  const assigned = new Set(item.people || []);
  const inferred = new Set(item.autoPeople ?? original);
  const manual = (draft.manualPeople ??= new Set(
    [...assigned].filter((name) => !inferred.has(name)),
  ));
  const excluded = (draft.excludedPeople ??= new Set(
    [...original].filter((name) => !assigned.has(name)),
  ));
  function resolve(text) {
    const autoPeople = [...mentions(text)].filter(
      (name) => !manual.has(name) && !excluded.has(name),
    );
    return { people: [...manual, ...autoPeople], autoPeople };
  }
  return { manual, excluded, resolve };
}

// Only a signed number or an explicit currency can be money.
const codes = new Map(
  Object.entries(currencySymbols).flatMap(([code, symbol]) => [
    [code, code],
    [symbol.toUpperCase(), code],
  ]),
);
export function taskTitleAmount(text, defaultCurrency) {
  const match = text
    .trim()
    .match(
      /^([\s\S]*?\S)\s+([+−-]?)([\d]+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d{1,2})?)\s*([^\s\d]*)$/u,
    );
  if (!match) return null;
  const [, title, sign, raw, unit] = match;
  if (!unit && !sign) return null;
  const currency = unit ? codes.get(unit.toUpperCase()) : defaultCurrency;
  const cents = amount(raw);
  if (!currency || !cents) return null;
  return { title, currency, cents: sign === "+" ? cents : -cents };
}

// One interpretation for preview and save. Retain the literal wording
// when a user clears an inferred field in the editor.
export function parseTaskTitle(text, { today, currency }) {
  const raw = text.trim();
  const dated = today && parseDatePhrase(raw, today);
  const title = dated?.title ?? raw;
  // A signed amount after a clock can otherwise look like the end of a range.
  const suffix = taskTitleAmount(title, currency);
  const schedule = parseTimePhrase(suffix?.title ?? title);
  const timing = formatTaskTime(schedule);
  const withoutTime = timing
    ? timing.title + (suffix ? title.slice(suffix.title.length) : "")
    : title;
  const money = taskTitleAmount(withoutTime, currency);
  const clean = money?.title ?? withoutTime;
  return {
    date: dated?.date,
    schedule,
    timing,
    money,
    title: clean,
    resolve(useTime, useMoney) {
      if (useTime) return useMoney ? clean : withoutTime;
      if (!useMoney || !money) return title;
      // The time may follow the amount in the original wording.
      const cost = withoutTime.slice(clean.length).trim();
      const index = title.lastIndexOf(cost);
      if (index < 0) return title;
      return [
        title.slice(0, index).trimEnd(),
        title.slice(index + cost.length).trimStart(),
      ]
        .filter(Boolean)
        .join(" ");
    },
  };
}
