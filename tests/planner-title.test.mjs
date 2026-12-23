import { parseDatePhrase } from "../shared/schedule-text.js";
import test from "node:test";
import assert from "node:assert/strict";
import {
  familyMentions,
  taskParticipants,
  taskTitleTime,
  taskTitleAmount,
  parseTaskTitle,
} from "../apps/web/planner-title.js";

test("time phrases leave the wording and punctuation of the task intact", () => {
  for (const [word, part] of [
    ["Утром", "morning"],
    ["Днём", "afternoon"],
    ["днем", "afternoon"],
    ["вечером", "evening"],
  ])
    assert.deepEqual(taskTitleTime(word + " решить два билета ПДД"), {
      part,
      title: "решить два билета ПДД",
    });
  for (const [phrase, time] of [
    ["в 9", "09:00"],
    ["9:30", "09:30"],
    ["с 9 до 10", "09:00–10:00"],
    ["09:30 – 10:45", "09:30–10:45"],
    ["около 11:15", "≈ 11:15"],
  ])
    assert.deepEqual(taskTitleTime(phrase + ", встреча с А."), {
      time,
      title: "встреча с А.",
    });
});

test("quantities, standalone times and invalid ranges remain literal", () => {
  for (const text of [
    "утром",
    "9:30",
    "30 минут английского",
    "2 билета ПДД",
    "25:00 урок",
    "9:75 урок",
    "10:00–9:30 урок",
    "с 9 до обеда",
    "9:00 - 28:00 урок",
  ])
    assert.equal(taskTitleTime(text), null, text);
});

test("family mentions respect word boundaries, cases and ambiguous names", () => {
  const find = familyMentions([
    "Анна",
    "Максим",
    "Саша Р.",
    "Саша В.",
    "Лена",
    "Илья",
  ]);
  assert.deepEqual(
    [...find("забрать Анну с Максимом и Ильёй")],
    ["Анна", "Максим", "Илья"],
  );
  assert.deepEqual([...find("АННА, позвони Максиму")], ["Анна", "Максим"]);
  assert.deepEqual([...find("максимум дел, ванна, Саша")], []);
});

test("task cost uses the given currency or the planner preference", () => {
  for (const [suffix, cents, currency] of [
    ["-20azn", -2000, "AZN"],
    ["+12,50 €", 1250, "EUR"],
    ["1 200 ₽", -120000, "RUB"],
    ["−20", -2000, "USD"],
    ["+300", 30000, "USD"],
    ["20 ₼", -2000, "AZN"],
  ]) {
    assert.deepEqual(taskTitleAmount("уроки " + suffix, "USD"), {
      title: "уроки",
      cents,
      currency,
    });
  }
  for (const title of [
    "билет 20",
    "уроки 20 минут",
    "вечером -20abc",
    "-20azn",
    "скидка -20%",
    "уроки -1.234",
  ])
    assert.equal(taskTitleAmount(title, "USD"), null);
});

test("relative dates can precede or follow a quick task", () => {
  for (const [text, offset] of [
    ["завтра купить ёлку", 1],
    ["купить ёлку завтра", 1],
    ["купить ёлку на послезавтра", 2],
    ["купить ёлку сегодня", 0],
  ]) {
    assert.deepEqual(parseDatePhrase(text, "2026-12-21"), {
      title: "купить ёлку",
      date: "2026-12-" + (21 + offset),
    });
  }
  for (const text of [
    "завтра",
    "на завтра",
    "отложить до завтра",
    "сегодня или завтра",
    "завтрак",
  ])
    assert.equal(parseDatePhrase(text, "2026-12-21"), null);
});

test("calendar phrases use today and cross month and year boundaries", () => {
  for (const [phrase, date] of [
    ["в пятницу", "2026-12-25"],
    ["в понедельник", "2026-12-21"],
    ["в следующий понедельник", "2026-12-28"],
    ["в следующую пятницу", "2027-01-01"],
    ["в среду", "2026-12-23"],
    ["во вторник", "2026-12-22"],
    ["25 декабря", "2026-12-25"],
    ["5 января", "2027-01-05"],
    ["29 февраля", "2028-02-29"],
    ["25.12", "2026-12-25"],
    ["5 января 2026", "2026-01-05"],
    ["next Monday", "2026-12-28"],
  ]) {
    for (const text of [
      phrase + ", купить ёлку",
      "купить " + phrase + " ёлку",
      "купить ёлку " + phrase,
    ])
      assert.deepEqual(
        parseDatePhrase(text, "2026-12-21"),
        { title: "купить ёлку", date },
        text,
      );
  }
  for (const text of [
    "урок 31 февраля",
    "урок 29.02.2027",
    "урок до 25 декабря",
    "урок в пятницу или в субботу",
    "урок 25 декабря 0000",
  ])
    assert.equal(parseDatePhrase(text, "2026-12-21"), null, text);
});

test("time can be in the middle or at the end", () => {
  for (const [text, title, time] of [
    ["билет 9:00", "билет", "09:00"],
    ["позвонить в 9 Максиму", "позвонить Максиму", "09:00"],
    ["позвонить Максиму в 7 вечера", "позвонить Максиму", "19:00"],
    ["занятие с 9 до 10 по ПДД", "занятие по ПДД", "09:00–10:00"],
    ["занятие около 11:15", "занятие", "≈ 11:15"],
  ])
    assert.deepEqual(taskTitleTime(text), { title, time }, text);
  assert.deepEqual(taskTitleTime("решить утром два билета"), {
    title: "решить два билета",
    part: "morning",
  });
});

test("task preview and save share the date, time and cost", () => {
  const settings = { today: "2026-12-21", currency: "USD" };
  for (const text of [
    "в пятницу уроки в 9 -20azn",
    "уроки -20azn в пятницу в 9",
    "уроки в 9 в пятницу -20azn",
  ]) {
    const parsed = parseTaskTitle(text, settings);
    assert.equal(parsed.date, "2026-12-25");
    assert.equal(parsed.timing.time, "09:00");
    assert.equal(parsed.money.cents, -2000);
    assert.equal(parsed.resolve(true, true), "уроки");
    assert.equal(parsed.resolve(true, false), "уроки -20azn");
    assert.equal(parsed.resolve(false, true), "уроки в 9");
  }
});

test("decimal amounts are not calendar dates", () => {
  const task = parseTaskTitle("в пятницу уроки 12.05 ₾", {
    today: "2026-12-21",
    currency: "USD",
  });
  assert.equal(task.date, "2026-12-25");
  assert.equal(task.money.cents, -1205);
  assert.equal(task.title, "уроки");
});

test("title changes only replace inferred participants", () => {
  const mentions = familyMentions(["Максим", "Анна"]);
  const old = { title: "уроки с Максимом", people: ["Максим"] };
  assert.deepEqual(taskParticipants(old, mentions).resolve("уроки с Анной"), {
    people: ["Анна"],
    autoPeople: ["Анна"],
  });
  assert.deepEqual(
    taskParticipants({ ...old, autoPeople: [] }, mentions).resolve(
      "уроки с Анной",
    ),
    { people: ["Максим", "Анна"], autoPeople: ["Анна"] },
  );
  assert.deepEqual(
    taskParticipants({ ...old, people: [] }, mentions).resolve("звонок Максиму")
      .people,
    [],
  );
});
