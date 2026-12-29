import {
  monthAt,
  pendingForDay,
  monday,
  monthKey,
  weekKey,
  shiftDate as shift,
} from "./planner-period.js";
import { routineDates } from "./routines.js";
import { day, weekDay } from "../../shared/dates.js";
import { birthdayLabel, topic, forPeople } from "../../shared/events.js";
import { blocks } from "../../shared/planning.js";

// Work from the actual scheduled days so skipped dates and changes of
// certainty break a bar. Weekly occurrences remain separate appointments.
export function weekSpans(days) {
  const last = new Map(), spans = [];
  for (const [index, d] of days.entries()) {
    for (const entry of d.plans) {
      const { p, tentative } = entry;
      if (p.weekdays?.length || p.a === p.b) continue;
      const key = p.id ?? p;
      let span = last.get(key);
      if (!span || span.end !== index - 1 || span.tentative !== tentative) {
        span = { start: index, end: index, tentative, entries: [] };
        last.set(key, span);
      } else {
        if (span.entries.length === 1) spans.push(span);
        span.end = index;
      }
      span.entries.push(entry);
    }
  }
  return spans.sort((a, b) => a.start - b.start || b.end - a.end);
}

// Week slots belong to their Monday, including weeks shared by two months.
// Keep all references to the original tasks. Projected repeats are read-only.
export function planningPeriod({
  date,
  month,
  items,
  events,
  today,
  assigned = [],
}) {
  const start = month ? monthAt(date) : monday(date);
  const until = month ? monthAt(date, 1) : shift(start, 7);
  const slot = month ? monthKey(date) : weekKey(date);
  const days = new Map(),
    weeks = new Map(),
    groups = new Map();
  for (let d = start; d < until; d = shift(d, 1)) {
    const plans = events(d);
    const value = {
      date: d,
      plans,
      tasks: [],
      repeats: [],
      deadlines: [],
      assigned: [],
    };
    days.set(d, value);
    const key = weekKey(d);
    if (!weeks.has(key)) weeks.set(key, { slot: key, days: [] });
    weeks.get(key).days.push(value);
  }
  for (const item of items) {
    if (item.type === "project" && !item.archived)
      days.get(item.deadline)?.deadlines.push(item);
    if (item.type !== "task") continue;
    if (!groups.has(item.slot)) groups.set(item.slot, []);
    groups.get(item.slot).push(item);
    days.get(item.slot)?.tasks.push(item);
    if (item.done) continue;
    if (item.due !== item.slot) days.get(item.due)?.deadlines.push(item);
    if (item.routine)
      for (const d of routineDates(item, start, shift(until, -1)))
        if (d !== item.slot) days.get(d)?.repeats.push(item);
  }
  for (const item of assigned) days.get(item.slot)?.assigned.push(item);
  for (const d of days.values()) {
    const busy = d.plans.map(({ p }) => p).filter(blocks);
    const tasks = [...d.tasks, ...d.assigned, ...d.repeats].filter(
      (i) => !i.done,
    );
    d.load = busy.length + tasks.length;
    const timed = [...busy, ...tasks].filter((i) => i.time);
    d.clash = timed.some((p, i) =>
      timed.some(
        (q, j) =>
          j > i &&
          p.time === q.time &&
          (p.timeZone || "") === (q.timeZone || "") &&
          forPeople(p, q.people || []),
      ),
    );
  }
  const group = (key) => groups.get(key) || [];
  const related = month
    ? [...weeks.keys()]
    : [...new Set([...days.keys()].map(monthKey))];
  const visible = new Set([
    slot,
    ...related,
    ...days.keys(),
    "inbox",
    "later",
    "",
    undefined,
  ]);
  const pending = pendingForDay(items, today, shift).filter(
    (i) => !visible.has(i.slot),
  );
  return {
    slot,
    start,
    until,
    days: [...days.values()],
    weeks: [...weeks.values()],
    group,
    related,
    pending,
  };
}

