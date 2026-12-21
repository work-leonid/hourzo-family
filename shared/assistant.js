import { datesFor, day, iso } from "./dates.js";
import { blocks, schedule } from "./planning.js";
import { forPeople, topic, schoolPeriod } from "./events.js";

const weekdays = [
  /понедельник|monday|(?:пн|mon)\.?/iu,
  /вторник|tuesday|(?:вт|tue)\.?/iu,
  /сред[ау]|wednesday|(?:ср|wed)\.?/iu,
  /четверг|thursday|(?:чт|thu)\.?/iu,
  /пятниц[ау]|friday|(?:пт|fri)\.?/iu,
  /суббот[ау]|saturday|(?:сб|sat)\.?/iu,
  /воскресенье|sunday|(?:вс|sun)\.?/iu,
];
const months =
  "январ феврал март апрел ма[йяе] июн июл август сентябр октябр ноябр декабр".split(
    " ",
  );
const english =
  "january february march april may june july august september october november december".split(
    " ",
  );
// Normalize explicit periods before looking for a standalone month or duration.
const monthPattern = months.map((m, i) => m + "[а-я]*|" + english[i]).join("|");
const rangeSeparator = String.raw`(?:\s*(?:–|—|-)\s*|\s+(?:по|to|through)\s+)`;
const dayFirst = new RegExp(
  String.raw`(?:^|[\s,])(?:(?:с|from) )?(\d{1,2})(?: (${monthPattern}))?${rangeSeparator}(\d{1,2}) (${monthPattern})(?=$|[\s,])`,
  "iu",
);
const monthFirst = new RegExp(
  String.raw`(?:^|[\s,])(?:(?:on|from) )?(${english.join("|")}) (\d{1,2})(?:${rangeSeparator}(?:(${english.join("|")}) )?(\d{1,2}))?(?=$|[\s,])`,
  "iu",
);
const monthIndex = (name) =>
  months.findIndex((m, i) =>
    new RegExp("^(" + m + "|" + english[i] + ")", "iu").test(name),
  );

