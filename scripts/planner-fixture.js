import { taskPhotos } from "../packages/private/task-photos.js";
import {
  node,
  calendarPreferences,
  mountSettings,
} from "../apps/web/calendar-settings.ts";
import { workspaceNav } from "../apps/web/workspace-nav.js";
import { makeDevice, seal, unseal } from "../packages/private/device.js";
import { wishStore } from "../packages/private/wishes.js";
import { readYear, modify } from "../packages/private/document.js";
import { iso, day, weekDay } from "../shared/dates.js";
const startOnDay = !location.search && !location.hash;
const now = new Date(),
  year = now.getFullYear(),
  today = day(
    year,
    new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
  );
const date = (n) => iso(year, today + n),
  start = 1 - weekDay(year, today),
  w = "w" + date(start),
  m = "m" + date(0).slice(0, 7);
const testing = sessionStorage.getItem("fixtureTasks") === "1";
function samplePlanner() {
  const items = [],
    links = [],
    notes = {},
    focus = {};
  function add(type, title, slot, project, done = false) {
    const id = crypto.randomUUID();
    items.push({ type, title, slot, id, done });
    if (project) links.push({ source: id, target: project, kind: "partOf" });
    return id;
  }
  const agency = add("project", "Агентство"),
    rights = add("project", "Получить права");
  focus[agency] =
    "Хочу найти первого клиента. Начну с трёх работ, которые мне самому нравятся.";
  focus[rights] = "До сентября хочу сдать экзамен.";
  focus[m] = "Запустить агентство и выбраться за город всей семьёй.";
  focus[w] = "Собрать портфолио, которое уже можно показать.";
  focus[date(0)] = "Закончить первый кейс, чтобы завтра показать его Максиму.";
  focus[date(1)] = "Показать кейс Максиму";
  add("task", "Выбрать автошколу", m, rights);
  add("task", "Придумать маршрут на выходные", m);
  add("task", "Отобрать ещё две работы", w, agency);
  add("task", "Позвонить преподавателю", w);
  add("task", "Отобрать фотографии", date(0), agency, true);
  add("task", "Найти старые скриншоты", date(0), agency);
  add("task", "Описать результат", date(0), agency);
  add("task", "Купить молоко", date(0));
  add("task", "Написать первым клиентам", "", agency);
  add("task", "Летом съездить к морю", "later");
  add("task", "Узнать, когда начинается набор", "", rights);
  notes[date(0)] =
    "Нашёл в старой папке проект, про который совсем забыл. Оказывается, почти всё для первого кейса уже есть.\n\nХочется показать, как менялся сайт. Надо поискать самый первый вариант.";
  const id = add("journal");
  items.at(-1).date = date(0);
  links.push({ source: id, target: agency, kind: "related" });
  add("task", "Решить два билета ПДД", date(1), rights);
  Object.assign(items.at(-1), { part: "morning", minutes: 20 });
  add("task", "Собрать отзывы о прошлых проектах", date(-62), agency, true);
  add("task", "Сравнить программы автошкол", date(-94), rights, true);
  notes[date(-125)] =
    "Поймал себя на том, что уже могу объяснить идею проекта на английском без подсказок.";
  notes[date(-94)] =
    "Съездил в автошколу. Вечерняя группа подходит по времени, а до площадки можно дойти пешком.";
  notes[date(-62)] =
    "Попросил у старых клиентов отзывы. Двое ответили в тот же день.";
  const mine = {
    planner: {
      version: 1,
      operations: [
        {
          id: crypto.randomUUID(),
          date: date(-2),
          title: "Урок вождения",
          cents: -3500,
          currency: "USD",
          projectId: rights,
          people: ["Олег"],
        },
        {
          id: crypto.randomUUID(),
          date: date(-28),
          title: "Домен для портфолио",
          cents: -1500,
          currency: "USD",
          projectId: agency,
        },
      ],
      items,
      links,
      notes,
      focus,
    },
  };
  for (const [n, text] of [
    [
      -1,
      "Долго гуляли без всякого маршрута. По дороге нашли маленькую пекарню и взяли ещё тёплый хлеб. Надо запомнить эту дорогу.",
    ],
    [
      -3,
      "Показал Максиму две работы. Он сразу спросил, что изменилось после запуска сайта. Вот с этого и начну первый кейс.",
    ],
    [
      -6,
      "На английском впервые рассказал про агентство без подготовки. Пару раз забыл слова, но разговор всё равно получился.",
    ],
    [
      -10,
      "За ужином решили летом съездить к морю. Договорились, что каждый выберет по одному месту, куда хочется попасть.",
    ],
    [
      -18,
      "Поймал себя на том, что снова переделываю портфолио. Завтра покажу кому-нибудь хотя бы одну работу.",
    ],
    [
      -34,
      "Весь вечер разбирали старые фотографии. Нашли целую серию с той прогулки у моря, где нас застал дождь.",
    ],
  ])
    mine.planner.notes[date(n)] ??= text;
  const demo = mine.planner;
  const examples = [
    ["Агентство", "Первый клиент"],
    ["Получить права", "Свободнее ездить всей семьёй"],
    ["Английский", "Собеседование без переводчика"],
  ];
  for (const [title, why] of examples) {
    let p = demo.items.find((i) => i.type === "project" && i.title === title);
    if (!p) {
      p = { type: "project", id: crypto.randomUUID(), title };
      demo.items.push(p);
    }
    p.pinned ??= true;
    p.why ??= why;
  }
  demo.reflections ??= {
    [date(-1)]:
      "Мне нравится, когда мы просто идём рядом и не нужно решать, куда идти дальше.",
    [date(-6)]: "Мне легче говорить, когда разрешаю себе искать слова.",
  };
  const p = mine.planner.items.find(
    (item) => item.id === rights || item.title === "Получить права",
  );
  if (p) {
    p.focusYears ??= [year];
    p.entries ??= [
      {
        date: date(-2),
        text: "После первого занятия понял, что на перекрёстках начинаю торопиться. В следующий раз попрошу ещё раз проехать тем же маршрутом.",
      },
      {
        date: date(-9),
        text: "Лекция про приоритет на перекрёстке\n\nСначала смотрю на светофор, потом на знаки. Дома хочу нарисовать перекрёсток у школы и разобрать его с разных сторон.",
      },
    ];
  }
  return mine.planner;
}
const records = [];
function event(offset, time, name) {
  const a = today + offset;
  records.push({
    year,
    plan: {
      id: crypto.randomUUID(),
      name,
      a,
      b: a,
      time,
      category: 2,
      c: 1,
      kind: 0,
    },
  });
}
if (testing) {
  event(0, "11:00", "Созвон с клиентом");
  event(0, "16:30", "Забрать девочек");
  event(start + 2, "18:00", "Английский");
  event(start + 5, "10:30", "Поездка за город");
}
const demoEvents = JSON.parse(sessionStorage.getItem("demoEvents") || "[]");
records.push(...demoEvents);
// Old tabs stored generated examples alongside manual edits. Import once,
// leaving the original session snapshot intact.
function loadPreview() {
  const saved = sessionStorage.getItem("plannerPreview");
  if (saved) return JSON.parse(saved);
  if (testing) return samplePlanner();
  const previous = JSON.parse(sessionStorage.getItem("demo"));
  if (!previous) return { version: 1, items: [], links: [] };
  const sample = samplePlanner();
  const drop = new Set();
  for (const key of ["notes", "focus", "reflections"]) {
    const examples = new Set(Object.values(sample[key]));
    for (const [id, text] of Object.entries(previous[key] || {}))
      if (examples.has(text)) delete previous[key][id];
  }
  const keepPayment = (value) =>
    !sample.operations.some(
      (o) =>
        o.title === value.title &&
        o.cents === value.cents &&
        o.currency === value.currency,
    );
  previous.operations = previous.operations?.filter(keepPayment);
  for (const item of previous.items) {
    if (
      item.type === "task" &&
      !item.money &&
      !item.people?.length &&
      sample.items.some((o) => o.type === "task" && o.title === item.title)
    )
      drop.add(item.id);
    if (item.type === "journal" && !previous.notes?.[item.date] && !item.text)
      drop.add(item.id);
  }
  for (const item of previous.items) {
    if (item.type !== "project") continue;
    const example = sample.items.find(
      (o) => o.type === "project" && o.title === item.title,
    );
    if (!example || item.why !== example.why) continue;
    item.payments = item.payments?.filter(keepPayment);
    item.entries = item.entries?.filter(
      (entry) => !example.entries?.some((e) => e.text === entry.text),
    );
    if (
      !item.entries?.length &&
      !item.payments?.length &&
      !item.budget &&
      !item.deadline &&
      !item.people?.length &&
      !previous.focus?.[item.id] &&
      !previous.operations?.some((o) => o.projectId === item.id) &&
      !previous.links.some((l) => l.target === item.id && !drop.has(l.source))
    )
      drop.add(item.id);
  }
  previous.items = previous.items.filter((item) => !drop.has(item.id));
  previous.links = previous.links.filter(
    (l) => !drop.has(l.source) && !drop.has(l.target),
  );
  return previous;
}
const mine = { planner: loadPreview() };
sessionStorage.setItem("plannerPreview", JSON.stringify(mine.planner));

