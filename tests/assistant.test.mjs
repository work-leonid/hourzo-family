import assert from "node:assert/strict";
import test from "node:test";
import { parsePlan, longWeekends, collisions } from "../shared/assistant.js";
test("Quick entry and family planning", () => {
  const p = parsePlan("Петя, стоматолог, в пятницу в 16", 2027, 1, ["Петя"]);
  assert.equal(p.a, 7);
  assert.equal(p.time, "16:00");
  assert.deepEqual(p.people, ["Петя"]);
  assert.equal(p.name, "стоматолог");
  assert.equal(parsePlan("Doctor Friday at 29:00", 2027, 0), null);
  assert.equal(parsePlan("Врач 31 февраля", 2027, 1), null);
  const q = parsePlan("Trip in August for a week", 2027, 0);
  assert.equal(q.b - q.a, 6);
  assert.equal(q.flexMonth, "2027-08");
  const plans = [
    { ...q, id: "1" },
    { ...q, id: "2", category: 1, people: ["A"] },
  ];
  assert.equal(collisions(2027, plans).length, 1);
  assert.equal(collisions(2027, plans, "", ["B"]).length, 0);
  assert.equal(
    longWeekends(2027, [{ a: 3, b: 3, kind: 0, category: 0 }], [])[0].a,
    1,
  );
});
import { proposeDates } from "../shared/assistant.js";
test("Seasonal requests show alternatives without creating linked plans", () => {
  const text = "Турция, месяц, где-то летом";
  const p = parsePlan(text, 2027, 0);
  const options = proposeDates(text, 2027, p, new Map());
  assert.deepEqual(
    options.map((p) => p.flexMonth),
    ["2027-06", "2027-07", "2027-08"],
  );
  assert.deepEqual(
    options.map((p) => p.b - p.a + 1),
    [30, 31, 31],
  );
  const week = parsePlan("Trip in August for a week", 2027, 0);
  assert.equal(
    proposeDates(
      "Trip in August for a week",
      2027,
      week,
      new Map([[212, [{ p: { category: 1 } }]]]),
    )[0].a,
    213,
  );
});
test("A week in winter in both languages", () => {
  for (const text of [
    "турция 1 неделя зимой",
    "Турция на одну неделю зимой",
    "Turkey for a week in winter",
    "Turkey one week in the winter",
    "Turkey 1 week this winter",
  ]) {
    const p = parsePlan(text, 2027, 0);
    assert.match(p.name, /^(турция|Turkey)$/iu);
    assert.equal(p.category, 3);
    assert.deepEqual(
      proposeDates(text, 2027, p, new Map()).map((x) => [
        x.flexMonth,
        x.b - x.a + 1,
      ]),
      [
        ["2027-01", 7],
        ["2027-02", 7],
        ["2027-12", 7],
      ],
    );
  }
});
test("Relative starts, durations and explicit inclusive dates stay distinct", () => {
  for (const text of [
    "Турция через неделю на 2 дня",
    "Turkey in one week for 2 days",
  ]) {
    const p = parsePlan(text, 2027, 10);
    assert.deepEqual([p.a, p.b], [17, 18]);
  }
  for (const text of [
    "Турция с 5 по 11 января",
    "Turkey January 5–11",
    "Turkey from January 5 to January 11",
    "Turkey 5–11 January",
  ]) {
    const p = parsePlan(text, 2027, 10);
    assert.deepEqual([p.a, p.b, p.kind], [4, 10, 0]);
    assert.match(p.name, /^(Турция|Turkey)$/u);
  }
  assert.equal(parsePlan("Trip February 30", 2027, 0), null);
  assert.equal(parsePlan("Поездка с 7 по 2 марта", 2027, 0), null);
});

import { refinePlan } from "../shared/assistant.js";
test("Short RU and EN entries retain names and times", () => {
  for (const [text, name, a, b, time, category] of [
    ["кино зав в 8", "кино", 1, 1, "08:00", 10],
    ["зал пт 19", "зал", 0, 0, "19:00", 5],
    ["кино завтра в 7 вечера", "кино", 1, 1, "19:00", 10],
    ["Yoga next fri 7pm", "Yoga", 7, 7, "19:00", 5],
    ["зал пт 19:00", "зал", 0, 0, "19:00", 5],
    ["Петя вт 8:30", "Петя", 4, 4, "08:30", 4],
    ["Yoga Fri 7pm", "Yoga", 0, 0, "19:00", 5],
    ["call tmr 12am", "call", 1, 1, "00:00", 2],
    ["Trip 1w Aug", "Trip", 212, 218, "", 3],
    ["турция авг 1 нед", "турция", 212, 218, "", 3],
    ["Trip Jan 5–11", "Trip", 4, 10, "", 3],
    ["Trip next weekend", "Trip", 8, 9, "", 3],
    ["Дача на выходные", "Дача", 1, 2, "", 4],
    ["врач 5 янв", "врач", 4, 4, "", 7],
  ]) {
    const p = parsePlan(text, 2027, 0, ["Петя"]);
    assert.deepEqual(
      [p.name, p.a, p.b, p.time, p.category],
      [name, a, b, time, category],
      text,
    );
  }
  for (const text of ["Trip 0d", "Doc 13pm", "Yoga 25:70", "Call 31.02"])
    assert.equal(parsePlan(text, 2027, 0), null);
});
test("Optional suggestions respect explicit details", () => {
  const info = {};
  const p = parsePlan("Кино пт 18:00", 2027, 0, [], info);
  assert.equal(
    refinePlan(p, info, { category: 7, when: "tomorrow" }, 2027, 0),
    null,
  );
  const q = parsePlan("Check-up", 2027, 0, [], info);
  const r = refinePlan(q, info, { category: 7, when: "tomorrow" }, 2027, 0);
  assert.deepEqual([r.category, r.a, r.b, r.kind], [7, 1, 1, 1]);
  assert.equal(q.category, 4);
});