export function parsePlan(raw, year, base, people = [], info = {}) {
  const { D, weekday } = datesFor(year);
  let a = base,
    days = 1,
    time = "",
    loose = false,
    flexMonth,
    category = 4;
  let text = raw.trim().replace(/\s+/g, " ");
  info.dated = false;
  // Expand compact tokens only at word boundaries.
  text = text.replace(
    /(^|[\s,])(\d{1,2})\s*(нед|дн|д|wks?|w|d)\.?(?=$|[\s,])/giu,
    (_, prefix, n, u) =>
      prefix + n + " " + (/нед|w/iu.test(u) ? "weeks" : "days"),
  );
  text = text.replace(
    /(^|[\s,])(янв|фев|мар|апр|июн|июл|авг|сен|сент|окт|ноя|дек|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?(?=$|[\s,])/giu,
    (_, prefix, token) => {
      const key = token.toLowerCase().slice(0, 3);
      const index = "янв фев мар апр май июн июл авг сен окт ноя дек"
        .split(" ")
        .indexOf(key);
      return (
        prefix +
        (index >= 0 ? months[index] : english.find((m) => m.startsWith(key)))
      );
    },
  );
  text = text.replace(
    /(^|[\s,])(?:в )?(\d{1,2})(:\d\d)? (утра|вечера)(?=$|[\s,])/giu,
    (_, prefix, h, m, part) =>
      prefix + h + (m || "") + (/вечера/iu.test(part) ? "pm" : "am"),
  );
  const take = (re, fn) => {
    text = text.replace(re, (...args) => {
      return fn(...args) === args[0] ? args[0] : " ";
    });
  };
  take(
    /(?:^|[\s,])(?:at )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=$|[\s,])/iu,
    (_, h, m, meridiem) =>
      (time =
        +h < 1 || +h > 12
          ? "invalid"
          : String((+h % 12) + (/pm/iu.test(meridiem) ? 12 : 0)).padStart(
              2,
              "0",
            ) +
            ":" +
            (m || "00")),
  );
  if (!time)
    take(
      /(?:^|[\s,])(?:в |at )?(\d{1,2})(?::(\d{2}))(?=\s|$|,)/iu,
      (_, h, m) => (time = h.padStart(2, "0") + ":" + m),
    );
  if (!time)
    take(
      /(?:^|[\s,])(?:в |at )(\d{1,2})(?=$|,|\s+(?:сегодня|завтра|today|tomorrow|on|в)\s*)/iu,
      (_, h) => (time = h.padStart(2, "0") + ":00"),
    );
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  let explicit = false;
  function interval(first, firstName, last, lastName) {
    const start = monthIndex(firstName),
      end = monthIndex(lastName);
    a = D(start, +first);
    const b = D(end, +last);
    if (a < D(start) || a >= D(start + 1) || b < D(end) || b >= D(end + 1))
      a = NaN;
    days = b - a + 1;
    explicit = info.dated = true;
  }
  take(dayFirst, (_, d1, m1, d2, m2) => interval(d1, m1 || m2, d2, m2));
  // “In a week” sets the start. “For a week” sets the duration.
  if (!explicit)
    take(
      /(?:^|[\s,])(?:через|in)\s+(?:(\d+|одну|один|one|a)\s+)?(недел[яюиь]|день|дня|дней|weeks?|days?)(?=$|[\s,])/iu,
      (_, n, u) => {
        info.dated = true;
        a = base + (Number(n) || 1) * (/^(нед|week)/iu.test(u) ? 7 : 1);
      },
    );
  if (!explicit)
    take(
      /(?:^|[\s,])(?:на |for )?(\d+|одн[уа]|one|a)?\s*(недел[яюиь]|день|дня|дней|месяц|weeks?|days?|month)(?=$|[\s,])/iu,
      (match, n, u) => {
        if (!n && /день|day$/iu.test(u) && !/на |for /iu.test(match)) {
          return match;
        }
        days =
          (n && /^\d+$/.test(n) ? Number(n) : 1) *
          (/^(нед|week)/iu.test(u) ? 7 : /месяц|month/iu.test(u) ? 30 : 1);
      },
    );
  if (!explicit)
    take(monthFirst, (_, m1, d1, m2, d2) => {
      const duration = days;
      interval(d1, m1, d2 || d1, m2 || m1);
      if (!d2) days = duration;
    });
  take(
    /(?:^|[\s,])(?:примерно|около|tentative|around)(?=$|[\s,])/iu,
    () => (loose = true),
  );
  const dateRE = new RegExp(
    "(?:^|[\\s,])(?:(?:в|in|on) )?(?:(\\d{1,2}) )?(" +
      monthPattern +
      ")(?=$|[\\s,])",
    "iu",
  );
  const season =
    /(?:^|[\s,])(?:где-то |in (?:the )?|this )?(летом|лето|осенью|осень|весной|весна|зимой|зима|summer|autumn|fall|spring|winter)(?=$|[\s,])/iu;
  if (!explicit) {
    if (season.test(text) && !dateRE.test(text)) {
      take(season, (_, v) => {
        const m = /летом|лето|summer/iu.test(v)
          ? 6
          : /весной|весна|spring/iu.test(v)
            ? 3
            : /осенью|осень|autumn|fall/iu.test(v)
              ? 9
              : 0;
        info.dated = true;
        a = D(m);
        loose = true;
        if (days === 30 && /месяц|month/iu.test(raw)) days = D(m + 1) - a;
        if (days <= D(m + 1) - a) flexMonth = iso(year, a).slice(0, 7);
      });
    } else if (dateRE.test(text)) {
      take(dateRE, (_, n, m) => {
        info.dated = true;
        const index = monthIndex(m);
        a = D(index, Number(n || 1));
        if (a < D(index) || a >= D(index + 1)) a = NaN;
        if (!n && Number.isFinite(a)) {
          loose = true;
          flexMonth = iso(year, a).slice(0, 7);
          if (days === 30 && /месяц|month/iu.test(raw)) days = D(index + 1) - a;
          if (days > D(index + 1) - a) a = NaN;
        }
      });
    } else {
      take(/(?:^|[\s,])(\d{1,2})\.(\d{1,2})(?=$|[\s,])/u, (_, d, m) => {
        info.dated = true;
        a = day(
          year,
          year + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0"),
        );
        if (!Number.isInteger(a) || a >= D(+m)) a = NaN;
      });
      take(
        /(?:^|[\s,])(сегодня|завтра|послезавтра|сег|зав|today|tomorrow|tmrw|tmr|tonight)(?=$|[\s,])/iu,
        (_, v) => {
          info.dated = true;
          a =
            base +
            (/после/iu.test(v) ? 2 : /зав|tomorrow|tmr/iu.test(v) ? 1 : 0);
        },
      );
      take(
        /(?:^|[\s,])(?:на |в )?(?:(next|следующие|this|эти) )?(выходные|weekend)(?=$|[\s,])/iu,
        (_, modifier) => {
          info.dated = true;
          a =
            base +
            (/next|следующие/iu.test(modifier)
              ? 13 - weekday(base)
              : (6 - weekday(base) + 7) % 7);
          if (days === 1) days = 2;
        },
      );
      weekdays.forEach((re, i) =>
        take(
          new RegExp(
            "(?:^|[\\s,])(?:(?:в|on) )?(?:(next|следующую|следующий|следующее|след\\.?) )?(?:" +
              re.source +
              ")(?=$|[\\s,])",
            "iu",
          ),
          (_, next) => {
            info.dated = true;
            const delta = i + 8 - weekday(base);
            a = base + (next ? delta : delta % 7);
          },
        ),
      );
    }
  }
  // Keep numbers in names like “Formula 1” when the day comes last.
  if (
    !time &&
    info.dated &&
    !flexMonth &&
    !explicit &&
    /\p{L}\.?\s+\d{1,2}\s*$/u.test(raw)
  ) {
    take(
      /(?:^|\s)([01]?\d|2[0-3])\s*$/u,
      (_, h) => (time = h.padStart(2, "0") + ":00"),
    );
  }
  const titleWithPeople = text;
  const who = people.filter((name) =>
    text.split(/[\s,]+/).some((w) => w.toLowerCase() === name.toLowerCase()),
  );
  for (const person of who)
    text = text
      .split(/[\s,]+/)
      .filter((w) => w.toLowerCase() !== person.toLowerCase())
      .join(" ");
  if (!text.replace(/[,\s]/g, "")) text = titleWithPeople;
  if (/стоматолог|врач|клиник|зубн|педиатр|dentist|doctor|checkup/iu.test(text))
    category = 7;
  else if (
    /(?:^|\s)зал(?=$|\s)|трениров|трень|спорт|йога|бассейн|теннис|workout|gym|yoga|tennis/iu.test(
      text,
    )
  )
    category = 5;
  else if (
    /поездк|отпуск|турци|turkey|türkiye|flight|trip|vacation/iu.test(text)
  )
    category = 3;
  else if (/встреч|созвон|meeting|call/iu.test(text)) category = 2;
  else if (/кино|театр|концерт|movie|cinema|concert/iu.test(text))
    category = 10;
  else if (/школ|урок|school|lesson/iu.test(text)) category = 1;
  else if (
    /(?:^|[\s,])(?:др|день рождения|birthday|bday)(?=$|[\s,])/iu.test(text)
  ) {
    category = 6;
    text = titleWithPeople;
  }
  const name = text.replace(/^[,\s]+|[,\s]+$/g, "").replace(/\s+/g, " ");
  if (
    !name ||
    name.length > 60 ||
    !Number.isInteger(a) ||
    a < 0 ||
    a >= D(12) ||
    days < 1 ||
    days > 366
  )
    return null;
  return {
    name,
    a,
    b: a + days - 1,
    category,
    c: 4,
    kind: +loose,
    time,
    people: who,
    ...(flexMonth ? { flexMonth } : {}),
  };
}