export function planBoard(parent, period, ui) {
  const {
    month,
    today,
    lang,
    t,
    add,
    button,
    roundAction,
    dateText,
    label,
    row,
    drop,
    focus,
    create,
    move,
    panel,
    openDay,
    openWeek,
    received,
    byTime,
  } = ui;
  const { slot, days, group, related, pending, weeks } = period;
  const short = (d) => dateText(d, { day: "numeric", month: "short" });
  const full = (d) =>
    dateText(d, { weekday: "long", day: "numeric", month: "long" });
  const range = (w) => {
    const a = w.slice(1),
      b = shift(a, 6);
    return (
      (monthKey(a) === monthKey(b) ? +a.slice(-2) : short(a)) + "–" + short(b)
    );
  };
  const periodLabel = (key) => (key.startsWith("w") ? range(key) : label(key));
  function choose(item) {
    const sheet = panel(t("Запланировать", "Schedule"));
    add(sheet, "div", item.title, "planSubject");
    if (item.due)
      add(
        sheet,
        "small",
        t("Срок до ", "Due by ") +
          dateText(item.due, {
            day: "numeric",
            month: "long",
            year: "numeric",
          }),
        "planDue",
      );
    const pick = (key) => {
      sheet.close();
      move(item, key);
    };
    const option = (container, text, key) => {
      const b = button(container, text, () => pick(key));
      b.disabled = item.slot === key;
      return b;
    };
    const targets = add(sheet, "div", null, "planTargets");
    if (!month) add(targets, "strong", range(slot), "planTargetRange");
    for (const week of weeks) {
      if (month)
        option(
          targets,
          t("На неделю · ", "For week · ") + range(week.slot),
          week.slot,
        ).className = "planTargetWeek";
      const grid = add(targets, "div", null, "planTargetDays");
      for (const d of week.days) {
        const b = option(grid, "", d.date);
        b.style.gridColumn = String(weekDay(2000, day(2000, d.date)));
        b.setAttribute(
          "aria-label",
          full(d.date) + " · " + t("Занято", "Scheduled") + " " + d.load,
        );
        add(b, "small", dateText(d.date, { weekday: "short" }));
        add(b, "span", d.date.slice(-2).replace(/^0/, ""));
        markers(b, d);
      }
    }
    for (const key of [slot, ...(month ? [] : related), "inbox"]) {
      if (item.slot !== key)
        option(
          sheet,
          key === "inbox"
            ? label(key)
            : (key.startsWith("w")
                ? t("На неделю · ", "For week · ")
                : t("На месяц · ", "For month · ")) + periodLabel(key),
          key,
        );
    }
  }
  function markers(parent, d) {
    const dots = add(parent, "span", null, "planDots");
    if (d.clash) dots.classList.add("clash");
    for (let i = 0; i < Math.min(3, d.load); i++) add(dots, "i");
    if (d.deadlines.length) add(dots, "i", null, "due");
  }
  const layout = add(parent, "div", null, "planLayout");
  const board = add(
    layout,
    "div",
    null,
    month ? "planBoard planMonth" : "planBoard planWeek",
  );
  const overview = add(board, "div", null, "planOverview");
  const goals = add(overview, "div", null, "planGoals");
  const title = add(
    goals,
    "h2",
    month ? t("Цель месяца", "Monthly goal") : t("Цель недели", "Weekly goal"),
  );

  ui.glyph(title, "flag");
  const goal = focus(
    goals,
    slot,
    t("Что хочется успеть?", "What would you like to do?"),
  );
  goal.setAttribute("aria-label", title.textContent);
  roundAction(title, "pencil", t("Изменить цель", "Edit goal"), () =>
    goal.focus(),
  );

  // Choose directly on the board when there is room to show the full calendar.
  // On small screens, keep the entire date picker within reach in a sheet.
  let selection;
  function clearSelection(restore = false) {
    if (!selection) return;
    const { trigger, prompt } = selection;
    selection = null;
    prompt.remove();
    trigger.removeAttribute("aria-pressed");
    layout.classList.remove("choosing");
    for (const el of board.querySelectorAll(".planWeekLink")) {
      el.title = el.dataset.openLabel;
      el.setAttribute("aria-label", el.title);
    }
    for (const el of board.querySelectorAll("[data-plan-inert]")) {
      el.inert = false;
      delete el.dataset.planInert;
    }
    if (restore) trigger.focus({ preventScroll: true });
  }
  function schedule(item, trigger) {
    const same = selection?.item === item;
    clearSelection();
    if (same) return;
    if (layout.clientWidth <= 720) return choose(item);
    const prompt = add(layout, "div", null, "planPrompt");
    board.before(prompt);
    selection = { item, trigger, prompt };
    trigger.setAttribute("aria-pressed", "true");
    layout.classList.add("choosing");
    for (const [idx, el] of board.querySelectorAll(".planWeekLink").entries()) {
      el.title = t("На неделю · ", "For week · ") + range(weeks[idx].slot);
      el.setAttribute("aria-label", el.title);
    }
    const hint = add(
      prompt,
      "div",
      month
        ? t(
            "Выберите неделю или день в календаре",
            "Choose a week or day on the calendar",
          )
        : t("Выберите день в календаре", "Choose a day on the calendar"),
    );
    hint.prepend(item.title + " · ");
    hint.setAttribute("role", "status");
    if (item.slot !== slot)
      button(
        prompt,
        month
          ? t("В план месяца", "Monthly list")
          : t("В план недели", "Weekly list"),
        () => move(item, slot),
      );
    if (month && item.slot !== "inbox")
      button(prompt, t("Во входящие", "Move to inbox"), () =>
        move(item, "inbox"),
      );
    if (!month)
      button(prompt, t("Другие варианты", "More options"), () => {
        clearSelection(true);
        choose(item);
      });
    const cancel = button(prompt, t("Отмена", "Cancel"), () =>
      clearSelection(true),
    );
    for (const el of board.querySelectorAll(
      ".planDay > :not(.planDayLink):not([inert]), .planEntries:not([inert]), .planSpans, .planDateHead > .plus, .planWeekAdd",
    )) {
      el.inert = true;
      el.dataset.planInert = "";
    }
    prompt.querySelector("button").focus({ preventScroll: true });
    // Let Tab reach the alternative actions, then skip unrelated tasks.
    cancel.onkeydown = (event) => {
      if (event.key !== "Tab" || event.shiftKey) return;
      event.preventDefault();
      board.querySelector(".planWeekLink, .planDayLink")?.focus();
    };
    prompt.scrollIntoView({ block: "nearest" });
  }
  function target(key, open) {
    if (!selection) return open();
    const { item } = selection;
    clearSelection(true);
    move(item, key);
  }
  layout.addEventListener("keydown", (event) => {
    if (selection && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      clearSelection(true);
    }
  });
  layout.addEventListener("click", (event) => {
    if (!event.target.closest(".planPrompt,.planMove")) clearSelection();
  });
  layout.addEventListener("dragstart", (event) => {
    clearSelection();
    if (month && event.target.closest(".feedTask"))
      layout.classList.add("draggingTask");
  });
  layout.addEventListener("dragend", () =>
    layout.classList.remove("draggingTask"),
  );

  function taskList(parent, items, caption = t("Когда?", "When?")) {
    for (const item of [...items].sort(byTime)) {
      row(parent, item, { pick: caption ? schedule : choose, caption });
    }
  }

  periodWindow(overview, slot);
  const other = add(overview, "div", null, "planOtherLists");
  const sources = add(other, "div", null, "planSources");
  const sourceKey = month ? "monthSources" : "weekSources";
  sources.hidden = !ui.expanded.has(sourceKey);
  function fold(key, name, items, icon) {
    const list = items.filter((i) => (key === "done" ? i.done : !i.done));
    if (!list.length) return;
    const box = add(sources, "details", null, "planFold");
    box.open = ui.expanded.has(key);
    box.ontoggle = () => {
      if (!box.isConnected) return;
      if (box.open) {
        ui.expanded.add(key);
        if (!box.querySelector(".feedTask")) taskList(box, list);
      } else ui.expanded.delete(key);
    };
    const summary = add(box, "summary", name);
    ui.glyph(summary, icon);
    add(summary, "span", list.length);
    if (key === "inbox" || key === "later" || related.includes(key))
      drop(box, key);
    if (box.open) taskList(box, list);
  }
  if (!month) {
    for (const key of related) fold(key, when(key), group(key), "calendar");
  }
  fold("pending", t("Незавершённые", "Unfinished"), pending, "clock");
  fold("inbox", label("inbox"), group("inbox"), "inbox");
  fold(
    "undated",
    t("Без даты", "Unscheduled"),
    [...group(""), ...group(undefined)],
    "taskList",
  );
  fold("later", label("later"), group("later"), "folder");

  fold(
    "done",
    t("Выполненные", "Completed"),
    [slot, ...(month ? [...related, ...days.map((d) => d.date)] : [])].flatMap(
      group,
    ),
    "completed",
  );
  if (sources.childElementCount) {
    const toggle = button(other, t("Другие задачи", "Other tasks"), () => {
      sources.hidden = !sources.hidden;
      if (sources.hidden) ui.expanded.delete(sourceKey);
      else ui.expanded.add(sourceKey);
      toggle.setAttribute("aria-expanded", String(!sources.hidden));
    });
    toggle.className = "planOther";
    other.prepend(toggle);
    toggle.setAttribute("aria-expanded", String(!sources.hidden));
    toggle.title = toggle.textContent;
    toggle.setAttribute("aria-label", toggle.title);
    ui.glyph(add(toggle, "i"), "chevronDown");
  }
  // The trigger always says where this task will appear. Dates are optional.
  function when(key) {
    if (key.startsWith("m")) {
      const first = key.slice(1) + "-01";
      return t(
        "В течение " + dateText(first).replace(/^1\s+/, ""),
        "Anytime in " + dateText(first, { month: "long" }),
      );
    }
    if (key.startsWith("w")) {
      const a = key.slice(1),
        b = shift(a, 6);
      return t(
        "С " +
          (monthKey(a) === monthKey(b) ? Number(a.slice(-2)) : short(a)) +
          " по " +
          dateText(b),
        "Week of " + dateText(a),
      );
    }
    return dateText(key, {
      day: "numeric",
      month: "long",
      ...(key.slice(0, 4) !== period.start.slice(0, 4)
        ? { year: "numeric" }
        : { weekday: "short" }),
    });
  }
  function compose(initial) {
    clearSelection();
    const sheet = panel(t("Новая задача", "New task"));
    sheet.classList.add("planComposer");
    const form = add(sheet, "form", null, "planEntry");
    const input = add(form, "textarea", null, "message");
    input.rows = 1;
    input.placeholder = t("Что нужно сделать?", "What needs doing?");
    input.setAttribute("aria-label", t("Название задачи", "Task name"));
    const actions = add(form, "div", null, "planSubmit");
    const trigger = button(actions, "", () => toggle(picker.hidden));
    trigger.className = "planWhen";
    const caption = add(trigger, "span");
    ui.glyph(add(trigger, "i"), "chevronDown");
    const picker = add(actions, "div", null, "planPicker");
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-label", t("Когда выполнить", "When to do it"));
    const save = add(actions, "button", t("Добавить", "Add"), "primary");
    save.disabled = true;
    let manual = initial,
      chosen = initial,
      inferred;
    function display(key) {
      chosen = key;
      caption.textContent = when(key);
      for (const b of picker.querySelectorAll("button"))
        b.setAttribute("aria-pressed", String(b.dataset.slot === key));
    }
    function toggle(open) {
      trigger.setAttribute("aria-expanded", String(open));
      picker.hidden = !open;
      if (!open) return;
      if (!picker.childElementCount) {
        const option = (parent, key, text) => {
          const b = button(parent, text, () => {
            manual = key;
            display(key);
            toggle(false);
            (save.disabled ? input : trigger).focus({ preventScroll: true });
          });
          b.dataset.slot = key;
          return b;
        };
        for (const key of month ? [slot] : related)
          option(picker, key, when(key));
        const grid = add(picker, "div", null, "planPickerGrid");
        add(grid, "span", t("Неделя", "Week"));
        for (let i = 0; i < 7; i++)
          add(
            grid,
            "span",
            dateText(shift(weeks[0].slot.slice(1), i), { weekday: "short" }),
          );
        for (const w of weeks) {
          const a = w.slot.slice(1),
            b = shift(a, 6);
          const span =
            monthKey(a) === monthKey(b)
              ? Number(a.slice(-2)) + "–" + Number(b.slice(-2))
              : t("с ", "From ") + short(a);
          const week = option(grid, w.slot, span);
          week.setAttribute("aria-label", when(w.slot));
          week.title = when(w.slot);
          for (const d of w.days) {
            const dayButton = option(grid, d.date, +d.date.slice(-2));
            dayButton.style.gridColumn = String(
              1 + weekDay(2000, day(2000, d.date)),
            );
            dayButton.setAttribute("aria-label", full(d.date));
            if (d.date === today)
              dayButton.setAttribute("aria-current", "date");
          }
        }
      }
      display(chosen);
    }
    display(initial);
    toggle(false);
    sheet.addEventListener("cancel", (event) => {
      if (picker.hidden) return;
      event.preventDefault();
      toggle(false);
      trigger.focus();
    });
    input.onfocus = () => toggle(false);
    input.oninput = () => {
      input.style.height = "auto";
      input.style.height = input.scrollHeight + "px";
      save.disabled = !input.value.trim();
      const date = ui.readDate(input.value);
      if (date !== inferred) display(date || manual);
      inferred = date;
    };
    input.onkeydown = (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      const value = input.value.trim().replace(/\s*\n+\s*/g, " ");
      if (!value) return;
      sheet.close();
      create(value, chosen);
    };
    input.focus();
  }
  function addTaskButton(parent, key, title) {
    return roundAction(parent, "plus", title, () => compose(key));
  }
  const newTask = button(ui.tools, t("Задача", "Task"), () => compose(slot));
  newTask.className = "planNew";
  newTask.setAttribute("aria-label", t("Добавить задачу", "Add task"));
  ui.glyph(newTask, "plus");
  function eventLine(entry, date, span = false) {
    const { p, tentative } = entry;
    const year = +date.slice(0, 4);
    const birthday = topic(p) === 6 ? birthdayLabel(p, year, lang) + " · " : "";
    return {
      entry,
      title: (tentative ? "≈ " : "") + birthday + p.name,
      time: [p.time, p.timeZone].filter(Boolean).join(" "),
      people: p.people,
      kind: "event",
      tentative,
      color: (span || tentative) && globalThis.planimo?.eventColor?.(p, year),
    };
  }
  function lines(d) {
    const rows = d.plans.map(entry => eventLine(entry, d.date));
    for (const i of d.deadlines)
      rows.push({ title: t("Срок · ", "Due · ") + i.title, kind: "deadline" });
    for (const i of d.repeats)
      rows.push({
        title: i.title,
        time: i.time,
        kind: "repeat",
        people: i.people,
      });
    if (month)
      for (const i of [...d.tasks, ...d.assigned]
        .filter((i) => !i.done)
        .sort(byTime))
        rows.push({
          title: i.title,
          time: i.time,
          kind: "job",
          task: d.tasks.includes(i) ? i : null,
        });
    return rows;
  }
  function line(parent, info, open) {
    const el = open ? button(parent, "", open) : add(parent, "span");
    el.className = "planLine " + info.kind;
    if (info.tentative) el.classList.add("tentative");
    if (info.color) el.style.setProperty("--event-color", info.color);
    if (info.time && !month) add(el, "time", info.time);
    add(el, "span", info.title);
    if (!month && info.people?.length) add(el, "small", info.people.join(", "));
    if (info.kind === "repeat" && !month) ui.glyph(el, "repeat");
    el.title = [
      info.time, info.title, info.tentative && t("Под вопросом", "Tentative"),
      info.people?.join(", "),
    ]
      .filter(Boolean)
      .join(" · ");
    return el;
  }
  function drawSpans(strip, days) {
    const spans = weekSpans(days);
    const covered = new Set();
    if (!spans.length) return covered;
    const tracks = add(strip, "div", null, "planSpans");
    for (const { start, end, entries } of spans) {
      for (const entry of entries) covered.add(entry);
      const first = days[start].date, last = days[end].date;
      const info = eventLine(entries[0], first, true);
      const column = weekDay(2000, day(2000, first));
      const bar = line(tracks, info, (event) => {
        if (!event.detail) return openWeek(first);
        const { left, width } = tracks.getBoundingClientRect();
        const clicked = Math.floor(7 * (event.clientX - left) / width) + 1;
        openWeek(days[Math.max(start, Math.min(end, start + clicked - column))].date);
      });
      bar.style.gridColumn = column + " / span " + entries.length;
      bar.title += " · " + short(first) + " – " + short(last);
      bar.setAttribute("aria-label", bar.title);
    }
    return covered;
  }
  function mark(cell, d) {
    drop(cell, d.date);
    cell.dataset.planDate = d.date;
    if (d.date === today) cell.setAttribute("aria-current", "date");
    if (d.clash) cell.classList.add("clash");
  }
  // A period is a single window for completion. Keep it outside the day
  // cells so it never reserves a day or contributes to daily load.
  function periodWindow(parent, key) {
    const items = group(key)
      .filter((i) => !i.done)
      .sort(byTime);
    if (!items.length && key !== slot) return;
    const band = add(parent, "div", null, "planWindow");
    band.dataset.planPeriod = key;
    const heading = key.startsWith("m")
      ? t("В течение месяца", "Anytime this month")
      : t("В течение недели", "Anytime this week");
    band.setAttribute("role", "group");
    band.setAttribute("aria-label", heading + " · " + periodLabel(key));
    if (key === slot) {
      band.classList.add("planPool");
      drop(band, key);
      const top = add(band, "div", null, "planWeekHead");
      add(top, "h2", heading, "windowHeading");
      addTaskButton(
        top,
        key,
        t("Добавить задачу · ", "Add task · ") + periodLabel(key),
      );
      if (!items.length)
        button(band, t("Добавить без даты", "Add without a date"), () =>
          compose(key),
        ).className = "planEmpty";
    }
    for (const item of items) {
      const task = add(band, "div", null, "windowTask");
      row(task, item, { pick: schedule });
    }
  }
  // Keep the calendar stable when the user opens lists or adds undated tasks.
  const calendar = add(board, "div", null, month ? "planGrid" : "planAgenda");
  if (month) {
    const head = add(calendar, "div", null, "planWeekdays");
    for (let i = 0; i < 7; i++)
      add(
        head,
        "span",
        dateText(shift(monday(days[0].date), i), { weekday: "short" }),
      );
    for (const w of weeks) {
      const strip = add(calendar, "div", null, "planMonthRow");
      const covered = drawSpans(strip, w.days);
      const column = add(strip, "div", null, "planWeekColumn");
      const weekHead = add(column, "div", null, "planWeekHead");
      const week = button(weekHead, t("Неделя ", "Week ") + range(w.slot), () =>
        target(w.slot, () => openWeek(w.days[0].date)),
      );
      week.setAttribute(
        "aria-label",
        t("Открыть неделю · ", "Open week · ") + range(w.slot),
      );
      week.className = "planWeekLink";
      if (w.slot === weekKey(today)) week.setAttribute("aria-current", "true");
      week.title = week.getAttribute("aria-label");
      week.dataset.openLabel = week.title;
      drop(column, w.slot);
      addTaskButton(
        weekHead,
        w.slot,
        t("Добавить на неделю · ", "Add for week · ") + range(w.slot),
      ).classList.add("planWeekAdd");
      for (const d of w.days) {
        const cell = add(strip, "div", null, "planCell");
        const dateHead = add(cell, "div", null, "planDateHead");
        const link = button(dateHead, "", () =>
          target(d.date, () => openWeek(d.date)),
        );
        link.className = "planDateLink";
        mark(cell, d);
        cell.style.setProperty("--weekday", weekDay(2000, day(2000, d.date)));
        const list = lines(d);
        link.setAttribute(
          "aria-label",
          [full(d.date), ...list.map((i) => i.title)].join(" · "),
        );
        if (list.length)
          link.title = list
            .map((i) => [i.time, i.title].filter(Boolean).join(" "))
            .join("\n");
        add(link, "span", +d.date.slice(-2), "planNumber");
        markers(link, d);
        addTaskButton(
          dateHead,
          d.date,
          t("Добавить задачу · ", "Add task · ") + short(d.date),
        );
        cell.onclick = (event) => {
          if (selection || event.target.closest("button,.feedTask")) return;
          compose(d.date);
        };
        const daily = list.filter(info => !covered.has(info.entry));
        if (!daily.length) continue;
        const entries = add(cell, "div", null, "planEntries");
        entries.dataset.label = dateText(d.date, { weekday: "short", day: "numeric" });
        for (const info of daily) {
          if (info.task) row(entries, info.task, { pick: choose });
          else line(entries, info, () => openWeek(d.date));
        }
      }
      periodWindow(column, w.slot);
    }
    return;
  }
  const head = add(calendar, "div", null, "planAgendaHead");
  add(head, "span", t("День", "Day"));
  add(head, "span", t("События", "Events"));
  add(head, "span", t("Задачи", "Tasks"));
  for (const d of days) {
    const cell = add(calendar, "div", null, "planDay");
    mark(cell, d);
    const date = button(
      cell,
      "",
      () => target(d.date, () => openDay(d.date)),
      full(d.date),
    );
    date.className = "planDayLink";
    add(date, "span", +d.date.slice(-2), "planNumber");
    add(date, "span", dateText(d.date, { weekday: "short" }));
    const plans = add(cell, "div", null, "planEvents");
    for (const info of lines(d)) line(plans, info);
    if (d.clash)
      add(
        plans,
        "small",
        t("Совпадает время", "Same start time"),
        "planWarning",
      );
    const agenda = add(cell, "div", null, "planJobs");
    agenda.onclick = (event) => {
      if (event.target === agenda && !selection) compose(d.date);
    };
    taskList(agenda, d.tasks, null);
    received(agenda, d.date);
    if (!plans.childElementCount && !agenda.childElementCount)
      add(plans, "span", t("Нет планов", "No plans"), "planEmpty");
    addTaskButton(
      cell,
      d.date,
      t("Добавить задачу · ", "Add task · ") + short(d.date),
    );
  }
}