import { needsClarification } from "../shared/assistant.js";
test("Only unclear entries need assistance", () => {
  for (const [text, expected] of [
    ["турция 3 дня зимой", false],
    ["Yoga Fri 7pm", false],
    ["кофе с подругами", true],
    ["Passport renewal Fri", true],
    ["Петя вт", false],
    ["https://example.org", false],
    ["", false],
  ]) {
    const info = {};
    assert.equal(
      needsClarification(parsePlan(text, 2027, 0, ["Петя"], info), info),
      expected,
      text,
    );
  }
});
test("A busy month favors a weekend over school even with a recurring class", () => {
  const text = "турция 3 дня зимой";
  const p = parsePlan(text, 2027, 0);
  const days = new Map();
  for (let i = 0; i < 28; i++) {
    const items = [];
    if (i % 7 < 5) items.push({ p: { category: 1 } });
    if ([1, 3, 5].includes(i % 7))
      items.push({ p: { category: 5, weekdays: [2, 4, 6] } });
    days.set(i + 31, items);
  }
  const feb = proposeDates(text, 2027, p, days).find(
    (x) => x.flexMonth === "2027-02",
  );
  assert.deepEqual([feb.a, feb.b], [35, 37]);
});

import { rankedDates } from "../shared/assistant.js";
import { schedule } from "../shared/planning.js";
test("Stars, appointments, school, meetings and routines rank independently", () => {
  const text = "Trip in January";
  const trip = parsePlan(text, 2027, 0);
  const choose = (left, right) => {
    const days = new Map([
      [29, [{ p: left }]],
      [30, [{ p: right }]],
    ]);
    return rankedDates(text, 2027, trip, days, 29)[0].plan.a;
  };
  assert.equal(choose({ important: true, category: 0 }, { category: 7 }), 30);
  assert.equal(choose({ category: 7, weekdays: [3] }, { category: 1 }), 30);
  assert.equal(choose({ category: 1 }, { category: 2 }), 30);
  assert.equal(choose({ category: 2 }, { category: 5 }), 30);
  assert.equal(choose({ category: 5 }, { category: 5, kind: 1 }), 30);
  assert.equal(choose({ category: 3 }, { category: 3, kind: 1 }), 30);
  assert.equal(choose({ category: 0 }, { category: 5 }), 29);
});
test("School days count once per date, training counts per occurrence and travel per plan", () => {
  const text = "Trip January 4–10";
  const trip = parsePlan(text, 2027, 0);
  const term = { a: 0, b: 120, category: 1, kind: 0 };
  const days = schedule(2027, [
    term,
    { ...term },
    { a: 4, b: 4, category: 0, kind: 0 },
    { a: 0, b: 30, category: 5, weekdays: [2, 4, 6], skip: ["2027-01-07"] },
    { a: 3, b: 7, name: "Train", category: 3, kind: 0 },
  ]);
  const [result] = rankedDates(text, 2027, trip, days, 20);
  assert.deepEqual(
    [
      result.plan.a,
      result.plan.b,
      result.school,
      result.classes,
      result.holidays,
      result.overlaps.length,
    ],
    [3, 9, 4, 2, 1, 1],
  );
  assert.equal(result.score[1], 1);
  assert.equal(result.plan, trip);
});
test("Suggest distinct future weeks and flag missing school data", () => {
  const text = "Trip in August for a week";
  const trip = parsePlan(text, 2027, 0);
  const days = schedule(2027, [{ a: 0, b: 130, category: 1, kind: 0 }]);
  const windows = rankedDates(text, 2027, trip, days, 215);
  assert.equal(windows.length, 3);
  for (const [i, w] of windows.entries()) {
    assert.ok(w.plan.a >= 215);
    assert.equal(w.plan.b - w.plan.a, 6);
    assert.ok(w.missingSchool);
    if (i)
      assert.ok(
        windows
          .slice(0, i)
          .every((other) => other.plan.b < w.plan.a || other.plan.a > w.plan.b),
      );
  }
  assert.equal(rankedDates(text, 2027, trip, days, 240).length, 0);
});
test("Prefer known winter break to missing term dates and respect participant filters", () => {
  const text = "Турция 3 дня зимой";
  const p = parsePlan(text, 2027, 0);
  const days = schedule(
    2027,
    [
      { a: 3, b: 120, category: 1, kind: 0 },
      { a: 0, b: 2, category: 0, kind: 0 },
      { a: 0, b: 2, category: 7, important: true, people: ["A"] },
      { a: 1, b: 1, category: 5, kind: 0 },
    ],
    { people: ["B"] },
  );
  const choices = rankedDates(text, 2027, p, days);
  assert.equal(choices[0].plan.a, 0);
  assert.equal(choices[0].classes, 1);
  assert.equal(
    choices.find((w) => w.plan.flexMonth === "2027-12").missingSchool,
    true,
  );
});