// Only refine missing details. No generated titles, calendar writes or changes to explicit dates.
export function refinePlan(plan, info, answer, year, base) {
  const result = { ...plan };
  if (
    plan.category === 4 &&
    Number.isInteger(answer.category) &&
    answer.category >= 0 &&
    answer.category < 13
  )
    result.category = answer.category;
  if (!info.dated && !plan.flexMonth) {
    const { D, weekday } = datesFor(year);
    const saturday = base + ((6 - weekday(base) + 7) % 7);
    const dates = {
      today: base,
      tomorrow: base + 1,
      afterTomorrow: base + 2,
      weekend: saturday,
      followingWeekend: base + 13 - weekday(base),
    };
    const a = dates[answer.when];
    if (Number.isInteger(a) && a >= 0 && a < D(12)) {
      result.a = a;
      result.b =
        a + Math.max(plan.b - plan.a, /weekend/i.test(answer.when) ? 1 : 0);
    }
  }
  if (
    result.a === plan.a &&
    result.b === plan.b &&
    result.category === plan.category
  )
    return null;
  return { ...result, kind: 1 };
}

export function longWeekends(y, plans, people) {
  const { D, weekday } = datesFor(y),
    days = schedule(y, plans, { people }),
    out = [];
  let a = 0;
  for (let d = 0; d <= D(12); d++) {
    if (
      d < D(12) &&
      (weekday(d) > 5 ||
        days.get(d)?.some(({ p, tentative }) => topic(p) === 0 && !tentative))
    )
      continue;
    if (d - a >= 3 && d - a <= 7)
      out.push({
        a,
        b: d - 1,
        busy: Array.from({ length: d - a }, (_, i) => days.get(a + i)).some(
          (items) => items?.some(({ p }) => blocks(p)),
        ),
      });
    a = d + 1;
  }
  return out;
}
export function collisions(y, plans, variant = "", people = []) {
  const days = schedule(y, plans, { variant, people }),
    seen = new Set(),
    out = [];
  for (const [d, items] of [...days].sort(([a], [b]) => a - b)) {
    const busy = items.map((x) => x.p).filter(blocks);
    for (let i = 0; i < busy.length; i++)
      for (let j = i + 1; j < busy.length; j++) {
        const p = busy[i],
          q = busy[j];
        if (
          !forPeople(p, q.people || []) ||
          (![p, q].some((x) => topic(x) === 3) &&
            !(
              p.time &&
              p.time === q.time &&
              (p.timeZone || "") === (q.timeZone || "")
            ))
        )
          continue;
        const key = [p.id, q.id].sort().join("/");
        if (!seen.has(key)) {
          out.push({ p, q, d });
          seen.add(key);
        }
        if (out.length === 100) return out;
      }
  }
  return out;
}

