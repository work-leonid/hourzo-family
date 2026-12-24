import {showBrief} from "./day-brief.js";
import { notificationSettings } from "./notification-settings.js";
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
import { family, weekday, iso } from "./common.js";
import {
  parsePlan,
  longWeekends,
  collisions,
  rankedDates,
  tripTurn,
  complexTrip,
} from "../shared/assistant.js";
import { state } from "./state.js";
import { render, jump } from "./calendar.js";
import { openEdit, previewDates } from "./editor.js";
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
  state.mobileDay = d;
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
function navigateResults(field, results, redraw, preview = () => {}) {
  let rows, active;
  results.id = "plan-results";
  results.setAttribute("role", "listbox");
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-controls", results.id);
  field.setAttribute("aria-autocomplete", "list");
  function select(row, scroll = false) {
    active?.setAttribute("aria-selected", "false");
    active = row;
    if (row) {
      row.setAttribute("aria-selected", "true");
      field.setAttribute("aria-activedescendant", row.id);
      if (scroll) row.scrollIntoView({ block: "nearest" });
    } else field.removeAttribute("aria-activedescendant");
    preview(row);
  }
  function refresh(keepSelection = false) {
    const index = keepSelection === true ? rows.indexOf(active) : 0;
    redraw();
    body.scrollTop = 0;
    rows = [...results.querySelectorAll("button.result")];
    field.setAttribute("aria-expanded", String(rows.length > 0));
    rows.forEach((row, i) => {
      row.id = "plan-option-" + i;
      row.tabIndex = -1;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      row.onpointermove = (e) => {
        if (e.pointerType === "mouse" && active !== row) select(row);
      };
    });
    select(rows[index] || rows[0]);
  }
  field.oninput = refresh;
  field.onkeydown = (e) => {
    if (e.isComposing || !active) return;
    if (e.key === "Enter") {
      e.preventDefault();
      active.click();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      select(
        rows[(rows.indexOf(active) + step + rows.length) % rows.length],
        true,
      );
    }
  };
  refresh();
  field.focus();
  return refresh;
}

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
  navigateResults(field, results, show);
}
function upcoming() {
  open("Ближайшие события");
  const first =
    year === now.getFullYear() ? D(now.getMonth(), now.getDate()) : 0;
  const offset = Math.round(
    (Date.UTC(year, 0, 1) -
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
      86400000,
  );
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
          d + offset > 0 ? d + offset + " дн." : "",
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
  for (const n of [3, 7, 14, 21, 30])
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
async function history(mode) {
  const bin = mode === "bin",
    recent = mode === "recent";
  open(
    bin
      ? "Корзина"
      : recent
        ? tr("New since last review", "Новое с прошлого просмотра")
        : "История изменений",
  );
  const seen = Number(localStorage.getItem(pref("seen")) || 0);
  const deleted = new Set();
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
        if (recent && row.revision <= seen) break;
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
          if (bin) {
            if (
              after ||
              !before ||
              deleted.has(before.id) ||
              state.plans.some((p) => p.id === before.id)
            )
              continue;
            deleted.add(before.id);
          }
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
            organiser: tr("Organiser", "Ответственный"),
            proposer: tr("Proposed by", "Предложение"),
            comments: tr("Comments", "Комментарии"),
          })) {
            const value = (p) =>
              key === "comments"
                ? p?.comments?.map((i) => i.by + " · " + i.text)
                : key === "category" && p
                  ? categories[topic(p)]
                  : p?.[key];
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
        if (bin && !group.querySelector("details")) group.remove();
        if (
          !bin &&
          row.items.length > 1 &&
          row.items.every((i) => !i.originOnly)
        )
          action(group, "Отменить всю правку", () =>
            restore(row.items),
          ).className = "revert";
      }
      more.hidden = data.entries.length < 50 || (recent && before <= seen);
      if (recent && more.hidden)
        localStorage.setItem(pref("seen"), data.revision);
      if (!list.children.length && bin && !more.hidden) return load();
      if (!list.children.length && (bin || recent)) {
        el(
          list,
          "hint",
          bin
            ? tr("Trash is empty", "Корзина пуста")
            : tr("You’re up to date", "Новых изменений нет"),
        );
        return;
      }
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
  enhancements();
  $("#windows").onclick = windows;
  $("#compare").onclick = compare;
  $("#soon").onclick = $("#upcoming").onclick = upcoming;
  $("#now").onclick = () => $("#today").click();
}