import { tripTurn } from "../shared/assistant.js";
test("Trip refinements retain local preferences without changing the original", () => {
  const initial = tripTurn(
    "Хочу в Турцию на неделю зимой, желательно на каникулах, но можно пропустить пару дней школы. Тренировки неважны.",
    2027,
    0,
    [],
  );
  assert.deepEqual(initial.rules, {
    preferBreak: true,
    schoolLimit: 2,
    ignoreTraining: true,
  });
  assert.equal(initial.plan.name, "Турция");
  assert.equal(initial.length, 7);
  const longer = tripTurn("А если на 10 дней?", 2027, 0, [], initial);
  const feb = tripTurn("в феврале", 2027, 0, [], longer);
  assert.equal(feb.length, 10);
  assert.equal(feb.plan.flexMonth, "2027-02");
  assert.deepEqual(feb.rules, initial.rules);
  assert.equal(initial.length, 7);
  assert.equal(
    tripTurn("без пропусков школы", 2027, 0, [], feb).rules.schoolLimit,
    0,
  );
  assert.equal(
    tripTurn("Turkey on January 7", 2027, 0, [], null, { period: "winter" }),
    null,
  );
  assert.equal(
    tripTurn("What about a fortnight?", 2027, 0, [], initial, {
      days: 14,
      schoolLimit: 0,
    }).length,
    14,
  );
});
test("Reject excessive school absences and preserve stars when ignoring workouts", () => {
  const p = parsePlan("Trip in January for a week", 2027, 0);
  const school = { a: 0, b: 56, category: 1, kind: 0 };
  const days = schedule(2027, [school, { a: 0, b: 5, kind: 0, category: 0 }]);
  const windows = rankedDates("", 2027, p, days, 0, {
    schoolLimit: 2,
    preferBreak: true,
  });
  assert.equal(windows.length, 1);
  assert.equal(windows[0].holidays, 6);
  assert.equal(
    rankedDates("", 2027, p, new Map(), 0, { schoolLimit: 2 }).length,
    0,
  );
  const workout = { category: 5, a: 0, b: 0, kind: 0 };
  const best = (important) =>
    rankedDates("", 2027, p, schedule(2027, [{ ...workout, important }]), 0, {
      ignoreTraining: true,
    })[0].plan.a;
  assert.equal(best(false), 0);
  assert.equal(best(true), 1);
});
test("School constraints survive unrelated model guesses and tentative holidays", () => {
  const initial = tripTurn(
    "Turkey for a week in winter, preferably during school holidays, can miss two school days. Workouts don’t matter.",
    2027,
    0,
    [],
  );
  assert.deepEqual(initial.rules, {
    schoolLimit: 2,
    preferBreak: true,
    ignoreTraining: true,
  });
  const changed = tripTurn("No missed school", 2027, 0, [], initial, {
    days: 1,
    period: "05",
    schoolLimit: 0,
  });
  assert.equal(changed.period, "winter");
  assert.equal(changed.length, 7);
  const days = schedule(2027, [{ a: 0, b: 30, kind: 1, category: 0 }]);
  assert.equal(
    rankedDates("January", 2027, changed.plan, days, 0, changed.rules).length,
    0,
  );
});
test("Every spring suggestion starts on Saturday, even after further refinements", () => {
  const winter = tripTurn("Турция 5 дней зимой", 2027, 0, []);
  const spring = tripTurn(
    "весной и начало поездки на субботу",
    2027,
    0,
    [],
    winter,
  );
  assert.equal(spring.length, 5);
  assert.equal(spring.rules.startDay, 6);
  const dates = rankedDates(
    spring.scope,
    2027,
    spring.plan,
    new Map(),
    0,
    spring.rules,
  );
  assert.deepEqual(
    dates.map((d) => d.plan.a),
    [64, 92, 120],
  );
  const longer = tripTurn("10 days", 2027, 0, [], spring);
  assert.equal(longer.rules.startDay, 6);
  assert.equal(tripTurn("с пятницы", 2027, 0, [], longer).rules.startDay, 5);
  assert.equal(
    tripTurn("any day", 2027, 0, [], longer).rules.startDay,
    undefined,
  );
  const english = tripTurn(
    "Turkey for 5 days in spring starting on Saturday",
    2027,
    0,
    [],
  );
  assert.equal(english.plan.name, "Turkey");
  assert.equal(english.rules.startDay, 6);
  assert.equal(tripTurn("Trip on Saturday", 2027, 0, []), null);
});