// Compare priorities in order. Low-priority events never outweigh a star.
function priority(p, tentative) {
  if (p.important) return 0;
  if (tentative) return topic(p) === 5 || p.weekdays?.length ? 6 : 4;
  if ([3, 6, 7, 12].includes(topic(p))) return 1;
  if (topic(p) === 1) return 2;
  if (topic(p) === 5 || p.weekdays?.length) return 5;
  return 3;
}

function compareWindows(a, b) {
  for (let i = 0; i < a.score.length; i++) {
    const difference = a.score[i] - b.score[i];
    if (difference) return difference;
  }
  return a.plan.a - b.plan.a;
}

// An event spanning a week is one commitment. Repeating classes are separate
// occurrences. Two children at school on the same day miss one calendar day.
function impact(plan, days, unknownSchool, rules = {}) {
  const score = [0, 0, 0, 0, 0, 0, 0, 0];
  let unknownDays = 0;
  const events = new Map();
  let school = 0,
    possibleSchool = 0,
    classes = 0,
    holidays = 0;
  for (let d = plan.a; d <= plan.b; d++) {
    let schoolLevel = Infinity,
      off = false;
    if (unknownSchool?.has(d)) {
      unknownDays++;
      // Treat a weekday without a published term as a potential school day
      // for ranking only. Never report it as a confirmed absence.
      score[2]++;
    }
    for (const { p, tentative = p.kind % 2 === 1 } of days.get(d) || []) {
      if (!blocks(p)) {
        if (!tentative) off = true;
        continue;
      }
      if (
        plan.category !== 3 &&
        topic(p) !== 3 &&
        plan.time &&
        p.time &&
        plan.timeZone === p.timeZone &&
        plan.time !== p.time
      )
        continue;
      const level = priority(p, tentative);
      if (schoolPeriod(p)) {
        schoolLevel = Math.min(schoolLevel, tentative ? 4 : 2);
        if (!p.important) continue;
      }
      const ignored = rules.ignoreTraining && topic(p) === 5 && !p.important;
      if (!ignored) score[7]++;
      const previous = events.get(p);
      if (!ignored && (!previous || p.weekdays?.length)) score[level]++;
      if (topic(p) === 5 && !p.important && !tentative) {
        if (!previous || p.weekdays?.length) classes++;
      }
      events.set(p, { p, level, tentative, count: (previous?.count || 0) + 1 });
    }
    if (off) holidays++;
    if (schoolLevel !== Infinity) {
      score[schoolLevel]++;
      if (schoolLevel === 4) possibleSchool++;
      else school++;
    }
  }
  const overlaps = [...events.values()]
    .filter(({ p, tentative }) => topic(p) !== 5 || p.important || tentative)
    .sort((a, b) => a.level - b.level);
  return {
    plan,
    score,
    school,
    possibleSchool,
    classes,
    holidays,
    overlaps,
    missingSchool: unknownDays > 0,
    unknownDays,
  };
}