export const planningStyles = `
[role=region].daily .quickBar.homeBar>button.homePlan{width:auto;font:540 16px/22px var(--ui);color:var(--ink);padding:0 6px;margin-right:auto}
[role=region].daily .quickBar.homeBar>button.homeProjects{margin-right:0}
[role=region].planning{--plan-width:1280px;--plan-muted:color-mix(in srgb,var(--ink) 66%,var(--paper));--plan-rule:color-mix(in srgb,var(--ink) 8%,var(--paper));--plan-shade:color-mix(in srgb,var(--ink) 3.5%,var(--paper));--plan-tint:color-mix(in srgb,var(--accent) 7%,var(--paper));--plan-text:450 14px/20px var(--ui);--plan-label:600 14px/20px var(--ui)}
[role=region].planning :is(main,.quickBar){max-width:var(--plan-width);width:100%;margin:0 auto}
[role=region].planning.planner:has(.quickBar){scroll-padding-block:84px 80px}
[role=region].planning main{padding-block:0 90px}
[role=region].planning .quickBar{grid-template-columns:1fr auto auto;height:auto;align-items:center;gap:16px;padding:18px 0 12px}
[role=region].planning .quickBar .quickMenu{grid-column:3;margin:0;background:none}
.planNav.periodBar{gap:3px;margin:0}
.planNav.periodBar h2{flex:none;font:670 30px/38px var(--ui);letter-spacing:-.04em;margin:0 14px 0 0}
.planNav .today,.planner .planOther{color:var(--plan-muted);font:510 14px/20px var(--ui);padding:7px 10px}
[role=region].planning .planTabs{padding:2px;gap:2px;border-radius:10px}
[role=region].planning .planTabs button{padding:0 16px;min-height:32px;border-radius:8px;font:550 14px var(--ui)}
.planTools,.planTools>button,.planGoals h2{display:flex;align-items:center}
.planTools{gap:14px}
.planTools>button{gap:6px;justify-content:center;white-space:nowrap}
.planner .planTools .planNew{background:var(--ink);color:var(--paper);height:36px;padding:0 14px;border-radius:9px;font:var(--plan-label)}
.planTools .planNew:hover{filter:brightness(1.09)}
.planTools .glyph,.planGoals .glyph{width:17px;height:17px}
.planBoard{display:grid;grid-template-columns:minmax(0,1fr) clamp(280px,32%,360px);gap:clamp(26px,4cqw,56px);align-items:start;padding-top:10px}
.planOverview{grid-column:2;grid-row:1;min-width:0}
.planGrid,.planAgenda{grid-column:1;grid-row:1;min-width:0}
.planGoals{background:var(--plan-tint);border-radius:14px;padding:12px 18px 17px}
.planGoals h2,.windowHeading{gap:7px;margin:0;color:var(--ink);font:var(--plan-label)}
.planGoals h2{margin-bottom:3px;color:var(--accent);width:fit-content;min-height:30px}
.planGoals .focus{display:block;min-height:26px;max-height:132px;width:100%;margin:0;padding:0;outline:none;box-shadow:none;font:550 18px/25px var(--ui);letter-spacing:-.02em;caret-color:var(--accent)}
.planGoals .focus:placeholder-shown{font-weight:400;font-size:16px}
.planGoals .focus:focus-visible{box-shadow:0 1px var(--plan-rule)}
.planner .planGoals button{display:grid;place-items:center;width:28px;height:28px;color:var(--plan-muted);padding:0}
.planGoals button .glyph{width:15px;height:15px}
[role=region].planning :is(button,input):focus-visible{outline-color:var(--muted);outline-width:1px}
.planner dialog.planComposer[open]{width:min(440px,calc(100vw - 24px));padding:20px 22px;border:0;border-radius:18px;box-shadow:0 12px 52px #12191321}
.planner dialog.planComposer::backdrop{background:light-dark(#292c2324,#08090966);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px)}
.planner dialog.planComposer>.flowHead{position:absolute;right:12px;top:14px;min-height:0;border:none;padding:0;margin:0}
.planComposer .flowHead strong{display:none}
.planner .planComposer .planEntry{display:block;margin:0;padding:0;box-shadow:none}
.planner .planComposer .planEntry textarea.message{display:block;resize:none;box-sizing:border-box;width:calc(100% - 32px);min-height:30px;max-height:22dvh;background:none;outline:0;box-shadow:none;border:none;border-radius:0;padding:0;margin:0;color:var(--ink);caret-color:var(--ink);font:500 20px/28px var(--ui);letter-spacing:-.02em}
.planEntry .message::placeholder{color:var(--plan-muted);opacity:1}
.planSubmit{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:22px;flex-wrap:wrap}
.planner .planSubmit button{width:auto;font:500 14px/20px var(--ui);min-height:38px}
.planner .planSubmit .planWhen{display:flex;align-items:center;min-width:0;flex:0 1 auto;max-width:calc(100% - 100px);padding:5px 6px;margin-left:-6px;gap:5px;color:var(--plan-muted)}
.planWhen i{display:flex}
.planWhen[aria-expanded=true] i{transform:rotate(180deg)}
.planner .planSubmit .primary{margin-left:auto;background:var(--ink);color:var(--paper);border-radius:10px;padding:6px 15px;font-weight:550}
.planner .planSubmit .primary:hover{opacity:.9}
.planner .planSubmit .primary:disabled{color:var(--muted);background:var(--hover);cursor:default}
.planPicker{order:1;width:100%}
.planner .planPicker button{order:0;display:block;width:100%;padding:0 4px;text-align:center}
.planner .planPicker button[aria-pressed=true]{background:var(--tabs-bg);font-weight:620}
.planPickerGrid{display:grid;grid-template-columns:minmax(64px,1.7fr) repeat(7,minmax(0,1fr));align-items:center;text-align:center;gap:2px 0}
.planPickerGrid span{font:var(--plan-text);font-size:13px;color:var(--muted);text-transform:capitalize;padding-block:6px}
.planner .planPickerGrid button{padding:0;font-size:14px}
.planner .planPickerGrid button[data-slot^=w]{font-size:13px;line-height:16px;color:var(--plan-muted)}
.planner .planPickerGrid button[aria-current]{color:var(--accent);font-weight:650}
@container(max-width:450px){
 .planner dialog.planComposer[open]{padding:18px 16px 16px}
 .planner .planSubmit .primary{padding-inline:10px}
 .planner .planSubmit .planWhen{max-width:calc(100% - 92px)}
 .planner .planComposer .planEntry textarea.message{font-size:18px}
}
.planFold summary{display:flex;align-items:center;gap:10px;color:var(--ink);font:450 14px/20px var(--ui);padding:9px 0;list-style:none}
.planFold summary::-webkit-details-marker{display:none}
.planFold summary span{min-width:24px;text-align:center;margin-left:auto;font-weight:400;color:var(--muted);font-variant-numeric:tabular-nums}
.planFold summary .glyph{color:var(--muted)}
.planFold summary:hover,.planFold summary:hover .glyph{color:var(--accent)}
[role=region].planning .planSources .feedTask{gap:10px;padding:4px 0;font-size:15px}
[role=region].planning .planSources .feedTask button.planMove{display:flex;width:auto;height:30px;margin:2px 0;align-items:center;gap:5px;opacity:1;padding:0 7px;font:510 13px/18px var(--ui);white-space:nowrap;letter-spacing:-.01em}
[role=region].planning .planSources .feedTask button.planMove .glyph{width:15px;height:15px}
[role=region].planning .planSources .feedTask button.planMove:is(:hover,[aria-pressed=true]){background:var(--plan-tint);color:var(--accent)}
[role=region].planning .planLayout .feedTask .openTask:not(.filled){display:none}
[role=region].planning .planLayout .feedTask .planMove[aria-pressed=true]{background:var(--accent);color:var(--paper)}
.planPrompt{grid-column:1/-1;padding:8px 12px;margin:0 0 8px;background:var(--hover);border-radius:8px;display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap;font:480 14px/20px var(--ui)}
.planPrompt div{margin-right:auto}
.planPrompt button{font-size:13px;padding:4px 0;font-weight:550}
.planPrompt button:last-child{color:var(--muted)}
.choosing :is(.planDay,.planWeekColumn){position:relative}
.choosing :is(.planDayLink,.planWeekLink,.planDateLink):after{content:"";position:absolute;inset:0;z-index:1}
.choosing :is(.planDay,.planWeekHead,.planDateHead)>.roundAction{visibility:hidden}
.choosing :is(.planWeekLink,.planDayLink,.planCell:not([aria-current]) .planNumber){background:color-mix(in srgb,var(--accent) 8%,var(--paper));color:var(--accent)}
.choosing :is(.planDay,.planCell,.planWeekColumn):is(:hover,:has(:focus-visible)){background:color-mix(in srgb,var(--accent) 10%,var(--paper));border-radius:10px}
[role=region].planning .feedTask>div{gap:2px}
[role=region].planning .feedTask .planMove{display:grid;place-items:center;width:32px;height:36px;padding:0;color:var(--muted);flex:none}
[role=region].planning .feedTask .planMove:hover{color:var(--accent)}
.planMove .glyph,.planDay>.roundAction .glyph{width:17px;height:17px}
.planDay,.planAgendaHead{display:grid;align-items:start;grid-template-columns:78px minmax(0,1fr) minmax(0,1.12fr) 30px;gap:14px}
.planDay{border-top:1px solid var(--plan-rule);min-height:78px;padding:13px 10px;scroll-margin-top:10px}
.planDayLink{display:flex;align-items:center;gap:8px;padding:2px 0;color:var(--plan-muted);font:var(--plan-label);text-transform:capitalize}
.planNumber{display:grid;place-items:center;white-space:nowrap;width:29px;height:29px;border-radius:50%;color:var(--ink);font:620 16px/22px var(--ui);letter-spacing:-.015em}
[aria-current=date] .planNumber{background:var(--accent);color:var(--paper)}
.planDay>.roundAction,.planWeekHead .plus,.planDateHead>.plus{display:grid;place-items:center;width:30px;height:30px;padding:0;color:var(--plan-muted)}
.planDay>.roundAction:hover,.planWeekAdd:hover,.planDateHead>.plus:hover{color:var(--accent)}
.planEvents{display:grid;gap:7px;padding:6px 0}
.planLine{display:block;text-align:left;position:relative;font:var(--plan-text);color:var(--ink)}
.planLine time{font-variant-numeric:tabular-nums;margin-right:8px;color:var(--plan-muted)}
.planLine small{font:var(--plan-text);color:var(--plan-muted);opacity:1}
.planEmpty{color:var(--muted);font:var(--plan-text)}
.planLine.deadline,.planWarning,.planDue{color:light-dark(#a5451d,#ffb18e);padding-left:0}
.planLine.repeat{color:var(--muted);padding-left:0}
.planLine.repeat .glyph{width:15px;height:15px;vertical-align:middle;margin-right:6px}
.planLayout .over{background:color-mix(in srgb,var(--accent) 10%,var(--paper));box-shadow:inset 0 -2px var(--muted);border-radius:10px}
/* The same task row is used at every horizon. */
.planWeek{--plan-text:440 15px/21px var(--ui)}
.planPool{padding:20px 4px 16px}
.planPool button.planEmpty{padding:3px 0;color:var(--plan-muted)}
.planPool .planWeekHead{margin-bottom:5px}
.windowHeading,.planner .planOtherLists .planOther{font:600 16px/22px var(--ui);letter-spacing:-.015em;color:var(--ink)}
.planOtherLists:has(.planOther){border-top:1px solid var(--plan-rule);padding:12px 4px 0}
.planner .planOtherLists .planOther{display:flex;align-items:center;justify-content:space-between;width:100%;padding:6px 0}
.planner .planOtherLists .planOther:hover{background:none;color:var(--accent)}
.planOtherLists .planOther i{display:flex;justify-content:center;width:24px;color:var(--plan-muted)}
.planOtherLists .planOther[aria-expanded=true] i{transform:rotate(180deg)}
.planOtherLists .planFold[open] summary{color:var(--accent);font-weight:550}
.planOtherLists .planFold summary .glyph{width:17px;height:17px}
.planWeek .planDay[aria-current=date]{background:var(--plan-tint);border-color:transparent;border-radius:12px}
.planWeek .planDay[aria-current=date]+.planDay,.planAgendaHead+.planDay{border-color:transparent}
.planWeek .planDay[aria-current=date] .planDayLink{color:var(--accent)}
.planDay .planNumber{font-size:18px;width:32px;height:32px}
.planWeek .planEvents{padding-block:7px}
.planDay .planLine.event{font-weight:520}
.planDay .planLine time{font-weight:430;margin-right:10px}
.planDay .planLine small{font-size:13px}
.planWeek .planDayLink{padding:0}
.planWeek .planDayLink:hover{background:var(--hover)}
[role=region].planning .planLayout .planPool .feedTask div.taskTitle{padding:6px 0}
[role=region].planning .planLayout .planPool .feedTask>input[type=checkbox]{margin-top:9px;width:15px;height:15px}
[role=region].planning .planLayout .planPool .feedTask :is(button.moreDots,button.planMove){height:32px}
[role=region].planning .planLayout .planPool .feedTask{gap:9px;min-height:33px;font:440 15px/21px var(--ui)}
.windowTask{min-width:0;max-width:100%}
[role=region].planning .planLayout .feedTask{padding:0;gap:7px;font:var(--plan-text)}
[role=region].planning .planLayout .feedTask:before{inset:0 -4px}
[role=region].planning .planJobs .feedTask:before{inset:0 0 0 -4px}
[role=region].planning .planLayout .feedTask>input[type=checkbox]{width:15px;height:15px;margin-top:9px}
[role=region].planning .planPool .feedTask>div{flex:auto}
[role=region].planning .planPool .feedTask div.taskTitle{flex:1 1 auto;width:auto}
[role=region].planning .planLayout .feedTask .planMove{width:26px;height:34px}
[role=region].planning .planLayout .feedTask button.moreDots{width:24px}
.planMonthRow,.planWeekdays{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));border-top:1px solid var(--plan-rule)}
.planWeekdays{border:0}
.planWeekdays,.planAgendaHead{color:var(--plan-muted);font:var(--plan-text)}
.planWeekdays>span,.planAgendaHead{padding:10px}
.planWeekdays>span{padding-left:9px}
.planWeekdays>span:first-letter{text-transform:uppercase}
.planWeekColumn{grid-column:1/-1;grid-row:2;padding:0 9px 12px}
.planWeekColumn .planWindow{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,238px),1fr));gap:0 16px}
.planLayout:not(.choosing,.draggingTask) .planWeekColumn:not(:has(.planWindow)){display:none}
.planWeekColumn .planWeekLink[aria-current]{color:var(--accent)}
.planWeekHead>.plus{margin-right:-3px}
.planWeekHead>.plus .glyph,.planDateHead>.plus .glyph{width:17px;height:17px}
.planWeekHead{display:flex;align-items:center;justify-content:space-between;gap:4px}
.planWeekHead .planWeekLink{padding:4px 0;color:var(--plan-muted);font:var(--plan-label)}
.planWeekHead .planWeekLink:hover{color:var(--accent);background:none}
.planCell{grid-column:var(--weekday);grid-row:1;position:relative;min-height:103px;display:flex;align-items:stretch;flex-direction:column;gap:3px;padding:8px 9px 12px}
.planDateHead{display:contents}
.planEntries{display:flex;flex-direction:column;gap:3px;min-width:0}
.planCell .planDateLink{display:flex;flex-direction:column;align-items:flex-start;padding:0;width:fit-content}
.planCell,.planJobs{cursor:pointer}
.planJobs{align-self:stretch}
.planCell .planDateLink:hover .planNumber{box-shadow:0 0 0 1px var(--accent)}
.planCell[aria-current=date]{background:var(--plan-tint);border-radius:10px}
.planCell:not([aria-current]):hover{background:var(--plan-shade)}
.planDateHead>.plus{position:absolute;top:7px;right:5px}
.planCell button.planLine{padding:2px 0;font:var(--plan-text);text-align:left}
.planCell button.planLine.event{color:color-mix(in srgb,var(--ink) 82%,var(--paper))}
.planCell button.planLine:hover{text-decoration:underline}
.planSpans{grid-column:1/-1;grid-row:2;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));grid-auto-flow:row dense;row-gap:3px;z-index:1;pointer-events:none}
.planSpans .planLine.event{
 min-width:0;margin-inline:4px;padding:3px 6px;border-radius:4px;text-align:center;
 background-color:color-mix(in srgb,var(--event-color,var(--accent)) 16%,transparent);
 font:var(--plan-text);font-weight:520;white-space:normal;overflow-wrap:anywhere
}
.planLayout:not(.choosing,.draggingTask) .planSpans .planLine{pointer-events:auto}
.planSpans .planLine:hover{text-decoration:underline}
@container(width > 960px){
 .planMonthRow:has(.planSpans){grid-template-rows:auto auto minmax(12px,1fr) auto;row-gap:3px}
 .planMonthRow:has(.planSpans) .planCell{grid-row:1/4;display:grid;grid-template-rows:subgrid;grid-template-columns:minmax(0,1fr)}
 .planMonthRow:has(.planSpans) .planEntries{grid-row:3}
 .planMonthRow:has(.planSpans) .planWeekColumn{grid-row:4}
}
.planBoard .planLine.event.tentative{
 --stripe:var(--event-color,var(--accent));
 background-color:color-mix(in srgb,var(--stripe) 7%,transparent);
 background-image:repeating-linear-gradient(-45deg,color-mix(in srgb,var(--stripe) 19%,transparent) 0 2px,transparent 2px 7px);
 color:var(--ink);border-radius:4px;padding:3px 6px;overflow-wrap:anywhere
}
.planCell .feedTask{position:relative}
[role=region].planning .planMonthRow .feedTask{min-height:22px;gap:6px;font:var(--plan-text)}
[role=region].planning .planMonthRow .feedTask>input[type=checkbox]{width:14px;height:14px;margin-top:5px}
[role=region].planning .planMonthRow .feedTask div.taskTitle{padding:2px 0}
[role=region].planning .planCell .feedTask .editableTitle:not(:focus){display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
[role=region].planning .planCell .feedTask :is(.openTask,.planMove,.taskMeta,.property.people,.listProgress){display:none}
[role=region].planning .planMonthRow .feedTask :is(button.moreDots,button.planMove){width:24px;height:26px}
[role=region].planning .planLayout .feedTask .planMove .glyph{width:15px;height:15px}
@media(hover:hover) and (pointer:fine){
 .planDay:not(:hover,:focus-within)>.plus,.planCell:not(:hover,:focus-within) .planDateHead>.plus,.planGoals:not(:hover,:focus-within) button,
 [role=region].planning .planJobs .feedTask:not(:hover,:focus-within) .planMove:not([aria-pressed=true]){opacity:0}
 [role=region].planning .planWindow .feedTask:not(:hover,:focus-within) .planMove:not([aria-pressed=true]){opacity:0}
 [role=region].planning .planWindow .feedTask .planMove{order:1}
 [role=region].planning .planWindow .feedTask button.moreDots{width:24px}
 [role=region].planning .planCell .feedTask button.moreDots{position:absolute;right:0;background:var(--paper)}
 [role=region].planning .planCell .feedTask:not(:hover,:focus-within) button.moreDots{pointer-events:none}
}
.planCell .planNumber{margin:0 0 1px -6px;width:auto;min-width:22px;padding-inline:6px}
.planCell[aria-current=date] .planNumber{width:29px;padding:0;margin-left:-6px}
.planCell .planLine{white-space:normal;overflow-wrap:anywhere;min-width:0}
.planCell .planLine.job:before{content:"";display:inline-block;vertical-align:1px;margin-right:4px;width:6px;height:6px;border:1px solid var(--muted);border-radius:2px}
.planCell.clash .planNumber{box-shadow:inset 0 0 0 2px light-dark(#b54b22,#ffb18e)}
.planDots{display:flex;align-items:center;justify-content:center;gap:2px;height:6px;color:var(--plan-muted)}
.planDots i{width:4px;height:4px;border-radius:50%;background:currentColor}
.planDots .due,.planDots.clash{color:light-dark(#b54b22,#ffb18e)}
.planCell .planDots{display:none}
.planSubject,.planDue{padding:3px 8px}
.planTargets{margin:8px 0 12px}
.planTargetRange{display:block;padding:4px 8px;font:550 14px/20px var(--ui)}
.planTargetDays{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}
.planner .planTargetDays button{display:flex;width:100%;align-items:center;flex-direction:column;gap:2px;padding:4px 0}
.planner .planTargets button:disabled{opacity:.45;cursor:default}
.planner .planTargets button.planTargetWeek{min-height:32px;font-size:14px;color:var(--accent)}
.planTargetDays small{color:var(--muted);font-size:12px}
@container(max-width:1110px){
 .planCell{padding-inline:6px}
 .planGrid{--plan-text:450 13px/18px var(--ui)}
 .planMonth .planCell{hyphens:auto}
 .planWeekColumn{padding-inline:6px}
 .planDay{grid-template-columns:42px minmax(0,1fr) 30px;gap:0 14px;padding:11px 8px;min-height:80px}
 .planDayLink{grid-row:1/3;flex-direction:column;gap:2px}
 .planDay .planEvents:empty,.planAgendaHead{display:none}
 .planDay .planEvents:empty+.planJobs{grid-area:1/2/2/3}
 .planDay>.roundAction{grid-area:1/3}
 .planJobs{grid-column:2/4}
 .planDay .planJobs:empty{display:none}
 .planWeek .planEvents{padding:5px 0 4px}
 .planWeek .planDayLink{align-self:start;justify-self:center;gap:1px;font-size:13px}
 .planWeek .planDayLink .planNumber{font-size:19px}
 .planWeek .planDay>.plus{margin-top:1px}
}
@container(max-width:960px){
 .planSpans{margin-bottom:8px}
 .planSpans .planLine.event{margin-inline:2px;font-size:13px}
 /* Keep the seven date targets, then give each busy day the full row width. */
 .planCell{display:contents}
 .planDateHead{grid-row:1;grid-column:var(--weekday);display:flex;position:relative;align-items:center;justify-content:center;min-height:68px}
 .planEntries{grid-column:1/-1;display:grid;grid-template-columns:54px minmax(0,1fr);gap:3px 8px;align-items:start;padding:4px 4px 8px}
 .planEntries:before{content:attr(data-label);padding-top:3px;color:var(--plan-muted);font:var(--plan-label);text-transform:capitalize}
 .planEntries>*{grid-column:2}
 .planCell.over :is(.planDateHead,.planEntries){background:var(--plan-tint)}
 .planMonthRow .planWeekColumn{grid-row:auto;order:1}
 .planCell .planDateLink{align-items:center;gap:4px}
 .planCell .planNumber,.planCell[aria-current=date] .planNumber{margin:0;width:32px;height:32px;font-size:17px;padding:0}
 .planCell .planDots{display:flex}
 .planWeekdays span{text-align:center;padding:10px 0}
 .planDateHead>.plus{top:0;right:0;height:24px;width:24px}
 .planWeekColumn{padding:4px 8px 14px}
 .planWeekColumn .planWindow{grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))}
 .planWeekColumn .planWeekLink{font-size:14px}
 [role=region].planning .planWeekColumn .feedTask{font:var(--plan-text);font-size:14px}

}
@container(max-width:350px){
 [role=region].daily:not(.writing) .quickBar.homeBar{gap:3px}
 [role=region].daily .quickBar.homeBar>button:is(.homePlan,.homeProjects){font-size:15px}
}
@container(max-width:910px){
 .planTools{gap:8px}
 .planNav.periodBar h2{font-size:23px;margin-right:6px}
 [role=region].planning .planTabs button{padding:0 10px}
}
@container(max-width:720px){
 .planBoard{display:flex;flex-direction:column;align-items:stretch;gap:0;padding-top:2px}
 .planBoard .planGoals{padding:9px 14px 13px}
 .planBoard .planGoals h2{margin-bottom:0}
 .planBoard .planGoals .focus{font-size:16px;line-height:22px}
 .planBoard .planPool{padding:12px 4px 8px;max-height:216px;overflow:auto}
 .planPool .planWeekHead{margin-bottom:0}
 .planBoard .planOtherLists:has(.planOther){padding:5px 4px 10px;border:none}
 .planner .planBoard .planOtherLists .planOther{font:var(--plan-label);color:var(--plan-muted);justify-content:start;gap:4px}
 .planAgendaHead+.planDay:not([aria-current]){border-color:var(--plan-rule)}
 [role=region].planning .quickBar{grid-template-columns:1fr auto auto;gap:6px;padding:8px 0}
 .planTools{grid-area:1/1/2/3;gap:6px}
 [role=region].planning .planTabs{flex:auto;order:-1}
 [role=region].planning .planTabs button{min-height:36px;padding:0 6px}
 .planNav.periodBar{grid-area:2/1/3/4;gap:0}
 .planNav.periodBar h2{flex:1;font-size:clamp(18px,5.7cqw,23px);line-height:27px;margin:0}
 .planNav.periodBar .today{padding-inline:5px}
 [role=region].planning.planner:has(.quickBar){scroll-padding-block:106px 136px}
 [role=region].planning main{padding-bottom:144px}
 .planner .planGoals button{display:none}
 .planner .planTools .planNew{padding:0 10px}
 .planWeekColumn{padding:4px 4px 10px}
 .planWeekColumn .planWindow{display:block}
 [role=region].planning :is(.planWeekColumn,.planPool) .feedTask{min-height:34px;align-items:center}
 [role=region].planning :is(.planWeekColumn,.planPool) .feedTask :is(button.moreDots,button.planMove){width:28px;height:34px}
 [role=region].planning :is(.planWeekColumn,.planPool) .feedTask div.taskTitle{padding:7px 0}
 [role=region].planning :is(.planWeekColumn,.planPool) .feedTask>input[type=checkbox]{margin-top:10px}
 .planDateHead{min-height:51px}
 .planCell .planDateLink:after{content:"";position:absolute;inset:0}
 .planCell .planDateLink{gap:2px}
 .planWeekHead{padding:0;align-items:center}
 .planWeekHead .planWeekLink{padding:3px 0}
 .planWeekHead .planWeekAdd{height:32px}
 .planDateHead>.plus{display:none}
 .planCell .planNumber,.planCell[aria-current=date] .planNumber{height:29px;width:29px}
 .planWeekdays span{font-size:12px;text-align:center;padding:6px 0}
 .planDay{grid-template-columns:36px minmax(0,1fr) 32px;gap:0 9px;padding-inline:3px}
 .planDayLink{width:36px}
 .planNumber{font-size:17px}
}
`;
