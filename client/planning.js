import {
  $,
  action,
  el,
  icon,
  year,
  now,
  mobile,
  month,
  D,
  dayLabel,
  fmt,
  period,
  categories,
  eventColors,
  displayName,
  describe,
  segments,
} from "./common.js";
import { state } from "./state.js";
import { render, jump } from "./calendar.js";
import { openEdit } from "./editor.js";
import { clearFilters, toggleFilters, visible } from "./filters.js";
import { commit, pending, revision, failed } from "./storage.js";
import { closeAgenda } from "./agenda.js";
import { topic, changes } from "../shared/events.js";
import { inverse } from "../shared/history.js";
import { schedule, freeWindows } from "../shared/planning.js";

const panel = $("#panel"),
  body = $("#panelContent");
function open(title) {
  closeAgenda();
  toggleFilters(false);
  $("#options").hidden = true;
  $("#panelTitle").textContent = title;
  body.replaceChildren();
  if (!panel.open) panel.showModal();
  body.scrollTop = 0;
}
function choice(root, name, detail, fn, p) {
  const row = action(root, "", fn);
  row.className = "result";
  if (p) row.style.setProperty("--tone", eventColors(p)[2]);
  el(row, "", name, "strong");
  if (detail) el(row, "", detail, "small");
  return row;
}
function focusDay(d) {
  panel.close();
  jump(month(d));
  const cell = $(
    (mobile.matches ? "#mobileDays " : "#board ") + '[data-day="' + d + '"]',
  );
  cell?.scrollIntoView({ block: "center", inline: "center" });
  if (cell && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    cell.animate(
      [
        { backgroundColor: "#b4daca" },
        { backgroundColor: getComputedStyle(cell).backgroundColor },
      ],
      { duration: 1200 },
    );
}
function visit(p, d) {
  const id = state.plans.findIndex((q) => q.id === p.id);
  if (id < 0) return;
  if (topic(p) === 3) {
    state.variant = p.variant || "";
    state.compare = null;
  }
  if (!visible(p)) clearFilters();
  focusDay(d);
  const bar = $('.bar[data-id="' + id + '"]');
  const box = bar?.getBoundingClientRect();
  openEdit(
    structuredClone(state.plans),
    id,
    {
      clientX: mobile.matches
        ? 10
        : Math.min(box?.left || innerWidth / 2, innerWidth - 370),
      clientY: mobile.matches ? 110 : Math.max(60, (box?.bottom || 100) + 8),
    },
    d,
  );
}
const norm = (s) => s.toLocaleLowerCase("ru").replaceAll("ё", "е");
function search() {
  open("Поиск · " + year);
  const field = el(body, "query", "", "input");
  field.type = "search";
  field.placeholder = "Событие, человек или категория";
  field.setAttribute("aria-label", "Поиск по календарю");
  const results = el(body, "results");
  function show() {
    results.replaceChildren();
    const words = norm(field.value).trim().split(/\s+/);
    for (const p of [...state.plans].sort((a, b) => a.a - b.a)) {
      const label = describe(p, p.kind % 2 === 1)[0];
      const kind = categories[topic(p)];
      const text = norm(
        [
          p.name,
          label,
          p.note,
          kind,
          p.variant,
          p.people?.join(" "),
          period(p),
        ].join(" "),
      );
      if (!words.every((w) => text.includes(w))) continue;
      const d =
        segments(
          p,
          Math.max(0, p.a),
          Math.min(D(12) - 1, p.b),
          state.plans,
        )[0]?.[0] ?? Math.max(0, p.a);
      choice(
        results,
        label,
        [period(p), kind, p.variant].filter(Boolean).join(" · "),
        () => visit(p, d),
        p,
      );
    }
    if (!results.children.length)
      el(results, "hint", "В этом году ничего не найдено.");
  }
  field.oninput = show;
  field.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      results.querySelector("button")?.click();
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      results.querySelector("button")?.focus();
    }
  };
  show();
  field.focus();
}
function upcoming() {
  open("Ближайшие события");
  const first =
    year === now.getFullYear() ? D(now.getMonth(), now.getDate()) : 0;
  const days = schedule(year, state.plans, {
    people: state.who,
    variant: state.variant,
  });
  let shown = 0;
  const seen = new Set();
  for (let d = first; d < D(12) && shown < 24; d++) {
    for (const { p, tentative } of days.get(d) || []) {
      if (!visible(p) || (!p.weekdays?.length && seen.has(p.id))) continue;
      seen.add(p.id);
      shown++;
      const date =
        d === first && year === now.getFullYear() ? "Сегодня" : dayLabel(d);
      choice(
        body,
        describe(p, tentative, d)[0],
        [
          date,
          p.b > d && !p.weekdays?.length ? "до " + fmt(p.b) : "",
          p.people?.join(", "),
        ]
          .filter(Boolean)
          .join(" · "),
        () => visit(p, d),
        p,
      );
    }
  }
  if (!shown) el(body, "hint", "До конца выбранного года событий нет.");
}
function windows() {
  open("Свободные окна");
  const toolbar = el(body, "thresholds"),
    results = el(body, "results");
  let min = state.free || 14;
  const active = el(body, "hint");
  const apply = action(body, "", () => {
    panel.close();
    state.free = min;
    render();
  });
  apply.className = "primary";
  function show() {
    results.replaceChildren();
    const people = state.who.length ? state.who.join(", ") : "Вся семья";
    const days = schedule(year, state.plans, {
      people: state.who,
      variant: state.variant,
      skipRoutine: state.hideRepeats,
    });
    const windows = freeWindows(days, 0, D(12) - 1, min);
    toolbar
      .querySelectorAll("button")
      .forEach((btn) => btn.setAttribute("aria-pressed", +btn.value === min));
    active.textContent =
      people +
      " · " +
      year +
      ". Каникулы и выходные свободны, если не отмечены звездой. " +
      (state.hideRepeats ? "Регулярные занятия без звезды пропущены. " : "") +
      "Учтены и примерные планы.";
    apply.textContent = "Подсветить в календаре";
    for (const w of windows) {
      const label = fmt(w.a) + " — " + fmt(w.b);
      choice(results, label, w.days + " дн.", () => {
        state.free = min;
        focusDay(w.a);
      });
    }
    if (!windows.length)
      el(results, "hint", "Нет свободных периодов такой длины.");
  }
  for (const n of [7, 14, 21])
    action(toolbar, n + " дн.", () => {
      min = n;
      show();
    }).value = n;
  show();
}
function compare() {
  open("Сравнить поездки");
  el(
    body,
    "hint",
    "Активный вариант — " +
      (state.variant || "Основной") +
      ". Выбери, какие поездки показать полупрозрачными полосами.",
  );
  for (const variant of new Set([
    "",
    ...state.plans.filter((p) => p.variant).map((p) => p.variant),
  ])) {
    if (variant === state.variant) continue;
    const trips = state.plans.filter(
      (p) => topic(p) === 3 && (p.variant || "") === variant,
    );
    choice(
      body,
      variant || "Основной",
      trips.map((p) => p.name + " · " + period(p)).join(" / ") || "Нет поездок",
      () => {
        panel.close();
        state.compare = variant;
        clearFilters();
        render();
      },
    );
  }
}
function summary(p) {
  if (!p) return "Нет события";
  return [
    displayName(p),
    period(p),
    clockLabel(p),
    p.variant,
    p.people?.join(", "),
    p.important ? "★" : "",
    p.kind % 2 ? "примерно" : "",
    p.weekdays?.length ? "еженедельно" : "",
    p.annual ? "ежегодно" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
async function history() {
  open("История изменений");
  const list = el(body, "results");
  const more = action(body, "Показать ещё", load);
  more.hidden = true;
  let before;
  async function load() {
    more.hidden = true;
    await pending;
    try {
      const res = await (globalThis.planimo?.transport ?? fetch)(
        (globalThis.planimo?.api ?? "/api/") +
          year +
          "/history" +
          (before ? "?before=" + before : ""),
      );
      if (!res.ok) throw Error();
      const data = await res.json();
      if (revision !== data.revision || failed) {
        el(
          list,
          "hint",
          "Календарь изменился. Закрой историю, дождись синхронизации и открой её снова.",
        );
        return;
      }
      for (const row of data.entries) {
        before = row.revision;
        const date = new Date(row.created).toLocaleString("ru", {
          timeZone: viewingCity(),
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        const group = el(list, "historyGroup");
        el(group, "", date + (row.actor ? " · " + row.actor : ""), "small");
        for (const item of row.items) {
          const { before, after, originOnly } = item;
          const label = before ? (after ? "Изменено" : "Удалено") : "Добавлено";
          const details = el(group, "change", "", "details");
          el(details, "", label + " · " + (after || before).name, "summary");
          if (before) el(details, "hint", "Было — " + summary(before));
          if (after) el(details, "hint", "Стало — " + summary(after));
          for (const [key, label] of Object.entries({
            category: "Тип",
            note: "Заметка",
            url: "Ссылка",
            skip: "Пропуски",
            weekdays: "Дни недели",
            noHolidays: "Пропускать каникулы",
            flexMonth: "Гибкий месяц",
            birthYear: "Год рождения",
          })) {
            const value = (p) =>
              key === "category" && p ? categories[topic(p)] : p?.[key];
            const display = (v) =>
              Array.isArray(v)
                ? v.join(", ") || "—"
                : typeof v === "boolean"
                  ? v
                    ? "да"
                    : "нет"
                  : v || "—";
            if (JSON.stringify(value(before)) !== JSON.stringify(value(after)))
              el(
                details,
                "hint",
                label +
                  " · " +
                  display(value(before)) +
                  " → " +
                  display(value(after)),
              );
          }
          if (originOnly)
            el(
              details,
              "hint",
              "Открой историю за " + row.year + " год для восстановления.",
            );
          else
            action(
              details,
              before ? "Вернуть прежнюю версию" : "Отменить добавление",
              () => restore([item]),
            ).className = "revert";
        }
        if (row.items.length > 1 && row.items.every((i) => !i.originOnly))
          action(group, "Отменить всю правку", () =>
            restore(row.items),
          ).className = "revert";
      }
      more.hidden = data.entries.length < 50;
      if (!list.children.length)
        el(list, "hint", "Здесь появятся изменения после первого сохранения.");
      function restore(items) {
        if (revision !== data.revision || failed) return history();
        const next = inverse(state.plans, items);
        const patch = changes(state.plans, next);
        if (!patch.remove.length && !patch.upsert.length)
          return alert("Эта версия уже в календаре.");
        if (
          !confirm(
            "Вернуть состояние до этой правки? Более поздние изменения выбранных событий будут заменены. Остальные планы сохранятся.",
          )
        )
          return;
        panel.close();
        commit(next);
      }
    } catch {
      el(
        list,
        "hint",
        "Не удалось загрузить историю. Проверь подключение к календарю.",
      );
    }
  }
  await load();
}
import { viewingCity, clockLabel } from "./common.js";
import { bindDialog } from "../shared/dialog.js";
export function setupPlanning() {
  icon($("#search"), "search", "Поиск · ⌘K");
  $("#dismiss").onclick = () => panel.close();
  bindDialog(panel);
  $("#search").onclick = search;
  $("#history").hidden = location.protocol === "file:";
  $("#history").onclick = history;
  $("#windows").onclick = windows;
  $("#compare").onclick = compare;
  $("#soon").onclick = $("#upcoming").onclick = upcoming;
  $("#now").onclick = () => $("#today").click();
}