export function needsClarification(plan, info) {
  if (
    !plan ||
    !/\p{L}{3}/u.test(plan.name) ||
    /@|https?:\/\//iu.test(plan.name)
  )
    return false;
  if (plan.people.includes(plan.name)) return false;
  return (
    plan.category === 4 ||
    (!info.dated &&
      /вечер|утро|утром|уикенд|уикэнд|выходн|викенд|tonite|weekend|tmw|morrow|wknd/iu.test(
        plan.name,
      ))
  );
}

// Only present alternatives. The editor remains the point of confirmation.
export function rankedDates(text, year, p, days, earliest = 0, rules = {}) {
  if (!p.flexMonth) return [impact(p, days)];
  const { D, weekday } = datesFor(year);
  // An empty future term is not evidence of a school holiday.
  const unknownSchool = new Set();
  if (
    p.category === 3 &&
    (rules.schoolLimit != null ||
      [...days.values()].some((items) =>
        items.some(({ p }) => schoolPeriod(p)),
      ))
  ) {
    for (let d = 0; d < D(12); d++) {
      if (
        weekday(d) <= 5 &&
        !days
          .get(d)
          ?.some(
            ({ p, tentative = p.kind % 2 === 1 }) =>
              schoolPeriod(p) || (topic(p) === 0 && !tentative),
          )
      )
        unknownSchool.add(d);
    }
  }
  const months = /летом|лето|summer/iu.test(text)
    ? [5, 6, 7]
    : /весной|весна|spring/iu.test(text)
      ? [2, 3, 4]
      : /осенью|осень|autumn|fall/iu.test(text)
        ? [8, 9, 10]
        : /зимой|зима|winter/iu.test(text)
          ? [0, 1, 11]
          : [Number(p.flexMonth.slice(-2)) - 1];
  const options = [];
  for (const m of months) {
    const first = D(m),
      end = D(m + 1);
    const length = /месяц|month/iu.test(text) ? end - first : p.b - p.a + 1;
    if (length > end - first) continue;
    const windows = [];
    for (let a = Math.max(earliest, first); a + length <= end; a++) {
      if (rules.startDay && weekday(a) !== rules.startDay) continue;
      const option = impact(
        {
          ...p,
          a,
          b: a + length - 1,
          flexMonth: iso(year, first).slice(0, 7),
        },
        days,
        unknownSchool,
        rules,
      );
      if (
        rules.schoolLimit != null &&
        option.school + option.possibleSchool + option.unknownDays >
          rules.schoolLimit
      )
        continue;
      if (rules.preferBreak) option.score.splice(2, 0, -option.holidays);
      windows.push(option);
    }
    windows.sort(compareWindows);
    // Show one representative of each season month. For a specified month,
    // prefer distinct alternatives to sliding the same trip by one day.
    for (const window of windows) {
      if (
        options.some(
          (other) =>
            other.plan.b >= window.plan.a && window.plan.b >= other.plan.a,
        )
      )
        continue;
      options.push(window);
      if (months.length > 1 || options.length === 3) break;
    }
  }
  return options.sort(compareWindows);
}

export function proposeDates(text, year, p, days) {
  return rankedDates(text, year, p, days).map((option) => option.plan);
}

// Only the editor's plan is persisted. Preferences belong to this conversation.
const schoolWords = /школ|учеб|урок|school|class(es)?\b/iu;
const trainingWords = /тренир|спорт|workout|training|gym/iu;
const breakWords = /каникул|holiday|school break/iu;
const wishes =
  /желательно|предпоч|пропус|ограничен|неважн|prefer|ideally|skip|miss|avoid|ignore|no more|at most/iu;