// Preview uses the real calendar and workspace UI with tab-local sample data only.
const device = await makeDevice("example", "demo", "browser");
let doc = {
  people: ["Анна", "Максим"],
  records,
  revision: 1,
  history: [],
  since: Date.now(),
  ...JSON.parse(sessionStorage.getItem("previewCalendar") || "{}"),
  devices: [device.info],
};
if (
  !testing &&
  !sessionStorage.getItem("previewCalendar") &&
  sessionStorage.getItem("calendarDemo")
) {
  const legacy = JSON.parse(sessionStorage.getItem("calendarDemo"));
  const examples = new Map([
    ["Созвон с клиентом", "11:00"],
    ["Забрать девочек", "16:30"],
    ["Английский", "18:00"],
    ["Поездка за город", "10:30"],
  ]);
  legacy.records = legacy.records.filter(
    ({ plan }) =>
      !examples.has(plan.name) || examples.get(plan.name) !== plan.time,
  );
  doc = { ...doc, ...legacy, devices: [device.info] };
  saveDoc(doc);
}
function saveDoc(next) {
  const { devices, ...data } = next;
  sessionStorage.setItem("previewCalendar", JSON.stringify(data));
  doc = next;
}
let packet = await seal(device.family, {
  revision: 1,
  devices: doc.devices,
  guardians: [],
  type: "personal-wishes",
  uid: "demo",
  space: {
    version: 1,
    items: [],
    links: [],
    ...JSON.parse(sessionStorage.getItem("demoWishes") || "{}"),
    planner: mine.planner,
  },
});
async function savePersonal(value) {
  const {
    space: { planner, ...other },
  } = await unseal(value, device);
  sessionStorage.setItem("plannerPreview", JSON.stringify(planner));
  sessionStorage.setItem("demoWishes", JSON.stringify(other));
  packet = value;
}
const members = [{userId:"demo",name:"Максим"}];
if (sessionStorage.fixtureRecipient) {
  const recipient = await makeDevice("example", "second", "phone");
  doc.devices = [...doc.devices,recipient.info];
  members.push({userId:"second",name:"Анна",role:"editor"});
}
const store = wishStore({
  device,
  current: () => doc,
  load: async () => doc,
  call: async ({ op, personal }) =>
    op === "readWishes" ? packet : savePersonal(personal),
  store: async (_, next, id, personal) => {
    if (personal) await savePersonal(personal);
    saveDoc(next);
  },
});
store.photos = taskPhotos(async ({id, op, data}) => {
  if (op === "putTaskPhoto") sessionStorage.setItem("server-photo:" + id,data);
  else return sessionStorage.getItem("server-photo:" + id);
}, async (id,data) => {
  if (data === undefined) return sessionStorage.getItem("photo:" + id);
  if (data === null) sessionStorage.removeItem("photo:" + id);
  else sessionStorage.setItem("photo:" + id, data);
}, () => true);
store.preview = true;
store.savePreview = (model) =>
  sessionStorage.setItem("plannerPreview", JSON.stringify(model));