const tr = (en, ru) => (document.documentElement.lang === "en" ? en : ru);
const pref = (name) =>
  (globalThis.planimo?.viewKey || "local") + "." + year + "." + name;
function baseDay() {
  return year === now.getFullYear()
    ? D(now.getMonth(), now.getDate())
    : (state.mobileDay ?? (state.focus ? D(state.start) : 0));
}
const pluralRu = new Intl.PluralRules("ru-RU");
function quantity(n, en, one, few, many) {
  return (
    n +
    " " +
    tr(
      en + (n === 1 ? "" : en.endsWith("s") ? "es" : "s"),
      { one, few, many }[pluralRu.select(n)] || many,
    )
  );
}
function showImpact(button, option, flexible) {
  const { school, possibleSchool, classes, overlaps, holidays, score } = option;
  const counts = [];
  if (option.missingSchool)
    counts.push(tr("School dates incomplete", "Нет полного расписания школы"));
  if (school)
    counts.push(
      quantity(
        school,
        "school day",
        "учебный день",
        "учебных дня",
        "учебных дней",
      ),
    );
  if (possibleSchool)
    counts.push(
      "≈ " +
        quantity(
          possibleSchool,
          "school day",
          "учебный день",
          "учебных дня",
          "учебных дней",
        ),
    );
  if (classes)
    counts.push(quantity(classes, "class", "занятие", "занятия", "занятий"));
  if (counts.length) el(button, "overlap", counts.join(" · "), "small");
  if (overlaps.length) {
    const items = overlaps.map(
      ({ p, tentative, count }) =>
        (p.important ? "★ " : "") +
        (tentative ? "≈ " : "") +
        p.name +
        (count > 1 && p.weekdays?.length ? " × " + count : ""),
    );
    const text =
      items.slice(0, 3).join(", ") +
      (items.length > 3 ? " +" + (items.length - 3) : "");
    el(
      button,
      score[0] ? "priorityConflict" : "overlap",
      tr("Also planned · ", "Уже есть · ") + text,
      "small",
    );
  } else if (flexible && !counts.length) {
    el(
      button,
      "clearDates",
      holidays
        ? tr(
            "No conflicts · includes days off",
            "Нет пересечений · есть каникулы или выходные",
          )
        : tr("No conflicts", "Нет пересечений"),
      "small",
    );
  }
}