const travelWords =
  /турци|turkey|türkiye|путешеств|поездк|отпуск|поехать|слетать|хочу в |trip|vacation|travel|fly to|go to/iu;
export function complexTrip(text) {
  return (
    travelWords.test(text) &&
    (wishes.test(text) ||
      schoolWords.test(text) ||
      trainingWords.test(text) ||
      breakWords.test(text) ||
      /хочу|поехать|слетать|would like|want to/iu.test(text))
  );
}

// Read a departure weekday before the ordinary date parser converts it to
// the next occurrence. A bare weekday is a refinement only inside a trip.
const departure = String.raw`(?:(?:начало|старт|выезд|вылет|отъезд|стартуем|выезжаем|вылетаем|начать)(?: поездк[иу]| путешестви[ея])?|(?:trip )?(?:start(?:s|ing)?|depart(?:s|ing|ure)?|leav(?:e|ing)|fly(?:ing)? out)(?: the trip)?)`;
const startPatterns = weekdays.map(
  (re, i) =>
    new RegExp(
      String.raw`(^|[\s,])(?:(?:и|and)\s+)?(?:(` +
        departure +
        String.raw`)\s*[-—:]?\s*)?(?:(?:на|в|во|с|on|from|a)\s+)?(?:a\s+)?(?:` +
        re.source +
        "|" +
        "понедельника вторника среды четверга пятницы субботы воскресенья".split(
          " ",
        )[i] +
        String.raw`)(?=$|[\s,.!?])`,
      "iu",
    ),
);
const anyStart =
  /любой день|без привязки к дню|any (?:start |departure )?day/iu;
function departureRule(text, previous) {
  if (anyStart.test(text)) return { day: 0, text: text.replace(anyStart, "") };
  for (const [i, re] of startPatterns.entries()) {
    const match = text.match(re);
    if (!match) continue;
    const rest = text.replace(re, " ").trim();
    if (
      !match[2] &&
      (/возврат|вернуться|обратно|return|ending|until/iu.test(text) ||
        (!previous &&
          !new RegExp(
            "зимой|весной|летом|осенью|winter|spring|summer|fall|autumn|" +
              monthPattern,
            "iu",
          ).test(text)))
    )
      continue;
    return { day: i + 1, text: rest };
  }
  return { text };
}