globalThis.planimo = {
  people: doc.people,
  prefs: {
    currency: sessionStorage.getItem("previewCurrency") || "USD",
    ...JSON.parse(sessionStorage.getItem("previewPreferences") || "{}"),
  },
  uid: "demo",
  actor: "Максим",
  api: "/example/",
  preview: true,
  transport: async (url, options = {}) => {
    const y = Number(url.split("/").at(-1));
    if (!Number.isInteger(y)) return new Response(null, { status: 404 });
    if (options.method === "PATCH") {
      saveDoc(modify(doc, y, JSON.parse(options.body), "Максим"));
    }
    return Response.json(readYear(doc, y));
  },
};
const root = document.createElement("div");
root.className = "card settings";
const translate = (_, ru) => ru;
const { dialog } = mountSettings(
  root,
  translate,
  renderSettings,
  closeSettings,
);
dialog.classList.add("preferences-only");
let refreshCalendar = false;
function closeSettings() {
  dialog.close();
  if (refreshCalendar) location.reload();
}
function renderSettings() {
  root.replaceChildren();
  const top = node("div", root, "", "settings-top");
  node("h1", top, "Мои настройки");
  const close = node("button", top, "×", "close");
  close.setAttribute("aria-label", "Вернуться в календарь");
  close.onclick = closeSettings;
  const form = node("form", root);
  const prefs = globalThis.planimo.prefs;
  const { zone, view, day, currency } = calendarPreferences(
    form,
    prefs,
    "ru",
    translate,
  );
  form.onsubmit = (event) => event.preventDefault();
  form.onchange = (event) => {
    Object.assign(prefs, {
      zone: zone.value,
      view: +view.value,
      firstDay: +day.value,
      currency: currency.value,
    });
    sessionStorage.setItem("previewPreferences", JSON.stringify(prefs));
    if (event.target !== currency) refreshCalendar = true;
  };
}

await import("/ru.js");
await workspaceNav({
  startOnDay,
  store,
  uid: "demo",
  members,
  viewer: false,
  lang: "ru",
});