function quick(value = "") {
  open("Записать словами");
  const field = el(body, "query", "", "input");
  field.classList.add("quickEntry");
  field.spellcheck = false;
  field.maxLength = 180;
  field.value = value;
  field.placeholder = tr(
    "Dentist Friday at 16:00",
    "Стоматолог в пятницу в 16:00",
  );
  field.setAttribute("aria-label", field.placeholder);
  const results = el(body, "results");
  const tools = el(body, "tripTools");
  results.before(tools);
  const heading = el(tools, "quickSummary");
  const destination = el(heading, "", "", "strong");
  const summary = el(heading, "tripRules", "", "small");
  const history = [];
  let currentTrip;
  const initialPlaceholder = field.placeholder;
  function changeTurn(text) {
    field.value = text;
    field.placeholder = history.length
      ? tr("What about 10 days?", "А если на 10 дней?")
      : initialPlaceholder;
    field.setAttribute("aria-label", field.placeholder);
    refresh();
    field.focus();
    field.select();
  }
  const back = action(tools, tr("Back", "Назад"), () => {
    const last = history.pop();
    changeTurn(last.text);
  });
  const refine = action(tools, tr("Refine", "Уточнить"), () => {
    history.push({
      trip: currentTrip,
      text: field.value,
    });
    changeTurn("");
  });
  const drafts = new WeakMap();
  function update() {
    results.replaceChildren();
    const previous = history.at(-1)?.trip;
    const local = parsePlan(field.value, year, baseDay(), family);
    currentTrip =
      previous ||
      complexTrip(field.value) ||
      (local?.flexMonth && local.category === 3)
        ? tripTurn(
            field.value,
            year,
            baseDay(),
            family,
            previous,
            null,
          )
        : null;
    const plan = currentTrip?.plan || (!previous && local);
    tools.hidden = !currentTrip && !previous;
    back.hidden = !previous;
    refine.hidden = !currentTrip || !field.value.trim();
    const rules = currentTrip?.rules || {};
    destination.textContent = (currentTrip || previous)?.plan.name || "";
    summary.textContent = [
      year,
      rules.startDay &&
        tr(
          "Start on " +
            [
              "",
              "Monday",
              "Tuesday",
              "Wednesday",
              "Thursday",
              "Friday",
              "Saturday",
              "Sunday",
            ][rules.startDay],
          "Выезд " +
            [
              "",
              "в понедельник",
              "во вторник",
              "в среду",
              "в четверг",
              "в пятницу",
              "в субботу",
              "в воскресенье",
            ][rules.startDay],
        ),
      rules.preferBreak && tr("Prefer holidays", "Лучше в каникулы"),
      rules.schoolLimit != null &&
        (rules.schoolLimit === 0
          ? tr("No missed school", "Без пропусков школы")
          : tr("School days missed ≤ ", "Пропуски школы ≤ ") +
            rules.schoolLimit),
      rules.ignoreTraining && tr("Ignore workouts", "Без учёта тренировок"),
    ]
      .filter(Boolean)
      .join(" · ");
    if (plan?.time) plan.timeZone = viewingCity();
    if (!plan) {
      el(
        results,
        "hint",
        previous
          ? tr(
              "Try “in February” or “10 days”",
              "Попробуй «в феврале» или «10 дней»",
            )
          : field.value
            ? tr(
                "Check the date, time and title",
                "Проверь дату, время и название",
              )
            : tr(
                "Try “Trip in August for a week”. Review before saving.",
                "Например, «Турция в августе на неделю». Перед сохранением можно всё поправить.",
              ),
      );
      return;
    }
    const days = schedule(year, state.plans, {
      people: plan.people,
      variant: state.variant,
    });
    const options = rankedDates(
      currentTrip?.scope || field.value,
      year,
      plan,
      days,
      year === now.getFullYear() ? baseDay() : 0,
      rules,
    );
    if (!options.length) {
      el(
        results,
        "hint",
        rules.schoolLimit == null
          ? tr(
              "Try another month or fewer days.",
              "Попробуй другой месяц или меньше дней.",
            )
          : tr(
              "No dates match. Unknown school weekdays count toward the limit. Try another month or fewer days.",
              "Нет подходящих дат. Будни без расписания учитываются в лимите пропусков. Попробуй другой месяц или меньше дней.",
            ),
      );
      return;
    }
    const multiple = options.length > 1 || !!currentTrip;
    if (multiple && !currentTrip) {
      const summary = el(results, "quickSummary");
      el(summary, "", plan.name, "strong");
      el(
        summary,
        "",
        [categories[plan.category], year]
          .filter(Boolean)
          .join(" · "),
        "small",
      );
    }
    for (const option of options) {
      const candidate = option.plan;
      const button = choice(
        results,
        multiple
          ? (rules.startDay
              ? new Intl.DateTimeFormat(document.documentElement.lang, {
                  weekday: "short",
                  timeZone: "UTC",
                }).format(new Date(iso(candidate.a))) + " · "
              : "") + period(candidate)
          : candidate.name,
        [
          ...(!multiple
            ? [
                period(candidate),
                year,
                categories[candidate.category],
              ]
            : []),
          candidate.time,
          candidate.people.join(", "),
          !multiple && candidate.flexMonth
            ? tr("Flexible dates", "Гибкие даты")
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
        () => {
          panel.close();
          const m = month(candidate.a);
          if (
            state.focus &&
            (m < state.start || m >= state.start + state.count)
          )
            jump(m);
          openEdit(
            [...structuredClone(state.plans), candidate],
            state.plans.length,
            { clientX: innerWidth / 2 - 150, clientY: 90 },
            candidate.a,
            true,
          );
        },
        candidate,
      );
      drafts.set(button, candidate);
      if (
        multiple &&
        option === options[0] &&
        options.length > 1 &&
        !option.missingSchool &&
        !option.score[0] &&
        options[1].score.some((n, i) => n !== option.score[i])
      ) {
        el(
          button.querySelector("strong"),
          "datePick",
          tr("Best fit", "Лучший вариант"),
          "span",
        );
      }
      if (
        candidate.flexMonth ||
        candidate.category === 3 ||
        candidate.time ||
        option.score[0]
      ) {
        showImpact(button, option, candidate.flexMonth);
      }
    }
  }
  panel.addEventListener(
    "close",
    () => {
      if (!panel.open && $("form").hidden) previewDates();
    },
    { once: true },
  );
  const refresh = navigateResults(field, results, update, (row) => {
    const anchor = previewDates(drafts.get(row));
    if (!mobile.matches)
      anchor?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}
async function ideas() {
  open("Идеи без даты");
  const api = globalThis.planimo;
  const target = el(body, "results");
  async function change(data) {
    try {
      await pending;
      if (failed) return;
      const list = await api.ideas(data);
      if (data) {
        const refresh = () => window.dispatchEvent(new Event("hourzo-sync"));
        if (panel.open)
          panel.addEventListener("close", refresh, { once: true });
        else refresh();
      }
      if (!target.isConnected) return;
      target.replaceChildren();
      if (!api.viewer) {
        const entry = el(target, "query", "", "input");
        entry.placeholder = tr("A month by the sea…", "Месяц у моря…");
        entry.maxLength = 120;
        const add = action(target, tr("Add idea", "Добавить идею"), () => {
          if (!entry.value.trim()) return;
          add.disabled = true;
          change({ text: entry.value.trim() });
        });
        add.className = "primary";
        entry.onkeydown = (e) => {
          if (e.key === "Enter") add.click();
        };
      }
      for (const item of list) {
        choice(target, item.text, item.by, () => {
          if (!api.viewer) quick(item.text);
        });
        if (!api.viewer)
          action(target, tr("Remove idea", "Убрать идею"), () => {
            if (confirm(tr("Remove this idea?", "Убрать эту идею?")))
              change({ remove: item.id });
          });
      }
      if (list.length && !api.viewer)
        el(
          target,
          "hint",
          tr(
            "Tap to plan. Ideas stay until removed.",
            "Нажми, чтобы выбрать даты. Идея останется в списке, пока её не уберёшь.",
          ),
        );
    } catch {
      target.replaceChildren();
      choice(target, tr("Reload ideas", "Загрузить идеи заново"), "", () =>
        change(),
      );
    }
  }
  await change();
}
function review() {
  open("Обзор семьи");
  choice(
    body,
    tr("What changed", "Что изменилось"),
    tr("Since last review", "С прошлого просмотра"),
    () => history("recent"),
  );
  const opts = { people: state.who, variant: state.variant };
  const plans = state.plans.filter((p) => p.proposedBy);
  if (plans.length) {
    el(body, "hint", tr("Proposals", "Предложения"));
    for (const p of plans)
      choice(
        body,
        p.name,
        period(p) + " · " + p.proposer,
        () => visit(p, p.a),
        p,
      );
  }
  const overlaps = collisions(year, state.plans, opts.variant, opts.people);
  el(
    body,
    "hint",
    tr("Possible conflicts", "Возможные пересечения") + " · " + overlaps.length,
  );
  for (const { p, q, d } of overlaps)
    choice(body, p.name + " / " + q.name, dayLabel(d), () => visit(p, d), p);
  el(
    body,
    "hint",
    tr(
      "Long weekends · confirmed days off",
      "Длинные выходные · подтверждённые праздники",
    ),
  );
  const breaks = longWeekends(year, state.plans, state.who);
  for (const w of breaks)
    choice(
      body,
      fmt(w.a) + " — " + fmt(w.b),
      w.b -
        w.a +
        1 +
        " дн." +
        (w.busy ? tr(" · Has plans", " · Есть планы") : ""),
      () => focusDay(w.a),
    );
  if (!breaks.length)
    el(body, "hint", tr("No long weekends found", "Длинных выходных пока нет"));
  choice(
    body,
    tr("Pin upcoming plans", "Ближайшие планы на экране"),
    localStorage.getItem(pref("widget")) === "on"
      ? tr("Hide widget", "Скрыть виджет")
      : tr("Show widget", "Показать виджет"),
    () => {
      localStorage.setItem(
        pref("widget"),
        localStorage.getItem(pref("widget")) === "on" ? "off" : "on",
      );
      panel.close();
      widget();
    },
  );
  choice(
    body,
    tr("Notifications", "Уведомления"),
    globalThis.planimo?.reminders
      ? tr("Reminders and daily digests", "Напоминания и сводки")
      : tr("While Hourzo is open", "Пока Hourzo открыт"),
    notifications,
  );
  choice(
    body,
    tr("Device & data", "Устройство и данные"),
    tr("Backups and diagnostics", "Копии и диагностика"),
    diagnostics,
  );
}
function notifications() {
  open(tr("Notifications", "Уведомления"));
  const key = pref("alerts");
  const client = globalThis.planimo?.reminders;
  if (client?.supported) return notificationSettings(body, client, tr, key);
  if (client) el(body, "hint", tr(
    "Background notifications are unavailable here. On iPhone, add Hourzo to your Home Screen and open it from there.",
    "Фоновые уведомления здесь недоступны. На iPhone добавьте Hourzo на экран «Домой» и откройте оттуда.",
  ));
  const active = localStorage.getItem(key) === "on";
  el(
    body,
    "hint",
    tr(
      "Generic reminders for tomorrow and updates, with no names or event details. Keep the calendar open.",
      "Напоминания о завтрашних планах и изменениях без имён и названий. Оставь календарь открытым.",
    ),
  );
  if (!("Notification" in window))
    return el(
      body,
      "hint",
      tr("Unavailable in this browser", "Браузер не поддерживает уведомления"),
    );
  choice(
    body,
    active ? tr("Turn off", "Выключить") : tr("Enable", "Включить"),
    "",
    async () => {
      if (!active && (await Notification.requestPermission()) !== "granted")
        return el(
          body,
          "hint",
          tr("Permission required", "Нужно разрешение в браузере"),
        );
      localStorage.setItem(key, active ? "off" : "on");
      panel.close();
      remind();
    },
  );
}
async function notify(message) {
  if (
    localStorage.getItem(pref("alerts")) !== "on" ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  )
    return false;
  const options = { body: message, tag: "calendar" };
  try {
    if (globalThis.planimo && "serviceWorker" in navigator) {
      await navigator.serviceWorker.register("/app.js", { type: "module" });
      const worker = await navigator.serviceWorker.ready;
      await worker.showNotification("Hourzo", options);
    } else new Notification("Hourzo", options);
    return true;
  } catch {
    errors++;
    return false;
  }
}
async function remind() {
  if (
    localStorage.getItem(pref("alerts")) !== "on" ||
    year !== now.getFullYear() ||
    !state.plans.length
  )
    return;
  const d = baseDay(),
    key = pref("reminded");
  if (localStorage.getItem(key) === iso(d)) return;
  if (
    schedule(year, state.plans, { variant: state.variant }).has(d + 1) &&
    (await notify(tr("You have plans tomorrow", "На завтра есть планы")))
  )
    localStorage.setItem(key, iso(d));
}
async function diagnostics() {
  open(tr("Device & data", "Устройство и данные"));
  el(
    body,
    "hint",
    tr(
      "Local diagnostics only. No event details or error messages are sent.",
      "Диагностика на устройстве. События и тексты ошибок никуда не отправляются.",
    ),
  );
  el(
    body,
    "hint",
    [
      navigator.onLine ? tr("Online", "В сети") : tr("Offline", "Нет сети"),
      "v" + revision,
      tr("Errors", "Ошибки") + " · " + errors,
    ].join(" · "),
  );
  if (!globalThis.planimo?.snapshots) return;
  const box = el(body, "results");
  try {
    const copies = await globalThis.planimo.snapshots();
    el(
      box,
      "hint",
      tr(
        "Encrypted copies on this browser · last three revisions. Choose one to check and recover missing plans for this year.",
        "Зашифрованные копии в этом браузере · три последние версии. Выбери копию, чтобы проверить и вернуть недостающие планы за этот год.",
      ),
    );
    for (const copy of copies)
      choice(
        box,
        new Date(copy.at).toLocaleString(),
        "v" + copy.revision,
        async () => {
          try {
            const plans = await copy.read(year);
            const missing = plans.filter(
              (p) => !state.plans.some((q) => q.id === p.id),
            );
            el(
              box,
              "hint",
              tr(
                "Verified · missing plans ",
                "Проверено · отсутствующих планов ",
              ) + missing.length,
            );
            if (!globalThis.planimo.viewer)
              for (const p of missing)
                choice(
                  box,
                  p.name,
                  period(p),
                  () => {
                    if (
                      !state.plans.some((q) => p.id === q.id) &&
                      confirm(tr("Restore plan?", "Вернуть план?"))
                    ) {
                      panel.close();
                      commit([...state.plans, p]);
                    }
                  },
                  p,
                );
          } catch {
            el(
              box,
              "hint",
              tr("Could not verify backup", "Не удалось проверить копию"),
            );
          }
        },
      );
  } catch {
    el(box, "hint", tr("Copies unavailable", "Копии недоступны"));
  }
}
function widget() {
  const box = $("#nextPlans");
  box.replaceChildren();
  box.hidden = localStorage.getItem(pref("widget")) !== "on" || failed;
  if (box.hidden) return;
  const days = schedule(year, state.plans, {
    people: state.who,
    variant: state.variant,
  });
  const seen = new Set();
  for (let d = baseDay(); d < D(12) && seen.size < 3; d++) {
    for (const { p, tentative } of days.get(d) || []) {
      if (!visible(p) || seen.has(p)) continue;
      seen.add(p);
      const card = action(box, "", () => visit(p, d));
      card.style.setProperty("--stripe", eventColors(p)[2]);
      el(card, "", dayLabel(d), "small");
      el(card, "", describe(p, tentative, d)[0], "strong");
      if (seen.size === 3) break;
    }
  }
  if (!seen.size)
    el(box, "hint", tr("No upcoming events", "Ближайших событий нет"));
}
let errors = 0;
function enhancements() {
  $("#quickText").onclick = () => quick();
  $("#bin").onclick = () => history("bin");
  $("#review").onclick = review;
  if (globalThis.planimo?.reminders) {
    const alerts = action($("#options"), tr("Notifications", "Уведомления"), notifications);
    alerts.id = "alertSettings";
    $("#review").before(alerts);
    const client=globalThis.planimo.reminders;
    const launchBrief=launch=>{
      open(launch?tr("Reminder","Напоминание"):tr("Daily digest","Сводка дня"));
      showBrief(body,client,tr,launch,date=>{
        panel.close();
        globalThis.planimo.openPlanner?.(date);
      });
    };
    if(client.brief){
      const daily=action($("#options"),tr("Daily digest","Сводка дня"),()=>launchBrief());
      daily.id="dailyBrief";
      alerts.before(daily);
      function fromNotification(){
        const launch=/^#reminder=([a-f0-9]{32})(?:\.([a-f0-9]{32}))?$/.exec(location.hash);
        if (!launch) return;
        window.history.replaceState(null,"",location.pathname+location.search);
        launchBrief(launch);
      }
      addEventListener("hourzo-day-ready",fromNotification,{once:true});
      addEventListener("hashchange",fromNotification);
    }
  }
  if (globalThis.planimo?.ideas) {
    $("#ideas").hidden = false;
    $("#ideas").onclick = ideas;
  }
  let theme = localStorage.getItem("hourzo.theme") || "auto";
  function apply() {
    document.documentElement.dataset.theme = theme;
    $("#appearance").textContent =
      tr("Theme · ", "Тема · ") +
      {
        auto: tr("System", "Системная"),
        dark: tr("Dark", "Тёмная"),
        light: tr("Light", "Светлая"),
      }[theme];
  }
  apply();
  $("#appearance").onclick = () => {
    theme = { auto: "dark", dark: "light", light: "auto" }[theme];
    localStorage.setItem("hourzo.theme", theme);
    apply();
  };
  $("#fullscreen").onclick = async () => {
    $("#options").hidden = true;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.fullscreenEnabled)
        await document.documentElement.requestFullscreen();
      else document.body.classList.toggle("widePoster");
    } catch {
      document.body.classList.toggle("widePoster");
    }
  };
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.body.classList.remove("widePoster");
    if (
      e.key.toLowerCase() === "n" &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !panel.open &&
      $("form").hidden &&
      !globalThis.planimo?.viewer &&
      e.target === document.body
    ) {
      e.preventDefault();
      quick();
    }
  });
  for (const key of ["error", "unhandledrejection", "hourzo-backup-error"])
    addEventListener(key, () => errors++);
  addEventListener("hourzo-updated", () => {
    notify(
      tr("Your family calendar changed", "В семейном календаре есть изменения"),
    );
    $("#review").classList.add("unread");
  });
  $("#review").addEventListener("click", () =>
    $("#review").classList.remove("unread"),
  );
  setInterval(remind, 60000);
  setTimeout(remind, 4000);
  addEventListener("hourzo-painted", widget);
  addEventListener(
    "hourzo-ready",
    () => {
      const mode = new URLSearchParams(location.search).get("open");
      if (mode === "upcoming") upcoming();
      if (mode === "quick" && !globalThis.planimo?.viewer) quick();
    },
    { once: true },
  );
  const grid = $("#mobileMonth");
  let distance = 0;
  grid.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 2)
        distance = Math.hypot(
          e.touches[1].clientX - e.touches[0].clientX,
          e.touches[1].clientY - e.touches[0].clientY,
        );
    },
    { passive: true },
  );
  grid.addEventListener(
    "touchmove",
    (e) => {
      if (!distance || e.touches.length !== 2) return;
      const delta =
        Math.hypot(
          e.touches[1].clientX - e.touches[0].clientX,
          e.touches[1].clientY - e.touches[0].clientY,
        ) - distance;
      if (Math.abs(delta) > 34) {
        grid.classList.toggle("expanded", delta > 0);
        distance = 0;
      }
    },
    { passive: true },
  );
  let start;
  grid.addEventListener(
    "touchstart",
    (e) => {
      start = e.touches.length === 1 ? e.touches[0] : null;
    },
    { passive: true },
  );
  grid.addEventListener("touchcancel", () => (start = null));
  grid.addEventListener(
    "touchend",
    (e) => {
      if (!start || e.touches.length) return;
      const dx = e.changedTouches[0].clientX - start.clientX,
        dy = e.changedTouches[0].clientY - start.clientY;
      start = null;
      if (Math.abs(dx) > 55 && Math.abs(dx) > 2 * Math.abs(dy)) {
        const m = state.start - Math.sign(dx);
        if (m >= 0 && m < 12) jump(m);
      }
    },
    { passive: true },
  );
}