export function tripTurn(text, year, base, people, previous, answer) {
  const input = text.trim().replace(/[.!?]+$/u, "");
  if (!input) return previous;
  const rules = { ...previous?.rules };
  const startRule = departureRule(input, previous);
  if (startRule.day === 0) delete rules.startDay;
  else if (startRule.day) rules.startDay = startRule.day;
  const school = schoolWords.test(input);
  const training = trainingWords.test(input);
  const vacation = breakWords.test(input);
  const reset = /без ограничений|no restrictions|no limits/iu.test(input);
  const cap = input.match(
    /(?:пропусти[тьм]+|пропуск\p{L}*|не более|максимум|до|miss|skip|at most|up to|no more than)\s+(?:(?:до|up to|не более)\s+)?(\d+|пару|два|один|one|two|a couple(?: of)?)(?=\s|$)/iu,
  );
  if (reset || /школ\p{L}* неваж|ignore school/iu.test(input))
    delete rules.schoolLimit;
  else if (
    /без пропуск|не пропуск|не пропуст|no missed|without missing|don't miss|no school days/iu.test(
      input,
    )
  )
    rules.schoolLimit = 0;
  else if (
    cap &&
    (school || previous?.rules.schoolLimit != null) &&
    !trainingWords.test(input.split(cap[0])[1]?.split(/[.,]/)[0] || "")
  )
    rules.schoolLimit = /^\d+$/.test(cap[1])
      ? Number(cap[1])
      : /один|one/iu.test(cap[1])
        ? 1
        : 2;
  else if (school && answer?.schoolLimit >= 0)
    rules.schoolLimit = answer.schoolLimit;
  else if (school && answer?.schoolLimit === -1) delete rules.schoolLimit;
  if (reset) {
    delete rules.ignoreTraining;
    delete rules.preferBreak;
  }
  if (vacation)
    rules.preferBreak =
      !/каникулы неваж|ignore holidays/iu.test(input) &&
      answer?.preferBreak !== "no";
  if (training) {
    const trainingClause =
      input.split(/[.,;]/).find((part) => trainingWords.test(part)) || input;
    if (
      /неваж|не важ|не учитыва|можно пропуст|ignore|don[’']t matter|don[’']t count|skip workout/iu.test(
        trainingClause,
      )
    )
      rules.ignoreTraining = true;
    else if (
      /учитыва|важн|count workout|include training/iu.test(trainingClause)
    )
      rules.ignoreTraining = false;
    else if (
      answer?.ignoreTraining === "yes" ||
      answer?.ignoreTraining === "no"
    )
      rules.ignoreTraining = answer.ignoreTraining === "yes";
  }
  const core = startRule.text
    .split(
      /[,.;]?\s+(?:(?:желательно|можно пропуст|без пропуск|на каникул|трениров|не более|предпоч|ideally|prefer|during (?:the )?school|without missing|ignore|workouts|at most|can miss|but |но ))/iu,
    )[0]
    .replace(
      /^(?:хочу |хотим |i want to |we want to )?(?:поехать |слетать |отправиться |go |fly )?(?:в |to )/iu,
      "",
    )
    .replace(/^турцию(?=\s|,|$)/iu, "Турция")
    .replace(/^(?:а если|what (?:about|if)|how about)\s+/iu, "");
  const info = {};
  const parsed = parsePlan(
    previous ? "Trip " + core : core,
    year,
    base,
    people,
    info,
  );
  if (info.dated && !parsed?.flexMonth) return null;
  if (
    !previous &&
    parsed?.category !== 3 &&
    !complexTrip(input) &&
    !answer?.title
  )
    return null;
  const season = core.match(
    /летом|лето|осенью|осень|весной|весна|зимой|зима|summer|autumn|fall|spring|winter/iu,
  )?.[0];
  const named = core.match(
    new RegExp("(^|[\\s,])(" + monthPattern + ")(?=$|[\\s,])", "iu"),
  )?.[2];
  // A constraint-only reply must not move the trip or change its duration.
  const constraintOnly =
    previous && (school || vacation || training || reset || cap);
  const inferredPeriod = constraintOnly ? "" : answer?.period;
  const period = named
    ? english[monthIndex(named)]
    : season ||
      (Number(inferredPeriod)
        ? english[Number(inferredPeriod) - 1]
        : inferredPeriod) ||
      previous?.period;
  if (!period) return null;
  const duration = core.match(
    /(?:^|\s)(?:(\d+|две|два|two|one|одну|a)\s*)?(недел[яюиь]|weeks?|месяц|month|дня|дней|день|days?)(?=$|[\s,])/iu,
  );
  const unit = duration?.[2] || "";
  const fullMonth = /месяц|month/iu.test(unit);
  const length =
    duration &&
    !schoolWords.test(core) &&
    !wishes.test(core.replace(/^хочу /iu, ""))
      ? fullMonth
        ? "month"
        : (Number(duration[1] ?? 1) ||
            (/две|два|two/iu.test(duration[1]) ? 2 : 1)) *
          (/нед|week/iu.test(unit) ? 7 : 1)
      : (!constraintOnly && answer?.days) ||
        previous?.length ||
        (parsed?.flexMonth ? parsed.b - parsed.a + 1 : 1);
  if (length !== "month" && (length < 1 || length > 31)) return null;
  if (
    previous &&
    startRule.day === undefined &&
    !named &&
    !season &&
    !duration &&
    !reset &&
    !school &&
    !training &&
    !vacation &&
    !cap &&
    !answer?.period &&
    !answer?.days &&
    !/без пропуск/iu.test(input)
  )
    return null;
  const template = previous?.plan || parsed;
  const name =
    previous?.plan.name ||
    (parsed?.category === 3 &&
      parsed.name.length <= 25 &&
      !wishes.test(parsed.name) &&
      parsed.name) ||
    answer?.title?.replace(/^турцию$/iu, "Турция") ||
    parsed?.name;
  if (!name || !template) return null;
  const start = parsePlan("Trip " + period, year, base);
  if (!start?.flexMonth) return null;
  const scope = period + (length === "month" ? " month" : "");
  const plan = {
    ...template,
    name,
    category: 3,
    kind: 1,
    a: start.a,
    b: start.a + (length === "month" ? 1 : length) - 1,
    flexMonth: start.flexMonth,
  };
  return { plan, period, length, scope, rules };
}
