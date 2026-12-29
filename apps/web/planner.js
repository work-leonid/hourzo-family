import { planBoard, planningPeriod, planningStyles } from "./plan-board.js";
import {occurrence,rollRoutines} from "./routines.js";
import {taskGallery, galleryStyles} from "./task-gallery.js";
import { noteEditor } from "./planner-editor.js";
import {
  renderMarkdown,
  continueList,
  noteSummary,
} from "./planner-markdown.js";
import {
  familyMentions,
  parseTaskTitle,
  taskParticipants,
} from "./planner-title.js";
import { createEditorSelects } from "../../client/editor-select.js";
import { normalizedTime, renderTimeChoices } from "../../client/editor-time.js";
import { familyAvatars } from "../../shared/avatars.js";
import { currencies, currencySymbols } from "../../shared/currencies.js";
import {
  amount,
  balances,
  moneyEntries,
  attachProjectPayments,
  collectPeriod,
  pendingForDay,
  period,
  taskOrderTime,
  monthAt,
  monthKey,
  weekKey,
  monday,
  shiftDate as shift,
} from "./planner-period.js";
import { readYear } from "../../packages/private/document.js";
import { day, iso, weekDay } from "../../shared/dates.js";
import { birthdayLabel, topic } from "../../shared/events.js";
import { schedule } from "../../shared/planning.js";
import {
  workspace,
  workspaceIndex,
  connect,
  removeItem,
} from "../../shared/workspace.js";

const year = (d) => Number(d.slice(0, 4));
const localDate = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};

function applyTitleFields(item, parsed) {
  const { schedule, money, people } = parsed;
  if (schedule) {
    item.part = schedule.part || "";
    item.time = schedule.time || "";
    item.endTime = schedule.endTime || "";
    item.approx = !!schedule.approx;
    if (item.endTime) item.minutes = 0;
  }
  if (money)
    item.money = {
      ...item.money,
      cents: money.cents,
      currency: money.currency,
      planned: item.money?.planned ?? false,
      date: item.money?.date || localDate(),
    };
  if (people) {
    item.people = people;
    item.autoPeople = parsed.autoPeople;
  }
}
export function taskFromText(text, slot, familyInEntry, currency) {
  const parsed = parseTaskTitle(text, {
    today: localDate(),
    currency,
  });
  const item = {
    id: crypto.randomUUID(),
    type: "task",
    title: parsed.title,
    slot: parsed.date ?? slot,
    done: false,
  };
  Object.assign(
    parsed,
    taskParticipants({}, familyInEntry).resolve(parsed.title),
  );
  applyTitleFields(item, parsed);
  return item;
}

import {captureTags, draftBook, splitLines, swipe, reorder, projectStyles, cardStyles, flowStyles} from "./task-flow.js";
import {setTaskDone, waitingFor} from "./completion.js";
export {setTaskDone};

export async function openPlanner(store, lang, page = null) {
  const loadPlanner = store.loadPlanner || store.load;
  const cached = page && !page.initial && store.cachedPlanner?.();
  const { locked, mine, doc } = page?.initial || cached || await loadPlanner();

  if (locked) throw Error("Locked");
  let calendar = doc;
  let previous = mine.planner;
  function editablePlanner(source) {
    const copy = workspace(structuredClone(source));
    attachProjectPayments(copy);
    copy.focus ??= {};
    copy.notes ??= {};
    copy.reflections ??= {};
    return copy;
  }
  let model = editablePlanner(previous);
  let historyLimit = 14,
    futureLimit = 14,
    historyObserver,
    futureObserver;
  let index = workspaceIndex([], model);
  const ru = lang === "ru",
    t = (r, e) => (ru ? r : e);
  const dateText = (d, opts = { day: "numeric", month: "long" }) =>
    new Date(d + "T12:00").toLocaleDateString(lang, opts);
  // Keep the daily string readable by existing clients. Only explicit saves
  // create boundaries, so a blank line within a note remains a paragraph.
  function noteParts(date) {
    const text = model.notes[date] || "";
    const parts = [];
    let start = 0;
    for (const end of model.noteBreaks?.[date] || []) {
      if (end < start || text.slice(end, end + 2) !== "\n\n") return [text];
      parts.push(text.slice(start, end));
      start = end + 2;
    }
    parts.push(text.slice(start));
    return parts;
  }
  function writeParts(date, parts) {
    const blocks = parts.filter((text) => text.trim());
    model.notes[date] = blocks.join("\n\n");
    if (blocks.length < 2) {
      if (model.noteBreaks) delete model.noteBreaks[date];
      return;
    }
    model.noteBreaks ??= {};
    let end = -2;
    model.noteBreaks[date] = blocks
      .slice(0, -1)
      .map((text) => (end += text.length + 2));
  }
  function editDay(date, text) {
    const before = model.notes[date] || "";
    const breaks = model.noteBreaks?.[date];
    if (breaks && text !== before) {
      // Reader and week editors edit the full day. Shift untouched separators.
      let left = 0,
        right = 0;
      const limit = Math.min(before.length, text.length);
      while (left < limit && before[left] === text[left]) left++;
      while (
        right < limit - left &&
        before.at(-1 - right) === text.at(-1 - right)
      )
        right++;
      model.noteBreaks[date] = breaks.flatMap((pos) =>
        pos + 2 <= left
          ? [pos]
          : pos >= before.length - right
            ? [pos + text.length - before.length]
            : [],
      );
    }
    model.notes[date] = text;
  }
  const cache = new Map();
  function yearEvents(y) {
    if (!cache.has(y)) cache.set(y, schedule(y, globalThis.planimo?.pendingPlans?.(y) ?? readYear(calendar, y).plans));
    return cache.get(y);
  }
  function events(d) {
    const y = year(d);
    return [...(yearEvents(y).get(day(y, d)) || [])].sort((x, y) =>
      (x.p.time || "").localeCompare(y.p.time || ""),
    );
  }
  const inFeed = () => mode === "tasks" || mode === "stream" || (page && mode === "review");
  function appointments(parent, plans, date) {
    if (!plans.length) return;
    const list = add(parent, "div", null, "appointments");
    for (const { p, tentative } of plans) {
      const agendaView = page && (inFeed() || parent.closest(".todayAlongside"));
      const editable = agendaView && store.editFamilyEvent;
      const line = add(list, "div", null, "appointment");
      const color = globalThis.planimo?.eventColor?.(p, year(date));
      if (color) line.style.setProperty("--event-color", color);
      const birthday = topic(p) === 6 ? birthdayLabel(p, year(date), lang) : "";
      if (birthday) {
        line.classList.add("birthday");
        glyph(line, "cake");
      }
      const label = (tentative ? "≈ " : "") + p.name;
      if (agendaView) {
        const content = add(line, editable ? "button" : "span", null, "eventText");
        if (editable) {
          content.dataset.event = "event:" + date + ":" + p.id;
          content.type = "button";
          content.onclick = () => {
            if ((birthday || host.hasAttribute("data-split")) && p.id && globalThis.planimo?.openCalendarEvent &&
                year(date) === Number(document.querySelector("#year").value))
              return globalThis.planimo.openPlanner(date, p.id);
            calendarEvent(date, list, content, p);
          };
        }
        add(content, "span", birthday ? birthday + " · " + label : label);
        if (birthday && !p.time) add(content, "small", t("Весь день", "All day"), "eventKind");
        if (p.time)
          glyph(
            add(
              content,
              "time",
              [p.time, p.timeZone].filter(Boolean).join(" "),
            ),
            "clock",
          );
        continue;
      }
      if (p.time)
        add(line, "time", [p.time, p.timeZone].filter(Boolean).join(" "));
      add(line, "span", birthday ? label + " · " + birthday : label);
    }
  }
  function glyph(parent, key) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("glyph", key);
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", icons[key]);
    svg.append(path);
    parent.prepend(svg);
  }
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  function add(parent, tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    parent.append(el);
    return el;
  }
  const button = (parent, text, click, title) => {
    const b = add(parent, "button", text);
    b.type = "button";
    b.onclick = click;
    if (title) {
      b.title = title;
      if (["⋯", "×"].includes(text)) b.setAttribute("aria-label", title);
    }
    return b;
  };
  const field = (parent, hint, value, update) => {
    const el = add(parent, "textarea");
    el.rows = 1;
    el.placeholder = hint;
    el.setAttribute("aria-label", hint);
    el.value = value || "";
    const fit = () => {
      if (el.classList.contains("journal")) {
        if (dialog.classList.contains("writing")) return;
        if (el.scrollHeight <= el.clientHeight) el.style.height = "auto";
        el.style.height = el.scrollHeight + "px";
        el.classList.toggle(
          "longEntry",
          el.scrollHeight > dialog.clientHeight / 2,
        );
        return;
      }
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    };
    el.addEventListener("fit", fit);
    requestAnimationFrame(fit);
    el.oninput = () => {
      fit();
      update(el.value);
      changed();
    };
    return el;
  };
  add(root, "style", styles);
  const dialog = add(root, page ? "div" : "dialog", null, "planner"),
    header = add(dialog, "header"),
    body = add(dialog, "main");
  dialog.setAttribute("aria-label", t("Сегодня и задачи", "Today and tasks"));
  dialog.tabIndex = -1;
  const choicePanel = add(dialog, "div");
  choicePanel.id = "choicePanel";
  choicePanel.hidden = true;
  add(choicePanel, "input").type = "search";
  add(choicePanel, "div").id = "choiceList";
  const selects = createEditorSelects(dialog, choicePanel, {
    empty: t("Ничего не найдено", "No matches"),
    mobile: matchMedia("(max-width:700px)"),
  });
  let nextChoice = 0;
  function taskSelect(select, placeholder) {
    const sync = selects.attach(select, {
      id: "taskChoice" + nextChoice++,
      placeholder,
    });
    select.addEventListener("change", sync);
    const trigger = select.previousElementSibling;
    trigger.classList.toggle("full", select.classList.contains("full"));
    return trigger;
  }
  // WebKit otherwise focuses the scroll container before delivering the option click.
  choicePanel.onmousedown = (event) => {
    if (event.target.closest("button")) event.preventDefault();
  };
  choicePanel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      selects.close(true);
    }
  });
  dialog.addEventListener("focusout", (event) => {
    if (
      event.relatedTarget &&
      !choicePanel.hidden &&
      !choicePanel.contains(event.relatedTarget) &&
      !event.relatedTarget?.closest?.(".editorSelect")
    )
      selects.close();
  });
  const status = add(header, "output");
  status.setAttribute("aria-live", "polite");
  if (store.preview)
    add(header, "small", t("Локальный пример", "Local example"), "demo");
  let dirty = false,
    timeout,
    running,
    failed = false;
  const unload = (e) => {
    if (store.savePreview && (dirty || running)) {
      store.savePreview(model);
      if (!drafts.size) return;
    }
    if (dirty || running || drafts.size || dialog.querySelector(".taskGallery[aria-busy]")) {
      e.preventDefault();
      e.returnValue = true;
    }
  };
  function changed() {
    if(undo?.used) undo=null;
    else if(undo) undo.used=true;
    page?.updateTasks?.(model);
    dirty = true;

    clearTimeout(timeout);
    timeout = setTimeout(flush, navigator.onLine ? 650 : 0);
  }
  function flush() {
    clearTimeout(timeout);
    if (running) return running;
    if (!dirty) return Promise.resolve(true);
    running = (async () => {
      try {
        while (dirty) {
          const next = structuredClone(model);
          dirty = false;

          await store.savePlanner(previous, next);
          previous = next;
        }
        status.replaceChildren();
        failed = false;
        return true;
      } catch (error) {
        dirty = true;
        failed = true;
        status.textContent =
          error.status === 409
            ? t(
                "Конфликт. Скопируйте правки перед закрытием.",
                "Conflict. Copy changes before closing.",
              )
            : error.status === 413 ? t("Недостаточно места. Удалите часть фото и повторите.","Storage full. Remove some photos and retry.") : t("Не сохранено.", "Not saved.");
        button(status, t("Повторить", "Retry"), flush);
        return false;
      } finally {
        running = null;
      }
    })();
    return running;
  }
  async function close() {
    if (dialog.querySelector(".taskGallery[aria-busy]")) return;
    if (
      drafts.size && !(await drafts.saved?.()) &&
      !confirm(
        t(
          "Есть недобавленные строки. Закрыть без них?",
          "Discard unsubmitted entries?",
        ),
      )
    )
      return;
    if (
      !(await flush()) &&
      (!failed ||
        !confirm(
          t("Закрыть без сохранения изменений?", "Discard unsaved changes?"),
        ))
    )
      return;
    if (running) return;
    clearTimeout(timeout);

    window.removeEventListener("beforeunload", unload);
    if (page) {
      globalThis.planimo.closeCalendarEvent?.();
      window.removeEventListener("hourzo-calendar", updateCalendar);
      window.removeEventListener("hourzo-layout", markDate);
      window.removeEventListener("hourzo-painted", markDate);
      document.querySelector(".planner-date")?.classList.remove("planner-date");
      page.updateTasks?.(previous);
      page.onExit();
    } else dialog.close();
    observer.disconnect();
    historyObserver?.disconnect();
    futureObserver?.disconnect();
    lifetime.abort();
    selects.destroy();
    host.remove();
    window.dispatchEvent(new Event("hourzo-sync"));
  }
  dialog.oncancel = (e) => {
    if (dialog.classList.contains("writing")) {
      e.preventDefault();
      body.querySelector('.expand[aria-expanded="true"]').click();
      return;
    }
    e.preventDefault();
    if (mode === "stream" && focusedDay && (!page || returnToReview || selected !== localDate())) return leaveDay();
    if (!page) close();
  };
  // Slotted calendar controls use the calendar's Escape and picker shortcuts.
  dialog.addEventListener("keydown", (e) => e.stopPropagation());
  let selected = page?.date || localDate(),
    mode = "stream",
    drag;
  const title = add(header, "h1");
  let focusedDay = !!page?.date;
  let feedOffset = 0;
  function leaveDay() {
    if (returnToReview) {
      returnToReview = false;
      mode = "review";
      focusedDay = false;
      render();
      dialog.scrollTop = reviewOffset;
      return;
    }
    selected = localDate();
    focusedDay = false;
    render();
    dialog.scrollTop = feedOffset;
    requestAnimationFrame(() => {
      if (!focusedDay && mode === "stream") dialog.scrollTop = feedOffset;
    });
  }
  function go(d) {
    if (mode === "stream") {
      if (!focusedDay) feedOffset = dialog.scrollTop;
      focusedDay = true;
    } else if (page) {
      mode = "stream";
      focusedDay = true;
    } else mode = "";
    selected = d;
    dialog.scrollTop = 0;
    render();
  }
  for (const [icon, name, days] of [
    ["previousWeek", t("Предыдущая неделя", "Previous week"), -7],
    ["today", t("Сегодня", "Today"), 0],
    ["nextWeek", t("Следующая неделя", "Next week"), 7],
  ]) roundAction(header, icon, name, () => go(days ? shift(selected, days) : localDate()));
  let reviewDate = selected,
    reviewSize = 1,
    reviewPerson = "",
    reviewProject = "",
    reviewMode = "all";
  let returnToReview = false,
    reviewOffset = 0;
  function peopleText(value) {
    return (value || []).join(", ");
  }
  function readPeople(value) {
    return [
      ...new Set(
        value
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
  }
  function currencyText(cents, currency) {
    return (
      (cents / 100).toLocaleString(lang, {
        minimumFractionDigits: cents % 100 ? 2 : 0,
        maximumFractionDigits: 2,
      }) +
      " " +
      (currencySymbols[currency] || currency)
    );
  }
  function choiceField(parent, label, options, value, change) {
    const field = add(parent, "select");
    field.setAttribute("aria-label", label);
    for (const [id, text] of options) add(field, "option", text).value = id;
    field.value = value;
    if (change) field.onchange = () => change(field.value);
    return field;
  }
  function projectOptions(label) {
    return [["", label], ...allProjects().map((p) => [p.id, p.title])];
  }
  function moneySummary(parent, entries) {
    for (const total of balances(entries)) {
      const grid = add(parent, "div", null, "balanceGrid");
      const metric = (name, value) => {
        const cell = add(grid, "div");
        add(cell, "small", name);
        add(cell, "strong", currencyText(value, total.currency));
      };
      if (total.income || total.expense) {
        metric(t("Доходы", "Income"), total.income);
        metric(t("Расходы", "Expenses"), total.expense);
        metric(t("Разница", "Net"), total.income - total.expense);
      }
      if (total.expected || total.planned) {
        metric(t("Ожидается", "Expected"), total.expected);
        metric(t("Запланировано", "Planned"), total.planned);
      }
    }
  }
  function openReviewDay(date) {
    reviewOffset = dialog.scrollTop;
    returnToReview = true;
    mode = "stream";
    go(date);
  }
  function feedPeriods(parent) {
    const ranges = add(parent, "div", null, "switches horizons feedPeriods");
    ranges.setAttribute("role", "group");
    ranges.setAttribute("aria-label", t("Период ленты", "Feed period"));
    for (const [size, name] of [
      ...(page ? [[0, t("Дни", "Days")]] : []),
      [1, t("Месяц", "Month")],
      [6, t("Полгода", "6 months")],
      [12, t("Год", "Year")],
    ]) {
      const active = mode === "review" ? size === reviewSize : size === 0;
      const b = button(ranges, name, () => {
        if (active) return;
        if (mode !== "review") {
          reviewDate = selected;
          if (page) {
            reviewPerson = reviewProject = "";
            reviewMode = "all";
          }
        }
        mode = size ? "review" : "stream";
        if (size) reviewSize = size;
        focusedDay = returnToReview = false;
        dialog.scrollTop = 0;
        render();
      });
      b.setAttribute("aria-pressed", String(active));
    }
  }
  function review(parent) {
    const { start, until } = period(reviewDate, reviewSize);
    const today = localDate();
    const rows = collectPeriod({
      model,
      start,
      until,
      events,
      shift,
      projectFor,
      scheduled: !!page,
    });
    const box = add(parent, "div", null, "review");
    const periodTitle =
      reviewSize === 12
        ? start.slice(0, 4)
        : reviewSize === 1
          ? dateText(start, { month: "long", year: "numeric" })
          : dateText(start, {
              month: "long",
              ...(year(start) !== year(monthAt(until, -1))
                ? { year: "numeric" }
                : {}),
            }) +
            " – " +
            dateText(monthAt(until, -1), { month: "long", year: "numeric" });
    if (!page) feedPeriods(box);
    const heading = add(box, "div", null, "reviewHeading");
    add(heading, "h2", periodTitle);
    const pager = add(heading, "div");
    for (const [dir, name] of [
      [-1, t("Раньше", "Earlier")],
      [0, t("Сейчас", "Now")],
      [1, t("Позже", "Later")],
    ]) {
      const b = roundAction(pager, dir < 0 ? "previousWeek" : dir ? "nextWeek" : "today", name, () => {
        reviewDate = dir ? monthAt(reviewDate, dir * reviewSize) : today;
        if (page) dialog.scrollTop = 0;
        render();
      });
      b.disabled =
        dir < 0
          ? start < "2001"
          : dir > 0
            ? until >= "2100"
            : today >= start && today < until;
    }
    if (page && !rows.length) {
      emptyView(box, "calendar", t("За этот период записей нет", "Nothing in this period"),
        t("Здесь появятся задачи, события, заметки и суммы за выбранный период.", "Tasks, events, notes and amounts from this period will appear here."),
        [[t("Сегодня", "Today"), () => selectInFeed(localDate()), "stream"]]);
      return;
    }
    if (!page && reviewSize === 1) {
      const days = add(box, "details", null, "monthDays");
      add(days, "summary", t("Выбрать день", "Choose day"));
      const grid = add(days, "div");
      for (let i = 0; i < 7; i++)
        add(
          grid,
          "small",
          dateText(shift(monday(start), i), { weekday: "short" }),
        );
      for (let d = start; d < until; d = shift(d, 1)) {
        const b = button(grid, String(Number(d.slice(-2))), () =>
          openReviewDay(d),
        );
        if (d === start)
          b.style.gridColumnStart = weekDay(year(d), day(year(d), d)) + 1;
        if (d === today) b.setAttribute("aria-current", "date");
        b.title = dateText(d);
      }
    }
    const filters = add(box, "div", null, "reviewFilters");
    const people = [
      ...new Set(
        [
          ...rows.flatMap((r) => r.people || []),
          ...model.items.flatMap((i) => i.people || []),
          ...(model.operations || []).flatMap((o) => o.people || []),
          reviewPerson,
        ].filter(Boolean),
      ),
    ].sort();
    choiceField(
      filters,
      t("Проект", "Project"),
      projectOptions(t("Все проекты", "All projects")),
      reviewProject,
      (v) => {
        reviewProject = v;
        render();
      },
    );
    choiceField(
      filters,
      t("Человек", "Person"),
      [["", t("Все люди", "Everyone")], ...people.map((x) => [x, x])],
      reviewPerson,
      (v) => {
        reviewPerson = v;
        render();
      },
    );
    choiceField(
      filters,
      page ? t("Все записи", "All entries") : t("Показать", "Show"),
      [
        ["all", t("Все типы", "All types")],
        ["done", t("Сделано", "Done")],
        ["task", t("Планы", "Plans")],
        ["event", page ? t("События", "Events") : t("Календарь", "Calendar")],
        ["notes", t("Записи", "Notes")],
        ["money", t("Деньги", "Money")],
      ],
      reviewMode,
      (v) => {
        reviewMode = v;
        render();
      },
    );
    if (page) {
      for (const field of filters.querySelectorAll("select")) {
        if (field.options.length === 1) field.hidden = true;
        else {
          const trigger = taskSelect(field);
          if (field.selectedIndex === 0)
            trigger.querySelector("span").textContent = field.getAttribute("aria-label");
        }
      }
    }
    const filtered = rows.filter(r =>
      (!reviewProject || r.project?.id === reviewProject || r.projects?.includes(reviewProject)) &&
      (!reviewPerson || r.people?.includes(reviewPerson)));
    const matches = filtered.filter(
      (r) =>
        (reviewMode === "all" ||
          r.type === reviewMode ||
          (reviewMode === "notes" &&
            ["journal", "note", "reflection"].includes(r.type)) ||
          (reviewMode === "task" && r.type === "deadline")),
    );
    if (page) {
      const filteredView = reviewProject || reviewPerson || reviewMode !== "all";
      if (!matches.length && filteredView) {
        emptyView(box, "search", t("Нет совпадений", "No results"), "",
          [[t("Сбросить фильтры", "Reset filters"), () => {
            reviewProject = reviewPerson = "";
            reviewMode = "all";
            render();
          }]]);
        return;
      }
      const dates = new Set();
      const flexible = new Map();
      for (const row of matches) {
        if (row.period) {
          const slot = row.item.slot;
          if (!flexible.has(slot)) flexible.set(slot, []);
          flexible.get(slot).push(row.item);
          continue;
        }
        dates.add(row.date);
        if (row.end)
          for (let d = shift(row.date, 1); d <= row.end; d = shift(d, 1)) dates.add(d);
      }
      const payments = matches.flatMap(r => r.operation ? [r.operation] : []);
      if (reviewSize === 1) moneySummary(box, payments);
      stream(box, true, dates, { payments, matches, filteredView });
      for (const [slot, tasks] of flexible) {
        const group = add(box, "div", null, "period");
        add(group, "h2", label(slot));
        groupedTasks(group, tasks);
      }
      return;
    }
    moneySummary(
      box,
      matches.flatMap((r) => (r.operation ? [r.operation] : [])),
    );
    const labels = {
      done: t("Сделано", "Done"),
      task: t("В плане", "Planned"),
      event: t("В календаре", "Calendar"),
      journal: t("Дневник", "Journal"),
      reflection: t("О себе", "Reflections"),
      note: t("Заметки", "Notes"),
      money: t("Деньги", "Money"),
      deadline: t("Срок", "Due"),
    };
    if (!matches.length)
      add(
        box,
        "p",
        t("За этот период записей нет", "No entries for this period"),
        "empty",
      );
    const months = new Map();
    for (const r of matches) {
      const key = r.date.slice(0, 7);
      if (!months.has(key)) months.set(key, []);
      months.get(key).push(r);
    }
    for (const [key, items] of months) {
      const block = add(box, "div", null, "reviewMonth");
      if (reviewSize > 1) {
        const drill = button(
          block,
          dateText(key + "-01", { month: "long", year: "numeric" }),
          () => {
            reviewDate = key + "-01";
            reviewSize = 1;
            if (page) dialog.scrollTop = 0;
            render();
          },
        );
        drill.className = "monthLink";
        const highlight = [
          "reflection",
          "journal",
          "note",
          "done",
          "event",
          "task",
        ]
          .map((type) => items.find((r) => r.type === type))
          .find(Boolean);
        if (highlight) add(block, "p", highlight.title, "monthExcerpt");
      }
      const groups = new Map();
      for (const row of items) {
        const k =
          row.type === "task" && row.date < today && !row.period
            ? "unfinished"
            : row.type;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(row);
      }
      for (const type of [
        "done",
        "journal",
        "reflection",
        "note",
        "money",
        "event",
        "task",
        "deadline",
        "unfinished",
      ]) {
        const group = groups.get(type);
        if (!group) continue;
        const section = add(block, "details", null, "reviewGroup");
        section.open =
          reviewSize === 1 ? type !== "unfinished" : reviewMode !== "all" && months.size === 1;
        const head = add(
          section,
          "summary",
          labels[type] || t("Без отметки о выполнении", "Not marked done"),
        );
        add(head, "span", String(group.length));
        for (const r of group) {
          const line = button(section, "", () => {
            if (r.operation?.legacy) return attachPayment(line, r.operation);
            if (
              r.type === "note" ||
              r.type === "deadline" ||
              (r.operation && !r.item && r.project)
            )
              openProject(r.project);
            else if (r.period) {
              selected = r.date;
              mode = "later";
              dialog.scrollTop = 0;
              render();
            } else
              openReviewDay(
                r.item?.slot?.match(/^\d{4}-/) ? r.item.slot : r.date,
              );
          });
          const dateLabel = r.period
            ? label(r.item.slot)
            : dateText(r.date, { day: "numeric", month: "short" }) +
              (r.end && r.end !== r.date
                ? " – " + dateText(r.end, { day: "numeric", month: "short" })
                : "");
          add(line, "small", dateLabel);
          const content = add(line, "span");
          const context = [
            r.type === "deadline" ? "" : r.project?.title,
            r.item?.time ? timeRange(r.item) : r.time,
            peopleText(r.people),
            r.operation?.planned ? t("План", "Planned") : "",
          ].filter(Boolean);
          if (context.length) add(content, "small", context.join(" · "));
          add(
            content,
            "span",
            (r.tentative || r.item?.approx ? "≈ " : "") + r.title,
            "reviewText",
          );
          if (r.operation)
            add(
              content,
              "strong",
              currencyText(r.operation.cents, r.operation.currency),
            );
        }
      }
    }
  }
  function simpleInput(parent, hint, value = "") {
    const el = add(parent, "input");
    el.placeholder = hint;
    el.setAttribute("aria-label", hint);
    el.value = value;
    return el;
  }
  function peopleInput(parent, item) {
    const input = simpleInput(
      parent,
      t("Люди через запятую", "People, comma-separated"),
      peopleText(item.people),
    );
    input.setAttribute("list", "plannerPeople");
    return input;
  }
  const defaultCurrency = () =>
    globalThis.planimo?.prefs?.currency || model.currency || "USD";
  function currencySymbol(parent, code) {
    const wrap = add(parent, "div", null, "currencySymbol");
    const select = choiceField(
      wrap,
      t("Валюта", "Currency"),
      currencies.map((c) => [c, currencySymbols[c]]),
      code,
    );
    taskSelect(select);
    return select;
  }
  function amountField(parent, value) {
    const line = add(parent, "div", null, "amountField full");
    let income = value?.cents > 0;
    const sign = button(line, "", () => {
      income = !income;
      sync();
      input.focus();
    });
    sign.className = "amountSign";
    const digits = add(line, "span", null, "amountDigits");
    const measure = add(digits, "span");
    measure.setAttribute("aria-hidden", "true");
    const input = simpleInput(
      digits,
      t("Сумма", "Amount"),
      value ? String(Math.abs(value.cents) / 100) : "",
    );
    input.inputMode = "decimal";
    input.oninput = () => {
      input.setCustomValidity("");
      measure.textContent = input.value || input.placeholder;
    };
    input.oninput();
    const currency = currencySymbol(line, value?.currency || defaultCurrency());
    const status = button(line, "", () => {
      planned = !planned;
      sync();
    });
    status.className = "amountStatus";
    glyph(status, "confirm");
    let planned = value?.planned ?? false;
    status.hidden = !planned;
    function sync(notify = true) {
      sign.textContent = income ? "+" : "−";
      sign.title = income
        ? t("Сменить на расход", "Switch to expense")
        : t("Сменить на доход", "Switch to income");
      sign.setAttribute("aria-label", sign.title);
      const label = income ? t("Получено", "Received") : t("Оплачено", "Paid");
      status.setAttribute("aria-label", label);
      status.title = planned
        ? income
          ? t("Отметить получение", "Mark received")
          : t("Отметить оплату", "Mark paid")
        : label;

      status.setAttribute("aria-pressed", String(!planned));
      if (notify && line.isConnected)
        line.dispatchEvent(new Event("change", { bubbles: true }));
    }
    sync(false);
    function read(required = false, validate = true) {
      if (!required && !input.value.trim()) return null;
      const cents = amount(input.value);
      if (!cents) {
        if (!validate) return;
        input.setCustomValidity(
          t("Нужна сумма больше нуля", "Enter a positive amount"),
        );
        input.reportValidity();
        return;
      }
      return {
        cents: income ? cents : -cents,
        currency: currency.value,
        planned,
        date: value && value.planned === planned ? value.date : localDate(),
      };
    }
    function snapshot() {
      return { raw: input.value, income, currency: currency.value };
    }
    function setAmount(next) {
      input.value = next.raw;
      input.oninput();
      income = next.income;
      currency.value = next.currency;
      currency.dispatchEvent(new Event("change"));
      sync(false);
    }
    return { read, input, snapshot, setAmount };
  }
  function price(value) {
    return (
      (value.cents > 0 ? "+" : "") + currencyText(value.cents, value.currency)
    );
  }
  function editAmount(parent, item, value) {
    const isTask = item.type === "task";
    const existing = parent.querySelector(".moneyEditor");
    if (existing) {
      existing.querySelector("input").focus();
      return;
    }
    const form = add(parent, "form", null, "moneyEditor");
    const field = amountField(form, value);
    const actions = add(form, "div", null, "moneyButtons");
    let description;
    if (!isTask)
      description = simpleInput(
        actions,
        t("Комментарий", "Comment"),
        value?.title || "",
      );
    if (value) {
      const remove = button(
        actions,
        "",
        () => {
          if (!confirm(t("Убрать сумму?", "Remove amount?"))) return;
          if (isTask) delete item.money;
          else item.payments = item.payments.filter((v) => v !== value);
          refresh();
        },
        t("Убрать сумму", "Remove amount"),
      );
      remove.setAttribute("aria-label", remove.title);
      glyph(remove, "trash");
    }
    const cancel = () => form.remove();
    roundAction(actions, "dismiss", t("Отмена", "Cancel"), cancel);
    roundAction(actions, "confirm", t("Сохранить сумму", "Save amount")).type =
      "submit";
    form.onkeydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      }
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      const data = field.read(true);
      if (!data) return;
      if (isTask) item.money = data;
      else {
        const payment = value || {};
        Object.assign(payment, data, { title: description.value.trim() });
        if (!value) (item.payments ??= []).push(payment);
      }
      refresh();
    };
    field.input.focus({ preventScroll: true });
    form.scrollIntoView({ block: "nearest" });
  }
  let expandedSettings;
  function projectSettings(parent, p) {
    const details = add(parent, "details", null, "projectSettings");
    details.open = expandedSettings === p.id;
    details.ontoggle = () => {
      if (details.isConnected) expandedSettings = details.open ? p.id : null;
    };
    const summary = add(details, "summary");
    const caption = t("Детали проекта", "Project details");
    summary.setAttribute("aria-label", caption);
    summary.title = caption;
    const describe = () => {
      const info = [
        !page && p.why?.trim(),
        model.focus[p.id]?.trim(),
        p.deadline
          ? t("До ", "By ") +
            dateText(p.deadline, {
              day: "numeric",
              month: "short",
              year:
                year(p.deadline) === year(localDate()) ? undefined : "numeric",
            })
          : "",
      ].filter(Boolean);
      summary.replaceChildren();
      add(
        summary,
        "span",
        page && !details.open && info.length ? info.join(" · ") : caption,
      );
      glyph(summary, "adjust");
    };
    describe();
    if (page) details.append(...parent.querySelectorAll(".focus:not(.aboutProject),.yearPin"));
    details.addEventListener("toggle", () => {
      describe();
      if (details.open)
        for (const el of details.querySelectorAll(".focus"))
          el.dispatchEvent(new Event("fit"));
    });
    const form = add(details, "div", null, "optionFields");
    calendarChoice(form,t("Срок проекта","Project deadline"),p.deadline||"",date=>{
      p.deadline=date;
      describe();
      changed();
    }).holder.classList.add("full");
    const people = peopleInput(form, p);
    people.className = "full";
    people.oninput = () => {
      p.people = readPeople(people.value);
      changed();
    };
    const payments = add(details, "div", null, "projectPayments");
    for (const payment of p.payments || []) {
      const entry = button(payments, "", () =>
        editAmount(payments, p, payment),
      );
      add(entry, "span", payment.title || dateText(payment.date));
      add(entry, "span", price(payment));
    }
    button(payments, t("Добавить сумму", "Add amount"), () =>
      editAmount(payments, p),
    );
    const entries = moneyEntries(model, projectFor).filter(
      (o) => o.project?.id === p.id,
    );
    if (entries.length)
      moneySummary(add(details, "div", null, "projectBalance"), entries);
    button(details, t("История проекта", "Project history"), () => {
      reviewProject = p.id;
      reviewMode = "all";
      reviewPerson = "";
      reviewSize = 12;
      reviewDate = localDate();
      mode = "review";
      focusedDay = false;
      dialog.scrollTop = 0;
      render();
    }).className = "projectHistory";
  }
  function taskPeople(parent, item, draft) {
    const names =
      calendar.people || doc.people || globalThis.planimo?.people || [];
    const mentions = familyMentions(names);
    const avatar = familyAvatars(names);
    const row = add(parent, "div", null, "taskPeople full");
    row.hidden = !names.length;
    const { manual, excluded, resolve } = taskParticipants(
      item,
      mentions,
      draft,
    );
    let currentTitle;
    const buttons = new Map();
    let detected = new Set();
    function selected(name) {
      return manual.has(name) || (detected.has(name) && !excluded.has(name));
    }
    function preview(text) {
      currentTitle = text;
      detected = mentions(text);
      for (const [name, pick] of buttons) {
        if (!detected.has(name)) excluded.delete(name);
        pick.setAttribute("aria-pressed", String(selected(name)));
      }
    }
    for (const name of names) {
      const pick = button(
        row,
        "",
        () => {
          if (selected(name)) {
            manual.delete(name);
            if (detected.has(name)) excluded.add(name);
          } else {
            excluded.delete(name);
            manual.add(name);
          }
          pick.setAttribute("aria-pressed", String(selected(name)));
          row.dispatchEvent(new Event("change", { bubbles: true }));
        },
        name,
      );
      pick.setAttribute("aria-label", name);
      pick.append(avatar(name));
      buttons.set(name, pick);
    }
    preview(draft.text);
    return {
      preview,
      read: () => resolve(currentTitle),
    };
  }
  // The toolbar stays in the flow. Only one anchored editor can be open.
  let floating;
  function closeFields(restore = false) {
    if (!floating) return;
    const { fields, control, temporary } = floating;
    floating = null;
    selects.close();
    fields.querySelector(".dueCalendar:not([hidden]) .cancelDue")?.click();
    fields.hidden = true;
    control.style.removeProperty("width");
    control.setAttribute("aria-expanded", "false");
    temporary?.remove();
    if (temporary && pendingTitleSort)
      queueMicrotask(() => {
        if (!floating && dialog.isConnected)
          finishTitleEdit(root.activeElement);
      });
    if (restore) control.focus({ preventScroll: true });
  }
  function placeFields() {
    if (!floating) return;
    const { fields, control, above } = floating;
    const rect = (
      floating.temporary ? control : control.closest(".dock")
    ).getBoundingClientRect();
    const frame = dialog.getBoundingClientRect();
    if (
      !control.isConnected ||
      rect.bottom < frame.top ||
      rect.top > frame.bottom
    )
      return closeFields();
    const view = window.visualViewport;
    const top = Math.max(frame.top, view?.offsetTop || 0) + 8;
    const bottom =
      Math.min(
        frame.bottom,
        (view?.offsetTop || 0) + (view?.height || innerHeight),
      ) - 8;
    const left = Math.min(rect.left, frame.right - fields.offsetWidth - 10);
    fields.style.left = Math.max(frame.left + 10, left) + "px";
    fields.style.maxHeight =
      Math.max(0, (above ? rect.top - top : bottom - rect.bottom) - 8) + "px";
    fields.style.top = above ? "auto" : rect.bottom + 8 + "px";
    fields.style.bottom = above ? innerHeight - rect.top + 8 + "px" : "auto";
  }
  const lifetime = new AbortController();
  const signal = lifetime.signal;
  dialog.addEventListener("scroll", placeFields);
  window.addEventListener("resize", placeFields, { signal });
  window.visualViewport?.addEventListener("resize", placeFields, { signal });
  window.visualViewport?.addEventListener("scroll", placeFields, { signal });
  document.addEventListener(
    "pointerdown",
    (event) => {
      const path = event.composedPath();
      if (!path.includes(dialog)) selects.close();
      if (
        floating &&
        !path.includes(floating.fields) &&
        !path.includes(floating.control) &&
        !path.includes(choicePanel)
      )
        closeFields();
    },
    { capture: true, signal },
  );
  dialog.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && floating && choicePanel.hidden) {
        event.preventDefault();
        event.stopPropagation();
        closeFields(true);
      }
    },
    true,
  );
  const dayParts = {
    morning: t("Утром", "Morning"),
    afternoon: t("Днём", "Afternoon"),
    evening: t("Вечером", "Evening"),
  };
  function deadlineField(panel, initial, date, config={}) {
    let value = initial || "";
    let month;
    const toggle = button(panel, "", () => {
      if (!calendar.hidden) return close();
      month = monthAt(value || date || localDate());
      calendar.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      draw();
      calendar
        .querySelector("[aria-pressed=true], [aria-current=date]")
        ?.focus({ preventScroll: true });
      if (!calendar.contains(calendar.getRootNode().activeElement))
        calendar
          .querySelector(".dueDays button")
          .focus({ preventScroll: true });
    });
    toggle.className = "dueField";
    toggle.setAttribute("aria-label", config.label || t("Крайний срок", "Deadline"));
    glyph(toggle, "calendar");
    const label = add(toggle, "span");
    const calendar = add(panel, "div", null, "dueCalendar full");
    function close() {
      calendar.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
      label.textContent = value
        ? (config.label?config.label+" ":t("До ", "By ")) + dateText(value, { day: "numeric", month: "short" })
        : config.label || t("Срок", "Deadline");
      toggle.title = value
        ? dateText(value, { dateStyle: "long" })
        : label.textContent;
    }
    function choose(d) {
      value = d;
      close();
      toggle.focus({ preventScroll: true });
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function draw() {
      calendar.replaceChildren();
      const bar = add(calendar, "div", null, "dueBar");
      add(bar, "span", config.label || t("Крайний срок", "Deadline"));
      if (value)
        button(bar, config.label?t("Убрать","Clear"):t("Убрать срок", "Clear deadline"), () => choose(""));
      const cancel = button(bar, "", () => {
        close();
        toggle.focus({ preventScroll: true });
      });
      cancel.className = "cancelDue";
      cancel.setAttribute(
        "aria-label",
        t("Закрыть календарь", "Close calendar"),
      );
      glyph(cancel, "dismiss");
      const header = add(calendar, "div", null, "monthTitle");
      function nav(dir, name) {
        const b = button(
          header,
          "",
          () => {
            month = monthAt(month, dir);
            draw();
            calendar
              .querySelector(
                dir < 0
                  ? ".monthTitle button:first-child"
                  : ".monthTitle button:last-child",
              )
              .focus();
          },
          name,
        );
        b.setAttribute("aria-label", name);
        glyph(b, dir < 0 ? "previousWeek" : "nextWeek");
      }
      nav(-1, t("Предыдущий месяц", "Previous month"));
      add(header, "span", dateText(month, { month: "long", year: "numeric" }));
      nav(1, t("Следующий месяц", "Next month"));
      const days = add(calendar, "div", null, "dueDays");
      const first = monday(month);
      for (let i = 0; i < 7; i++)
        add(days, "span", dateText(shift(first, i), { weekday: "short" }));
      const today = localDate();
      for (let d = month, end = monthAt(month, 1); d < end; d = shift(d, 1)) {
        const b = button(days, String(Number(d.slice(-2))), () => choose(d));
        if (d === month)
          b.style.gridColumn = String(weekDay(year(d), day(year(d), d)));
        b.dataset.date = d;
        if(config.min && d<config.min)b.disabled=true;
        b.setAttribute("aria-label", dateText(d, { dateStyle: "long" }));
        b.setAttribute("aria-pressed", String(d === value));
        if (d === today) b.setAttribute("aria-current", "date");
      }
    }
    close();
    return () => value;
  }
  function taskOptions(parent, item, project, date, draft, onChange) {
    function tool(icon, label) {
      const control = button(parent, "", () => show(control), label);
      control.setAttribute("aria-label", label);
      control.setAttribute("aria-expanded", "false");
      glyph(control, icon);
      add(control, "span");
      const fields = add(parent, "div", null, "taskFields");
      fields.hidden = true;
      fields.setAttribute("role", "group");
      fields.setAttribute("aria-label", label);
      return add(fields, "div", null, "optionFields");
    }
    function show(control, force = false) {
      const same = floating?.control === control;
      if (same && force) return;
      closeFields();
      if (same) return;
      const fields = control.nextElementSibling;
      const rect = control.closest(".dock").getBoundingClientRect();
      const below = innerHeight - rect.bottom;
      floating = { fields, control, above: below < 270 && rect.top > below };
      // Freeze the trigger while editing so a long range or price cannot
      // wrap the toolbar and move the open popover away from the pointer.
      control.style.width = control.offsetWidth + "px";
      fields.hidden = false;
      control.setAttribute("aria-expanded", "true");
      placeFields();
      if (!force)
        fields
          .querySelector(".amountField input, .timeRange:not([hidden]) input")
          ?.focus({ preventScroll: true });
    }
    const people = taskPeople(parent, item, draft);
    const panel = tool("clock", t("Время и срок", "Time and deadline"));
    parent.append(project);
    const folder = taskSelect(
      project,
      project.options.length > 7 ? t("Найти проект", "Find project") : "",
    );
    glyph(folder, "folder");
    folder.hidden = project.options.length < 2;

    const payment = tool("money", t("Сумма", "Amount"));
    const range = add(panel, "div", null, "timeRange full");
    glyph(range, "clock");
    const time = simpleInput(
      range,
      t("Время", "Time"),
      dayParts[item.part] ||
        (item.approx && item.time ? "≈ " : "") + (timeRange(item) || ""),
    );
    time.placeholder = t("Утром или в 9:00", "Morning or 9:00");
    time.autocomplete = "off";
    const startOnly = add(range, "span", t("Только начало", "Start only"));
    const clear = button(range, "", () => {
      const [start, finish] = parts();
      setTime(finish && start ? prefix() + start : "");
    });
    glyph(clear, "dismiss");
    const quick = add(panel, "div", null, "quickTimes full");
    quick.onpointerdown = (e) => {
      if (e.target.closest("button")) e.preventDefault();
    };
    const aliases = new Map([
      ["утром", "morning"],
      ["утро", "morning"],
      ["morning", "morning"],
      ["днем", "afternoon"],
      ["день", "afternoon"],
      ["afternoon", "afternoon"],
      ["вечером", "evening"],
      ["вечер", "evening"],
      ["evening", "evening"],
    ]);
    const part = () =>
      aliases.get(time.value.trim().toLowerCase().replaceAll("ё", "е")) || "";
    const around = /^(?:примерно|около|around|≈|~)\s*/i;
    const prefix = () => (around.test(time.value.trim()) ? "≈ " : "");
    function parts() {
      if (part()) return ["", ""];
      const raw = time.value
        .trim()
        .replace(around, "")
        .replace(/^(?:в|с|at|from)\s+/i, "")
        .replace(/\s+(?:до|to)\s+/i, "–");
      const [from, to = "", ...extra] = raw.split(/[-–—]/);
      return [
        !from && time.value.trim() ? null : parseTime(from),
        extra.length ? null : parseTime(to),
      ];
    }
    function setTime(value) {
      time.value = value;
      time.focus({ preventScroll: true });
      time.setSelectionRange(value.length, value.length);
      time.dispatchEvent(new Event("input", { bubbles: true }));
      time.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function suggest() {
      const [start, finish] = parts();
      const hasStart = !!start && !finish;
      clear.hidden = !time.value;
      clear.title = finish
        ? t("Убрать окончание", "Remove end time")
        : t("Убрать время", "Clear time");
      clear.setAttribute("aria-label", clear.title);
      startOnly.hidden = !hasStart || finish !== "" || /[-–—]/.test(time.value);
      quick.classList.toggle("endChoices", hasStart);
      quick.replaceChildren();
      if (!time.value.trim()) {
        for (const label of Object.values(dayParts)) {
          button(quick, label, () => setTime(label));
        }
      } else if (hasStart)
        renderTimeChoices(
          quick,
          "",
          (value) => setTime(prefix() + start + "–" + value),
          !ru,
          start,
        );
      if (hasStart && quick.childElementCount) {
        quick.prepend(
          Object.assign(document.createElement("span"), {
            textContent: t("До", "Until"),
          }),
        );
        for (const option of quick.querySelectorAll("button")) {
          option.classList.toggle("chosen", option.textContent === finish);
          option.setAttribute(
            "aria-pressed",
            String(option.textContent === finish),
          );
        }
      }
      quick.hidden = !quick.childElementCount || range.hidden;
    }
    time.oninput = (event) => {
      const raw = time.value;
      if (
        !event.isComposing &&
        !event.inputType?.startsWith("delete") &&
        time.selectionStart === raw.length
      ) {
        // Typing straight through (09001030) is also possible on numeric keypads.
        const joined = raw.match(/^(\d{2}:?\d{2})(\d{1,4})$/);
        if (joined && normalizedTime(joined[1]))
          time.value = normalizedTime(joined[1]) + "–" + joined[2];
        const [start, finish] = parts();
        if (start && /^\d{4}$/.test(time.value)) time.value = start;
        if (start && finish && /[-–—]\d{4}$/.test(time.value))
          time.value = prefix() + start + "–" + finish;
      }
    };
    time.onblur = () => {
      const [start, finish] = parts();
      if (!start || finish === null) return;
      const formatted = prefix() + (finish ? start + "–" + finish : start);
      time.value = formatted;
    };
    time.onclick = () => {
      const separator = time.value.search(/[-–—]/);
      if (separator < 0 || time.selectionStart !== time.selectionEnd) return;
      if (time.selectionStart <= separator)
        time.setSelectionRange(0, separator);
      else time.setSelectionRange(separator + 1, time.value.length);
    };
    const cadence = choiceField(
      panel,
      t("Повтор после выполнения", "Repeat after completion"),
      [
        ["", t("Без повтора", "No repeat")],
        ...(item.routine?[["schedule",t("По расписанию","On schedule")]]:[]),
        ["daily", t("На следующий день", "Next day")],
        ["weekly", t("Через неделю", "In a week")],
        ["monthly", t("Через месяц", "In a month")],
      ],
      item.cadence || "",
    );
    taskSelect(cadence);
    const due = deadlineField(panel, item.due, date);
    const money = amountField(payment, item.money);
    function previewAmount(match) {
      const key = match && match.currency + match.cents;
      if (key !== draft.moneyOverride) delete draft.moneyOverride;
      if (match && !draft.moneyOverride) {
        draft.beforeAmount ??= money.snapshot();
        money.setAmount({
          raw: String(Math.abs(match.cents) / 100),
          income: match.cents > 0,
          currency: match.currency,
        });
      } else if (draft.beforeAmount) {
        money.setAmount(draft.beforeAmount);
        delete draft.beforeAmount;
      } else return;
      updateTools();
    }
    function manualAmount() {
      const match = draft.parsedTitle.money;
      if (match) draft.moneyOverride = match.currency + match.cents;
      delete draft.beforeAmount;
    }
    payment.addEventListener("input", manualAmount);
    payment.addEventListener("change", manualAmount);
    function sync() {
      suggest();
      time.setCustomValidity("");
    }
    panel.addEventListener("input", sync);
    for (const group of [panel, payment]) {
      group.addEventListener(
        "invalid",
        () => show(group.parentElement.previousElementSibling, true),
        true,
      );
    }
    // Preview the time in the same control used for manual edits. Keep the
    // original clock value so deleting a phrase also undoes its effect.
    function preview(parsed) {
      previewAmount(parsed.money);
      const match = parsed.timing;
      const hint = match && (dayParts[match.part] || match.time);
      if (hint !== draft.override) delete draft.override;
      if (hint && draft.override !== hint) {
        if (draft.beforeHint !== undefined && time.value === hint) return;
        draft.beforeHint ??= time.value;
        time.value = hint;
      } else if (draft.beforeHint !== undefined) {
        time.value = draft.beforeHint;
        delete draft.beforeHint;
      } else return;
      sync();
      updateTools();
    }
    time.addEventListener("input", () => {
      const match = draft.parsedTitle.timing;
      if (match) draft.override = dayParts[match.part] || match.time;
      delete draft.beforeHint;
    });
    function mark(group, text) {
      const control = group.parentElement.previousElementSibling;
      control.classList.toggle("filled", !!text);
      control.querySelector("span").textContent = text || "";
      control.title = [control.getAttribute("aria-label"), text]
        .filter(Boolean)
        .join(" · ");
    }
    function updateTools() {
      mark(
        panel,
        [
          time.value,
          cadence.value && cadence.selectedOptions[0]?.text,
          due() &&
            t("до ", "by ") +
              dateText(due(), { day: "numeric", month: "short" }),
        ]
          .filter(Boolean)
          .join(" · "),
      );

      const cost = money.read(false, false);
      mark(payment, cost ? price(cost) : "");
      folder.classList.toggle("filled", !!project.value);
      if (floating && parent.contains(floating.fields)) placeFields();
    }
    parent.oninput = updateTools;
    parent.onchange = () => {
      updateTools();
      onChange();
    };
    updateTools();
    sync();
    return {
      preview,
      read,
      previewPeople: people.preview,
      clock: panel.parentElement,
      money: payment.parentElement,
    };
    function read(validate = true) {
      const [value, until] = parts();
      if (
        value === null ||
        until === null ||
        (until && (!value || until <= value))
      ) {
        if (!validate) return;
        time.setCustomValidity(
          value === null || until === null
            ? t(
                "Напишите «утром» или укажите время, например 9:30",
                "Enter morning or a time like 9:30",
              )
            : !value
              ? t("Укажите начало", "Enter a start time")
              : t(
                  "Окончание должно быть позже начала",
                  "End must be after start",
                ),
        );
        time.reportValidity();
        return;
      }
      const cost = money.read(false, validate);
      if (cost === undefined) return;
      return {
        money: cost,
        time: value,
        approx: !!prefix(),
        part: part(),
        endTime: until,
        ...people.read(),
        minutes: until ? 0 : item.minutes || 0,
        cadence: cadence.value,
        ...(item.routine && cadence.value!=="schedule"?{routine:undefined}:{}),
        due: due(),
      };
    }
  }
  function readJournal(barParent, reader) {
    reader.className = "reader";
    const bar = add(barParent, "div", null, "readerBar");
    const search = add(bar, "input");
    search.type = "search";
    search.placeholder = t("Найти в дневнике", "Search journal");
    search.setAttribute("aria-label", search.placeholder);
    const filters = add(bar, "nav", null, "switches horizons");
    const ranges = [
      ["all", t("Все записи", "All entries")],
      ["week", t("Неделя", "Week")],
      ["month", t("Месяц", "Month")],
    ];
    let range = "all",
      anchor = selected;
    const buttons = ranges.map(([id, name]) =>
      button(filters, name, () => {
        range = id;
        draw();
      }),
    );
    const pager = add(bar, "div", null, "pager");
    const feed = add(reader, "div", null, "feed");
    function draw() {
      const entries = Object.keys(model.notes)
        .filter((d) => model.notes[d]?.trim())
        .sort()
        .reverse();
      dialog.scrollTop = 0;
      feed.replaceChildren();
      pager.replaceChildren();
      buttons.forEach((b, i) =>
        b.setAttribute("aria-pressed", String(range === ranges[i][0])),
      );
      const start =
        range === "week" ? monday(anchor) : anchor.slice(0, 7) + "-01";
      const end =
        range === "week"
          ? shift(start, 6)
          : shift(shift(start, 32).slice(0, 7) + "-01", -1);
      if (range !== "all") {
        roundAction(
          pager,
          "previousWeek",
          t("Раньше", "Earlier"),
          () => {
            anchor = shift(start, -1);
            draw();
          },
        );
        add(
          pager,
          "span",
          range === "week"
            ? dateText(start) +
                (year(start) !== year(end) ? ", " + year(start) : "") +
                " – " +
                dateText(end) +
                ", " +
                year(end)
            : dateText(start, { month: "long", year: "numeric" }),
        );
        roundAction(
          pager,
          "nextWeek",
          t("Позже", "Later"),
          () => {
            anchor = shift(end, 1);
            draw();
          },
        );
      }
      const q = search.value.trim();
      const match = q
        ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu")
        : null;
      let count = 0;
      for (const d of entries) {
        if (range !== "all" && (d < start || d > end)) continue;
        const text = model.notes[d];
        if (match && text.search(match) < 0) continue;
        count++;
        const entry = add(feed, "div", null, "page");
        button(
          entry,
          dateText(d, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          }),
          () => {
            const top = dialog.scrollTop;
            feed.replaceChildren();
            add(
              feed,
              "h2",
              dateText(d, {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              }),
            );
            const editor = field(
              feed,
              t("Дневник", "Journal"),
              model.notes[d],
              (value) => editDay(d, value),
            );
            editor.className = "readerEditor";
            const done = button(feed, t("К записям", "Back to entries"), () => {
              draw();
              dialog.scrollTop = top;
            });
            editor.onkeydown = (e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                done.click();
              }
            };
            dialog.scrollTop = 0;
            editor.focus({ preventScroll: true });
          },
          t("Открыть запись", "Open entry"),
        );
        const prose = add(entry, "div", null, "prose");
        let pos = 0;
        if (match)
          for (const hit of text.matchAll(match)) {
            prose.append(text.slice(pos, hit.index));
            add(prose, "mark", hit[0]);
            pos = hit.index + hit[0].length;
          }
        prose.append(text.slice(pos));
      }
      if (page && !count) {
        if (q) emptyView(feed, "search", t("Записей не найдено", "No matching entries"), "",
          [[t("Сбросить поиск", "Clear search"), () => { search.value = ""; draw(); search.focus(); }]]);
        else if (!entries.length) {
          bar.hidden = true;
          emptyView(feed, "book", t("Дневник пока пуст", "Your journal is empty"),
            t("Запишите, как прошёл день. Запись останется в дневнике и в ленте.", "Write about your day. Entries appear here and in the feed."),
            [[t("Написать о сегодняшнем дне", "Write about today"), () => startEntry(localDate(), "note"), "note"]]);
        } else emptyView(feed, "book", t("За этот период нет записей", "No entries in this period"), "",
          [[t("Все записи", "All entries"), () => { range = "all"; draw(); }]]);
      } else if (!count)
        add(
          feed,
          "div",
          q
            ? t("Совпадений нет", "No matches")
            : t("Здесь пока нет записей.", "No entries yet."),
          "empty",
        );
    }
    search.oninput = draw;
    draw();
  }
  const exitButton = button(header, "×", close, t("Закрыть", "Close"));
  exitButton.className = "exitPlanner";
  exitButton.hidden = !!page;
  function refresh() {
    index = workspaceIndex([], model);
    moveLegacyNotes();
    changed();
    render();
  }
  function roundAction(parent, icon, label, handler) {
    const control = button(parent, "", handler, label);
    control.setAttribute("aria-label", label);
    control.className = "roundAction " + icon;
    glyph(control, icon);
    return control;
  }
  // Insert the editor where the new item belongs, keeping the same day in view.
  function placeEditor(card, dock, kind) {
    const agenda = card.querySelector(".dayAgenda");
    if (kind === "event") {
      const schedule = agenda.querySelector(".appointments");
      if (page && mode === "stream") agenda.querySelector(".agendaDivider").after(dock);
      else if (schedule) schedule.after(dock);
      else agenda.prepend(dock);
    } else if (kind === "task") {
      agenda.insertBefore(
        dock,
        agenda.querySelector(
          ".projectGroup",
        ),
      );
    } else if (kind === "note") card.append(dock);
    else agenda.after(dock);
    dock.dataset.kind = kind || "";
  }
  function parseTime(value) {
    return value.trim() ? normalizedTime(value.trim()) || null : "";
  }
  function timeRange(item) {
    return item.endTime && item.time
      ? item.time + "–" + item.endTime
      : item.time;
  }
  function calendarEvent(source, dock, trigger, existing) {
    const card = dock.closest(".dayContent");
    if (!existing) placeEditor(card, dock, "event");
    const draftKey = "event:" + source + (existing ? ":" + existing.id : "");
    const bar = existing ? trigger.closest(".appointment") : dock.querySelector(".dayActions");
    bar.hidden = true;
    const form = add(dock, "form", null, "calendarEvent");
    form.setAttribute("aria-label", t("Событие", "Event"));
    const heading = existing ? add(form, "div", null, "eventHeading") : form;
    if (existing) form.style.setProperty("--event-color", bar.style.getPropertyValue("--event-color"));
    const title = add(heading, "input");
    if (existing && topic(existing) === 6)
      add(form, "small", birthdayLabel(existing, year(source), lang), "eventKind");
    title.placeholder = t("Название события", "Event name");
    title.setAttribute("aria-label", title.placeholder);
    title.required = true;
    title.maxLength = 60;
    const draft = drafts.get(draftKey) || existing || {};
    title.value = draft.name || "";
    const error = add(form, "div");
    error.setAttribute("role", "alert");
    const actions = add(form, "div", null, "eventActions");
    const clock = add(actions, "label", null, "eventClock");
    glyph(clock, "clock");
    const time = add(clock, "input");
    time.inputMode = "numeric";
    time.autocomplete = "off";
    time.placeholder = t("Время", "Time");
    time.value = draft.time || "";
    time.setAttribute("aria-label", t("Время", "Time"));
    function validateTime() {
      const value = parseTime(time.value);
      const invalid = value === null;
      time.setAttribute("aria-invalid", String(invalid));
      error.textContent = invalid
        ? t(
            "Введите время от 00:00 до 23:59",
            "Enter a time from 00:00 to 23:59",
          )
        : "";
      if (!invalid) time.value = value;
      return !invalid;
    }
    time.onblur = validateTime;
    if (existing?.weekdays?.length || existing?.annual)
      add(form, "small", t("Изменится вся серия", "Changes apply to the entire series"));
    else if (!store.preview)
      add(form, "small", t("Событие увидит вся семья", "Everyone in your family will see this event"));
    if (existing?.timeZone) add(form, "small", existing.timeZone);
    function cancel() {
      if (title.disabled) return;
      // The standalone dialog keeps its unsent entry when its editor is folded.
      if (page) drafts.delete(draftKey);
      form.remove();
      if (!existing) placeEditor(card, dock);
      bar.hidden = false;
      trigger.focus({ preventScroll: true });
    }
    roundAction(actions, "dismiss", t("Отмена", "Cancel"), cancel);
    const save = roundAction(
      actions,
      "confirm",
      existing ? t("Сохранить", "Save") : store.preview
        ? t("Добавить", "Add")
        : t("В семейный календарь", "Add to family calendar"),
    );
    save.type = "submit";
    function sync() {
      drafts.set(draftKey, { name: title.value, time: time.value });
      save.disabled = !title.value.trim();
    }
    form.oninput = () => {
      error.textContent = "";
      time.removeAttribute("aria-invalid");
      sync();
    };
    save.disabled = !title.value.trim();
    form.onkeydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (save.disabled) return;
      const name = title.value.trim();
      if (!name || name.length > 60) {
        error.textContent = t(
          "Название должно быть от 1 до 60 символов",
          "Use 1–60 characters",
        );
        title.focus();
        return;
      }
      if (!validateTime()) {
        time.focus();
        return;
      }
      const target = source;
      const y = year(target),
        a = day(y, target);
      const plan = {
        name,
        a,
        b: a,
        category: 4,
        c: 0,
        kind: 0,
        ...(time.value ? { time: time.value } : {}),
      };
      for (const el of form.elements) el.disabled = true;
      try {
        if (page) await globalThis.planimo.calendarSaved?.();
        calendar = existing
          ? await store.editFamilyEvent(y, existing, name, time.value)
          : await store.addFamilyEvent(y, plan);
      } catch (err) {
        for (const el of form.elements) el.disabled = false;
        error.textContent = err.status === 409
          ? t("Событие изменилось. Откройте его заново.", "The event changed. Open it again.")
          : t("Не удалось сохранить событие. Попробуйте ещё раз.", "Could not save event. Try again.");
        return;
      }
      cache.clear();
      window.dispatchEvent(new Event("hourzo-sync"));
      drafts.delete(draftKey);
      if (dock.isConnected && existing) {
        render();
        const updated = [...body.querySelectorAll(".eventText")].find(
          (el) => el.dataset.event === draftKey,
        );
        updated?.focus({ preventScroll: true });
        updated?.scrollIntoView({ block: "nearest" });
      } else if (dock.isConnected) showSavedDay(target, "calendar");
      else if (inFeed() && !dialog.classList.contains("writing"))
        render();
    };
    title.focus({ preventScroll: true });
    form.scrollIntoView({ block: "nearest" });
  }
  function showSavedDay(date, icon) {
    render();
    const trigger = body
      .querySelector(`.dock[data-date="${date}"] .dayActions .${icon}`)
      ?.closest("button");
    trigger?.focus({ preventScroll: true });
    trigger?.scrollIntoView({ block: "nearest" });
  }
  const drafts = await draftBook(store.composerDraft, () => {
    status.textContent = t("Не удалось сохранить черновик на устройстве", "Could not save this draft on the device");
  });
  function entry(parent, hint, submit, key = "newProject") {
    const form = add(parent, "form"),
      input = add(form, "input");
    form.dataset.entry = key;
    input.value = drafts.get(key) || "";
    input.oninput = () => {
      if (input.value.trim()) drafts.set(key, input.value);
      else drafts.delete(key);
    };
    input.placeholder = hint;
    input.setAttribute("aria-label", hint);
    input.autocomplete = "off";
    const submitButton = add(form, "button", "+");
    submitButton.title = t("Добавить", "Add");
    form.onsubmit = (e) => {
      e.preventDefault();
      if (input.value.trim()) {
        drafts.delete(key);
        submit(input.value.trim());
        if (parent === quickBar || (page && !form.isConnected)) return;
        const next = [...body.querySelectorAll("form")].find(
          (f) => f.dataset.entry === key,
        );
        if (next) next.querySelector("input").focus();
        else if (key === "newProject")
          body.querySelector("section form input")?.focus();
      } else input.focus();
    };
    return form;
  }
  function moveDraggedTask(key) {
    if (mode === "planning") {
      const task = drag;
      drag = null;
      movePlanned(task, key);
      return;
    }
    rememberMove(drag, key);
    drag.slot = key;
    drag = null;
    refresh();
  }
  function highlightTarget(cell) {
    const old = document.querySelector("#board .taskTarget");
    if (old === cell) return;
    old?.classList.remove("taskTarget");
    cell?.classList.add("taskTarget");
  }
  if (page) {
    const board = document.querySelector("#board");
    const options = { signal: lifetime.signal };
    // Event bars span multiple cells. Hit test the date behind the bar.
    function target(e) {
      if (!drag) return;
      const track = e.target.closest("#board .track");
      return (
        track &&
        [...track.querySelectorAll(".day[data-date]")].find((cell) => {
          const rect = cell.getBoundingClientRect();
          return e.clientX >= rect.left && e.clientX < rect.right;
        })
      );
    }
    board.addEventListener(
      "dragover",
      (e) => {
        if (!drag) return;
        const cell = target(e);
        highlightTarget(cell);
        if (cell) e.preventDefault();
      },
      options,
    );
    board.addEventListener(
      "dragleave",
      (e) => {
        if (drag && !board.contains(e.relatedTarget)) highlightTarget(null);
      },
      options,
    );
    board.addEventListener(
      "drop",
      (e) => {
        const cell = target(e);
        highlightTarget(null);
        if (!cell) return;
        e.preventDefault();
        const date = cell.dataset.date;
        if (mode === "stream") selected = date;
        moveDraggedTask(date);
      },
      options,
    );
  }
  function drop(el, key) {
    el.ondragover = (e) => {
      if (drag) {
        e.preventDefault();
        el.classList.add("over");
      }
    };
    el.ondragleave = () => el.classList.remove("over");
    el.ondrop = (e) => {
      e.preventDefault();
      if (drag) moveDraggedTask(key);
    };
  }
  const inbox = t("Входящие", "Inbox"),
    later = t("На будущее", "Someday"),
    projects = t("Проекты", "Projects");
  function label(k) {
    if (!k) return t("Без даты", "Unscheduled");
    if (k === "inbox") return inbox;
    if (k === "later") return later;
    if (k.startsWith("m"))
      return dateText(k.slice(1) + "-01", { month: "long", year: "numeric" });
    if (k.startsWith("w"))
      return t("Неделя с ", "Week of ") + dateText(k.slice(1));
    return dateText(k);
  }
  const projectFor = (item) => index.related(item.id, "project")[0]?.item;
  // Keep legacy text until there is a project. The old format recorded no
  // creation date, so don't substitute the scheduled date or today's date.
  function moveLegacyNotes() {
    for (const task of model.items) {
      if (task.type !== "task" || !task.note?.trim()) continue;
      const project = projectFor(task);
      if (!project) continue;
      project.entries ??= [];
      project.entries.push({ date: "", text: task.title + "\n\n" + task.note });
      delete task.note;
    }
  }
  moveLegacyNotes();
  const allProjects = () => model.items.filter((i) => i.type === "project");
  const toast = add(dialog, "div", null, "toast");
  toast.setAttribute("role","status");
  function undoAction(run) {
    return roundAction(toast, "undo", t("Отменить","Undo"), run);
  }
  let hideUndo;
  let undo;
  function checkpoint() {
    const snapshot = structuredClone(model);
    undo = () => {
      undo = null;
      toast.replaceChildren();
      model = snapshot;
      if (!["stream","projects","tasks","later","review","journal","planning"].includes(mode) &&
          !model.items.some(i=>i.id===mode)) mode="stream";
      refresh();
    };
  }
  function panel(label) {
    const sheet=add(dialog,"dialog",null,"flowPanel");
    sheet.setAttribute("aria-label",label);
    const top=add(sheet,"div",null,"flowHead");
    add(top,"strong",label);
    roundAction(top,"dismiss",t("Закрыть","Close"),()=>sheet.close());
    sheet.onclose=()=>sheet.remove();
    sheet.showModal();
    return sheet;
  }
  function bulk(first) {
    const sheet=panel(t("Выбрать задачи","Select tasks"));
    const actions=add(sheet,"div",null,"flowTools");
    const selection=new Set([first]);
    const items=[...new Set([...dialog.querySelectorAll(".feedTask")].map(line=>index.get(line.dataset.taskId)).filter(Boolean))];
    const secondary=add(sheet,"div");
    function apply(change) {
      if(!selection.size)return;
      checkpoint();
      for(const item of selection) change(item);
      sheet.close();
      refresh();
    }
    const complete=button(actions,t("Выполнить","Complete"),()=>apply(item=>{
      if(!item.done) model=setTaskDone(model,item,true,index);
    }));
    button(actions,t("Перенести","Move"),()=>{
      secondary.replaceChildren();
      calendarChoice(secondary,t("Перенести на дату","Move to date"),"",slot=>{
        if(slot)apply(i=>{i.slot=slot;delete i.rank});
      }).toggle.click();
    });
    button(actions,t("Проект","Project"),()=>{
      secondary.replaceChildren();
      for(const [id,name] of projectOptions(t("Без проекта","No project"))){
        const option=button(secondary,name,()=>apply(i=>assignProject(i,id)));
        glyph(option,"folder");
      }
    });
    function sync() {
      complete.disabled=!selection.size || [...selection].some(i=>outgoing(i)||waitingFor(model,i));
    }
    for(const item of items) {
      const label=add(sheet,"label");
      const box=add(label,"input");
      box.type="checkbox";
      box.checked=selection.has(item);
      label.append(" "+item.title);
      box.onchange=()=>{if(box.checked)selection.add(item);else selection.delete(item);sync()};
    }
    sync();
  }
  function findAnything() {
    closeQuickMenus();
    const sheet=panel(t("Быстрый поиск","Quick search"));
    const query=add(sheet,"input");
    query.type="search";
    query.placeholder=t("Задачи, проекты, заметки","Tasks, projects, notes");
    const results=add(sheet,"div",null,"results");
    function draw(){
      results.replaceChildren();
      const q=query.value.trim().toLowerCase();
      function option(title,kind,run,extra="") {
        if(!title || !(title+" "+extra).toLowerCase().includes(q))return;
        const b=button(results,title.slice(0,100),()=>{sheet.close();run()});
        add(b,"small",kind);
      }
      option(t("Сегодня","Today"),"↵",()=>openSection("stream"));
      option(t("Добавить задачу","Add task"),"+",()=>{openSection("stream");focusEntry()});
      for(const project of recentProjects()){
        option(project.title,projects,()=>openProject(project),project.why);
        if(q) for(const note of project.entries||[])
          option(note.text,project.title,()=>openDocument(dialog,null,project,note,render));
      }
      if(!q)return;
      for(const item of model.items)if(item.type==="task")
        option(item.title,t("Задача","Task"),()=>openDocument(dialog,item,projectFor(item),null,render),
          [item.description,...(item.checklist||[]).map(i=>i.title)].join(" "));
      for(const [date,text] of Object.entries(model.notes))option(text,date,()=>selectInFeed(date));
      if(!results.childElementCount)add(results,"small",t("Ничего не найдено","No results"));
    }
    query.oninput=draw;
    query.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)results.querySelector("button")?.click()};
    draw();
    query.focus();
  }
  const recentProjects=()=>allProjects().filter(p=>!p.archived).sort((a,b)=>
    Number(!!inFocus(b))-Number(!!inFocus(a)) || (recent.indexOf(a.id)+1||999)-(recent.indexOf(b.id)+1||999));
  let recent=[];
  if(page)window.addEventListener("keydown",e=>{
    if((e.metaKey||e.ctrlKey) && e.code==="KeyK" && !closeDocument && !root.querySelector("dialog[open]")){
      e.preventDefault();
      e.stopPropagation();
      findAnything();
    }
  },{capture:true,signal});
  function calendarChoice(parent, label, initial, apply, min="") {
    const holder=add(parent,"div",null,"calendarChoice");
    const read=deadlineField(holder,initial,localDate(),{label,min});
    const toggle=holder.querySelector(".dueField");
    toggle.onchange=()=>apply(read());
    return {holder,toggle,read};
  }

  function routineEditor(item) {
    const sheet=panel(t("Повтор и напоминания","Repeat and reminders"));
    sheet.classList.add("routineSheet");
    const head=sheet.querySelector(".flowHead");
    const close=head.querySelector("button");
    head.prepend(close);
    head.querySelector("strong").textContent=item.title;
    const save=roundAction(head,"confirm",t("Сохранить","Save"),commit);
    const main=add(sheet,"div",null,"routineMain");
    const choices=add(sheet,"div",null,"routineOptions");
    const labels=new Map([
      ["",t("Без повтора","No repeat")],
      ["every",t("Каждый день","Every day")],
      ["days",t("По дням недели","On weekdays")],
      ["interval",t("С интервалом","At intervals")],
      ["daily",t("Через день","After one day")],
      ["weekly",t("Через неделю","After one week")],
      ["monthly",t("Через месяц","After one month")],
    ]);
    let kind=item.routine?(item.routine.days?"days":item.routine.interval===1?"every":"interval"):item.cadence||"";
    const rule=button(main,t("Повтор","Repeat"),()=>showOptions(true));
    rule.className="routineLine";
    glyph(rule,"repeat");
    const summary=add(rule,"span");
    glyph(summary,"chevronDown");
    const value=add(summary,"span");
    const weekdays=add(main,"div",null,"routineDays");
    const selected=new Set(item.routine?.days||[1,2,3,4,5]);
    for(let i=1;i<=7;i++){
      const d=new Date(2024,0,i);
      const b=button(weekdays,d.toLocaleDateString(lang,{weekday:"short"}),()=>{
        if(selected.size===1 && selected.has(i))return;
        if(!selected.delete(i))selected.add(i);
        b.setAttribute("aria-pressed",String(selected.has(i)));
      });
      b.setAttribute("aria-label",d.toLocaleDateString(lang,{weekday:"long"}));
      b.setAttribute("aria-pressed",String(selected.has(i)));
    }
    const interval=add(main,"div",null,"routineLine intervalRow");
    add(interval,"span",t("Интервал в днях","Interval in days"));
    const less=button(interval,"−",()=>change(-1));
    const number=add(interval,"input");
    number.inputMode="numeric";
    number.setAttribute("aria-label",t("Дней","Days"));
    number.maxLength=3;
    number.value=item.routine?.interval||2;
    button(interval,"+",()=>change(1));
    function change(delta){
      number.value=Math.min(365,Math.max(1,(Math.trunc(number.value)||1)+delta));
      less.disabled=number.value==="1";
    }
    number.onblur=()=>change(0);
    const today=localDate();
    const pause=calendarChoice(main,t("Пауза до","Pause until"),item.routine?.resume>today?item.routine.resume:"",()=>{},today);
    const reminders=add(main,"div",null,"routineReminders");
    const times=add(reminders,"div",null,"routineTimes");
    const more=button(reminders,t("Добавить напоминание","Add reminder"),()=>time("",true));
    more.className="routineLine addAlert";
    glyph(more,"plus");
    const error=add(main,"small");
    error.setAttribute("role","alert");
    function time(clock,focus){
      const row=add(times,"div",null,"routineLine alertRow");
      glyph(row,"bell");
      add(row,"span",t("Напомнить","Remind me"));
      const input=add(row,"input");
      input.inputMode="numeric";
      input.maxLength=5;
      input.placeholder="09:00";
      input.value=clock;
      input.setAttribute("aria-label",t("Время напоминания","Reminder time"));
      input.onfocus=()=>input.select();
      input.oninput=()=>{error.textContent=""};
      input.onblur=()=>{input.value=parseTime(input.value)||input.value};
      input.onkeydown=e=>{
        if(e.key==="Enter"){e.preventDefault();input.blur();save.focus()}
      };
      roundAction(row,"dismiss",t("Убрать напоминание","Remove reminder"),()=>{
        row.remove();more.hidden=false;error.textContent="";
      });
      more.hidden=times.children.length>=6;
      if(focus){input.value="09:00";input.focus();input.select()}
    }
    for(const clock of item.alertTimes||[])time(clock,false);
    function showOptions(open) {
      main.hidden=save.hidden=open;
      choices.hidden=!open;
      rule.setAttribute("aria-expanded",String(open));
      if(open) {
        choices.replaceChildren();
        for(const [key,name] of labels){
          if(key==="daily")add(choices,"small",t("После выполнения","After completion"));
          const b=button(choices,name,()=>{
            kind=key;showOptions(false);rule.focus({preventScroll:true});
          });
          b.setAttribute("aria-pressed",String(kind===key));
          if(kind===key)glyph(b,"confirm");
        }
        choices.querySelector('[aria-pressed=true]').focus({preventScroll:true});
      } else {
        value.textContent=labels.get(kind);
        weekdays.hidden=kind!=="days";
        interval.hidden=kind!=="interval";
        pause.holder.hidden=!["days","every","interval"].includes(kind);
      }
    }
    showOptions(false);
    close.onclick=()=>choices.hidden?sheet.close():showOptions(false);
    sheet.oncancel=e=>{if(!choices.hidden){e.preventDefault();showOptions(false)}};
    function commit(){
      const clocks=new Set();
      for(const input of times.querySelectorAll("input")){
        const clock=parseTime(input.value);
        if(!clock){
          error.textContent=t("Укажи время, например 09:30","Enter a time, e.g. 09:30");
          input.focus();return;
        }
        clocks.add(clock);
      }
      change(0);
      checkpoint();
      item.alertTimes=[...clocks].sort();
      if(!pause.holder.hidden){
        const start=item.routine?.start || (/^\d{4}-/.test(item.slot)?item.slot:today);
        item.routine={start,resume:pause.read(),...(kind==="days"?{days:[...selected]}:{interval:kind==="every"?1:Number(number.value)})};
        item.slot=occurrence(item.routine,today);
        item.cadence="schedule";
      }else{
        delete item.routine;
        item.cadence=kind;
        if(item.alertTimes.length && !/^\d{4}-/.test(item.slot))item.slot=today;
      }
      sheet.close();refresh();
    }
  }
  function moveChoice(item) {
    const sheet=panel(t("Перенести","Move to"));
    const pick=slot=>{
      sheet.close();
      checkpoint();
      rememberMove(item,slot);
      item.slot=slot;
      refresh();
    };
    button(sheet,t("Сегодня","Today"),()=>pick(localDate()));
    button(sheet,t("Завтра","Tomorrow"),()=>pick(shift(localDate(),1)));
    button(sheet,inbox,()=>pick("inbox"));
    calendarChoice(sheet,t("Другая дата","Other date"),"",pick);
  }
  function rankTask(item,target,after) {
    if(!target || target.slot!==item.slot || target===item) return;
    const group=model.items.filter(i=>i.type==="task" && i.slot===item.slot).sort(byTime);
    if(reorder(group,item,target,after)) {
      checkpoint();
      group.forEach((i,rank)=>i.rank=rank);
      refresh();
    }
  }
  dialog.addEventListener("keydown",e=>{
    if(e.defaultPrevented || e.isComposing || root.querySelector("dialog[open]"))return;
    if((e.metaKey||e.ctrlKey) && e.code==="KeyZ" && !e.shiftKey && undo &&
        !e.target.closest("input:not([type=checkbox]),textarea,[contenteditable]") && !closeDocument){
      e.preventDefault();
      undo();
    }
    if(e.code==="Space" && !e.target.closest("input,textarea,button,[contenteditable]")){
      const line=e.target.closest(".feedTask");
      if(line){e.preventDefault();line.querySelector(".openTask")?.click();}
    }
  });

  function rememberMove(item, slot) {
    const before = item.slot;
    if (before === slot) return;
    const rank=item.rank;
    delete item.rank;
    clearTimeout(hideUndo);
    toast.textContent = (slot ? label(slot) : t("Без даты","No date")) + " ";
    if (mode !== "planning" && /^[mw]/.test(slot))
      button(toast, t("Открыть дела", "View tasks"), () => {
        selected = slot.startsWith("m") ? slot.slice(1) + "-01" : slot.slice(1);
        horizon = slot.startsWith("m") ? "month" : "week";
        mode = "later";
        toast.replaceChildren();
        render();
      });
    undoAction(() => {
      toast.replaceChildren();
      if (item.slot === slot && model.items.includes(item)) {
        item.slot = before;
        if(rank!=null)item.rank=rank;
        refresh();
      }
    });
    hideUndo = setTimeout(() => toast.replaceChildren(), 5000);
  }
  function taskMenu(line, item) {
    let timer, start;
    function stop() {
      clearTimeout(timer);
    }
    function open(point) {
      stop();
      if (!line.isConnected || dialog.querySelector(".taskMenu[open]")) return;
      closeFields();
      edit(item, line, point);
    }
    line.tabIndex=0;
    const checkbox=line.querySelector("input[type=checkbox]");
    swipe(line,()=>checkbox.click(),()=>moveChoice(item));
    line.addEventListener("dragover",e=>{
      if (!drag || drag===item || drag.slot!==item.slot) return;
      e.preventDefault();
      e.stopPropagation();
      const rect=line.getBoundingClientRect();
      line.dataset.drop=e.clientY>rect.top+rect.height/2?"after":"before";
    });
    line.addEventListener("dragleave",()=>delete line.dataset.drop);
    line.addEventListener("drop",e=>{
      if (!drag || drag===item || drag.slot!==item.slot) return;
      e.preventDefault();
      e.stopPropagation();
      const moving=drag;
      drag=null;
      rankTask(moving,item,line.dataset.drop==="after");
    });
    line.setAttribute("aria-haspopup", "dialog");
    line.setAttribute("aria-keyshortcuts", "Shift+F10");
    line.oncontextmenu = (e) => {
      if (e.target.closest("input:not([type=checkbox]),textarea")) return;
      e.preventDefault();
      open(e.clientX || e.clientY ? e : null);
    };
    line.addEventListener("keydown", (e) => {
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        open();
      }
    });
    line.onpointerdown = (e) => {
      stop();
      if (
        e.pointerType !== "touch" ||
        !e.isPrimary ||
        e.target.closest("input,button") ||
        root.activeElement === e.target
      )
        return;
      start = e;
      timer = setTimeout(() => { navigator.vibrate?.(8); open(e); }, 500);
    };
    line.onpointermove = (e) => {
      if (
        start &&
        Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 8
      )
        stop();
    };
    line.onpointerup = line.onpointercancel = line.onpointerleave = stop;
  }
  function canConvert(task) {
    return !outgoing(task) && !task.nextId && !task.after &&
      !model.items.some(i=>i.after===task.id || i.nextId===task.id ||
        i.entries?.some(n=>n.tasks?.includes(task.id)));
  }
  function assignProject(task, projectId) {
    model.links = model.links.filter(
      (link) => link.source !== task.id || link.kind !== "partOf",
    );
    if (projectId) model = connect(model, task.id, projectId, "partOf");
    else if (!task.slot) task.slot = "later";
  }
  const memberName = id => page?.members?.find(m=>m.userId===id)?.name || t("Семья","Family");
  const recipients = () => (page?.members || []).filter(m => m.userId !== page.uid &&
    m.role !== "viewer" && calendar.devices?.some(d=>d.uid===m.userId && ["browser","phone"].includes(d.kind)));
  const outgoing = item => calendar.assignments?.find(a=>a.from === page?.uid && a.id === item.id);
  async function share(id, before, change, control) {
    control.disabled = true;
    try {
      if (!await flush()) return false;
      calendar = await store.assignTask(id, before, change);
      cache.clear();
      render();
      window.dispatchEvent(new Event("hourzo-updated"));
      return true;
    } catch {
      clearTimeout(hideUndo);
      toast.textContent = t("Не сохранено. Обновите страницу и повторите.","Not saved. Reload and try again.");
      hideUndo = setTimeout(()=>toast.replaceChildren(),5000);
      return false;
    } finally {
      control.disabled = false;
    }
  }
  function delegate(item,recipient) {
    const prior = outgoing(item);
    const sheet=panel(t("Поручить задачу","Assign task"));
    sheet.classList.add("delegation");
    add(sheet,"p",item.title);
    const members=recipients();
    let to=prior?.to || recipient || members[0]?.userId;
    const choices=add(sheet,"div",null,"flowTools");
    choices.setAttribute("role","group");
    choices.setAttribute("aria-label",t("Кому","Assign to"));
    for(const m of members){
      const person=button(choices,m.name,()=>{
        to=m.userId;
        for(const b of choices.children)b.setAttribute("aria-pressed",String(b===person));
        save.disabled=false;
      });
      person.setAttribute("aria-pressed",String(to===m.userId));
    }
    const initial=prior?.slot || (/^\d{4}-/.test(item.slot) ? item.slot : localDate());
    const date=calendarChoice(sheet,t("Дата","Date"),initial,()=>{});
    const reminder=add(sheet,"label",t("Напомнить","Reminder"),"assignmentTime");
    glyph(reminder,"bell");
    const time=add(reminder,"input");
    time.inputMode="numeric";
    time.maxLength=5;
    time.placeholder="—";
    time.value=prior?.time ?? item.time ?? "";
    time.onblur=()=>{time.value=parseTime(time.value)||time.value};
    add(sheet,"small",t("Вся семья увидит название, исполнителя, дату, время и статус. Напоминание сработает после синхронизации у получателя, если включены уведомления.",
      "Everyone in the family can see the title, assignee, date, time and status. Reminders require the recipient to sync with notifications enabled."));
    const error = add(sheet,"output");
    const submit = async (change,control) => {
      if (await share(item.id,prior,change,control)) sheet.close();
      else error.textContent = t("Не удалось сохранить поручение.","Could not save assignment.");
    };
    if (prior) button(sheet,t("Отозвать","Withdraw"),event=>submit(null,event.currentTarget));
    const save = button(sheet,t("Поделиться с семьёй","Share with family"),event=>{
      if(!date.read())return date.toggle.click();
      const clock=parseTime(time.value);
      if(clock===null){
        error.textContent=t("Укажи время, например 15:30","Enter a time, e.g. 15:30");
        return time.focus();
      }
      if(to)submit({to,slot:date.read(),time:clock,title:item.title},event.currentTarget);
    });
    save.className="shareTask";
    save.disabled=!members.some(m=>m.userId===to);
  }
  function received(parent, date, exact = false) {
    for (const a of calendar.assignments || []) {
      const overdue = !exact && date === localDate() && a.slot < date && !a.done;
      if (a.to !== page?.uid || (date && a.slot !== date && !overdue)) continue;
      const line = add(parent,"div",null,"assignedRow");
      const check = add(line,"input");
      check.type="checkbox";
      check.checked=a.done;
      check.setAttribute("aria-label",a.title);
      check.onchange = async () => {
        if (!await share(a.id,a,{done:check.checked},check)) check.checked=a.done;
      };
      const text = add(line,"div",a.title);
      add(text,"small",[t("От ","From ")+memberName(a.from),a.slot!==date?label(a.slot):"",a.time].filter(Boolean).join(" · "));
    }
  }
  function edit(task, anchor, point, review) {
    const menu = add(dialog, "dialog", null, "taskMenu");
    menu.setAttribute("aria-label", review?.length > 1 ? t("Выбрано · ", "Selected · ") + review.length : task.title);
    menu.tabIndex = -1;
    menu.onclose = () => menu.remove();
    const project = projectFor(task);
    function apply(slot, repeat = false) {
      if (review) {
        if (reviewTasks(review, slot)) menu.close();
        return;
      }
      const target = repeat
        ? { ...structuredClone(task), id: crypto.randomUUID(), done: false }
        : task;
      if (repeat) {
        delete target.rank;
        if (task.checklist) target.checklist = task.checklist.map(({title})=>({title,done:false}));
        delete target.completed;
        delete target.nextId;
        delete target.money;
        delete target.note;
        model.items.push(target);
        if (project) model = connect(model, target.id, project.id, "partOf");
      } else rememberMove(task, slot);
      target.slot = slot || (project ? "" : "later");
      menu.close();
      refresh();
    }
    function position() {
      const r = point
        ? {
            right: point.clientX + menu.offsetWidth,
            top: point.clientY,
            bottom: point.clientY,
          }
        : anchor.getBoundingClientRect();
      const height = menu.offsetHeight;
      const y =
        r.bottom + height + 6 < innerHeight ? r.bottom + 4 : r.top - height - 4;
      menu.style.left =
        Math.max(
          8,
          Math.min(
            innerWidth - menu.offsetWidth - 8,
            r.right - menu.offsetWidth,
          ),
        ) + "px";
      menu.style.top =
        Math.max(8, Math.min(innerHeight - height - 8, y)) + "px";
      menu.scrollTop = 0;
    }
    function action(icon, label, run, separate = false) {
      const control = button(menu, label, run);
      control.classList.add("menuAction");
      if (separate) control.classList.add("separate");
      if (icon === "trash") control.classList.add("reviewDelete");
      glyph(control, icon);
    }
    function page() {
      menu.replaceChildren();
      menu.focus({ preventScroll: true });
    }
    function back() {
      button(menu, t("Назад", "Back"), quick).className = "separate";
      position();
    }
    function choice(key, name) {
      if (key !== task.slot || review?.some(item => item.slot !== key)) button(menu, name, () => apply(key));
    }
    function dates() {
      page();
      add(menu, "small", t("Перенести", "Move to"));
      button(menu,t("Другая дата","Other date"),()=>{
        const picker=panel(t("Перенести","Move to"));
        const date=calendarChoice(picker,t("Дата","Date"),/^\d{4}-/.test(task.slot)?task.slot:selected,slot=>{
          if(!slot)return;
          picker.close();
          apply(slot);
        });
        date.toggle.click();
      });
      choice(weekKey(selected), label(weekKey(selected)));
      choice(weekKey(shift(selected, 7)), label(weekKey(shift(selected, 7))));
      choice(monthKey(selected), label(monthKey(selected)));
      if (!review) {
        if (page) choice("inbox", inbox);
        choice("later", later);
      }
      if (review) button(menu, t("Без даты", "Unscheduled"), () => apply(""));
      else if (project)
        choice("", t("Без даты в проекте", "Unscheduled in project"));
      back();
    }
    function rename() {
      menu.close();
      anchor.closest(".task").openEditor();
    }
    function chooseProject() {
      page();
      const field = add(menu, "input");
      field.placeholder = t("Найти или создать проект", "Find or create a project");
      field.setAttribute("aria-label", field.placeholder);
      const list = add(menu, "div", null, "projectChoices");
      function select(id) {
        assignProject(task, id);
        menu.close();
        refresh();
      }
      function filter() {
        list.replaceChildren();
        const title = field.value.trim(), query = title.toLowerCase();
        const matches = allProjects().filter(p => p.title.toLowerCase().includes(query));
        for (const p of matches) {
          const option = button(list, p.title, () => select(p.id));
          option.setAttribute("aria-pressed", String(project?.id === p.id));
        }
        if (title && !matches.some(p => p.title.toLowerCase() === query))
          button(list, t("Создать проект «", "Create project “") + title + t("»", "”"), () => {
            const id = crypto.randomUUID();
            model.items.push({ id, type: "project", title });
            select(id);
          });
        if (project && !title) button(list, t("Убрать из проекта", "Remove from project"), () => select(""));
        position();
      }
      field.oninput = filter;
      field.onkeydown = e => {
        if (!e.isComposing && e.key === "Enter" && field.value.trim()) {
          e.preventDefault();
          const options = list.querySelectorAll("button");
          if (options.length === 1) options[0].click();
        }
      };
      back();
      filter();
      field.focus({ preventScroll: true });
    }
    const feed = anchor.classList.contains("feedTask");
    const moreActions=[];
    function secondary(...args) {
      moreActions.push(args);
    }
    function quick() {
      page();
      moreActions.length=0;
      if (feed) {
        action("openItem", t("Открыть задачу", "Open task"), () => {
          menu.close();
          anchor.querySelector(".openTask").click();
        });
        if (store.photos) secondary("photo",t("Добавить фото","Add photos"),()=>{
          menu.close();
          anchor.querySelector(".openTask").click();
          dialog.querySelector(".documentSheet .taskGallery input[type=file]")?.click();
        });
        action("adjust", t("Параметры задачи", "Task settings"), rename);
        if (outgoing(task) || (!task.done && recipients().length))
          action("person",t("Поручить задачу","Assign task"),()=>{ menu.close(); delegate(task); });
        action("taskList", t("Чек-лист", "Checklist"), () => {
          menu.close();
          expandedLists.add(task.id);
          render();
          focusList(task);
        });
        secondary("depends", t("После другой задачи", "After another task"), () => {
          page();
          const choose = item => {
            if (item) task.after = item.id;
            else delete task.after;
            menu.close();
            refresh();
          };
          button(menu, t("Без условия","No prerequisite"), () => choose(null));
          const list = add(menu,"div",null,"projectChoices");
          for (const item of model.items) {
            if (item.type !== "task" || item.done || item === task) continue;
            const seen = new Set([task.id]);
            let parent = item;
            while (parent && !seen.has(parent.id)) {
              seen.add(parent.id);
              parent = index.get(parent.after);
            }
            if (!parent) button(list,item.title,()=>choose(item));
          }
          back();
        });
        action("folder", project ? t("Сменить проект", "Change project") : t("Добавить в проект", "Add to project"), chooseProject, true);
        for (const [kind, label] of [
          ["clock", t("Время и срок", "Time and deadline")],
          ["people", t("Участники", "Participants")],
          ["money", t("Сумма", "Amount")],
        ]) {
          if (kind === "people" && !familyNames.length) continue;
          (kind==="clock"?action:secondary)(kind, label, () => {
            menu.close();
            editProperty(
              anchor.querySelector(".property." + kind) || anchor,
              task,
              kind,
            );
          });
        }
        if(!task.done && !outgoing(task)) {
          action("repeat",t("Повтор и напоминания","Repeat and reminders"),()=>{menu.close();routineEditor(task)});
          if(task.routine)action("nextWeek",t("Пропустить раз","Skip occurrence"),()=>{
            checkpoint();
            task.slot=occurrence(task.routine,shift(task.slot,1));
            for(const step of task.checklist||[])step.done=false;
            menu.close();refresh();
          });
        }
        action("calendar", t("Перенести", "Move to"), moves, true);
        secondary("check",t("Выбрать задачи","Select tasks"),()=>{menu.close();bulk(task)});
        secondary("stream",t("Порядок","Reorder"),()=>{
          page();
          const siblings=[...anchor.parentElement.querySelectorAll(":scope > .feedTask")].map(l=>index.get(l.dataset.taskId)).filter(i=>i?.slot===task.slot);
          const n=siblings.indexOf(task);
          if(n>0) button(menu,t("Выше","Move up"),()=>{menu.close();rankTask(task,siblings[n-1],false)});
          if(n>=0 && n+1<siblings.length) button(menu,t("Ниже","Move down"),()=>{menu.close();rankTask(task,siblings[n+1],true)});
          back();
        });
      } else moves();
      if (review) {
        button(menu, t("Без даты", "Unscheduled"), () => apply(""));
        button(menu, t("Выполнить", "Complete"), () => apply("done")).className = "separate";
        button(menu, t("Удалить", "Delete"), () => apply("delete")).className = "reviewDelete";
        position();
        return;
      }
      if (anchor.classList.contains("taskDue")) {
        position();
        return;
      }
      if (!feed) {
        button(menu, t("Изменить…", "Edit…"), rename).className = "separate";
        button(menu, t("Сумма", "Amount"), () => {
          menu.close();
          editAmount(
            anchor.closest(".task").querySelector("div"),
            task,
            task.money,
          );
        });
      }
      otherActions();
    }
    function moves() {
      if (feed) page();
      const today = localDate(),
        start = monday(today);
      const sat = shift(start, today >= shift(start, 5) ? 12 : 5);
      const mondayDate = shift(start, 7);
      add(menu, "small", t("Перенести", "Move to"));
      if (
        anchor.classList.contains("taskDue") &&
        ![today, shift(today, 1), sat, mondayDate].includes(task.due)
      )
        choice(task.due, label(task.due));
      choice(today, t("Сегодня", "Today"));
      choice(shift(today, 1), t("Завтра", "Tomorrow"));
      if (sat !== shift(today, 1))
        choice(sat, t("Суббота · ", "Saturday · ") + dateText(sat));
      if (mondayDate !== shift(today, 1))
        choice(
          mondayDate,
          t("Понедельник · ", "Monday · ") + dateText(mondayDate),
        );
      button(menu, t("Другие даты и сроки…", "More dates…"), dates);
      if (feed) back();
    }
    function otherActions() {
      const option = feed ? secondary : (_, label, run) => button(menu, label, run);
      if (projectFor(task))
        option("note", t("Заметка в проект", "Project note"), () => {
          menu.close();
          const group = anchor.closest(".projectGroup");
          if (group)
            group.querySelector(".groupTitle .writeProjectNote").click();
          else if (anchor.closest(".dayAgenda")) {
            const line = anchor.closest(".task");
            projectEntry(
              line.parentElement,
              project,
              line,
              line.querySelector(".editableTitle"),
            );
          } else if (quickBar && mode === project.id)
            dialog.querySelector('[data-entry="note"]').click();
          else body.querySelector(".newProjectNote")?.click();
        });
      option("repeat", t("Повторить завтра", "Repeat tomorrow"), () =>
        apply(shift(today, 1), true),
      );
      if (!task.done && canConvert(task))
        option("folder", t("Сделать проектом", "Turn into project"), () => {
          checkpoint();
          task.originalSlot=task.slot;
          if(project)assignProject(task,"");
          if (task.note) {
            (task.entries??=[]).push({ date: "", text: task.note });
            delete task.note;
          }
          if (task.description?.trim()) {
            (task.entries ??= []).push({ date: "", text: task.description });
            delete task.description;
          }
          if (task.money) {
            (task.payments??=[]).push(task.money);
            delete task.money;
          }
          task.type = "project";
          for(const step of task.checklist||[]){
            const child={type:"task",id:crypto.randomUUID(),title:step.title,slot:"",done:step.done};
            model.items.push(child);
            model=connect(model,child.id,task.id,"partOf");
          }
          delete task.checklist;
          delete task.slot;
          delete task.done;
          projectOrigin = null;
          mode = task.id;
          menu.close();
          refresh();
        });
      if(feed) action("moreDots",t("Ещё","More"),()=>{
        page();
        for(const args of moreActions)action(...args);
        back();
      });
      (feed?action:option)("trash", t("Удалить", "Delete"), () => {
        if (outgoing(task)) {
          menu.close();
          delegate(task);
          return;
        }
        if (
          confirm(
            task.money
              ? t("Удалить дело вместе с суммой?", "Delete task and amount?")
              : t("Удалить дело?", "Delete task?"),
          )
        ) {
          if(!task.photos?.length && !task.files?.length)checkpoint();
          model = removeItem(model, task.id);
          menu.close();
          refresh();
        }
      });
      position();
    }
    page();
    menu.showModal();
    quick();
    menu.onclick = (e) => {
      if (e.target !== menu) return;
      const r = menu.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        menu.close();
    };
  }
  function projectNoteAction(container, project) {
    const head = add(container, "div", null, "groupTitle");
    projectLabel(head, project);
    noteButton(head, project, head);
  }
  function noteButton(parent, project, head) {
    const hint = t("Заметка в проект", "Project note") + " · " + project.title;
    const toggle = button(parent, "", open, hint);
    toggle.className = "writeProjectNote";
    toggle.setAttribute("aria-label", hint);
    glyph(toggle, "pencil");
    function open() {
      projectEntry(head.parentElement, project, head, toggle);
    }
  }
  function projectEntry(container, project, head, toggle) {
    const hint = t("Заметка в проект", "Project note") + " · " + project.title;
    const existing = head.nextElementSibling?.querySelector(
      ":scope.quickProjectNote .noteEditor",
    );
    if (existing) return existing.focus();
    const editor = add(container, "div", null, "quickProjectNote");
    head.after(editor);
    const dayBlock = head.closest(".dayEntry,.currentDay,.todayAlongside");
    const date =
      dayBlock?.querySelector(".stamp time")?.dateTime || localDate();
    const note = { date, text: "" };
    const area = noteEditor(add(editor, "div"), {
      label: hint,
      update(value) {
        saveProjectText(project, note, value);
        changed();
      },
      finish: done,
      cancel: done,
    });
    function done() {
      editor.remove();
      if (page && dayBlock && note.text.trim()) {
        const holder = dayBlock.querySelector(".dailyProjectNotes");
        if (holder) showProjectNotes(holder, date);
      }
      toggle.focus({ preventScroll: true });
    }
    roundAction(editor, "confirm", t("Готово", "Done"), done);
    area.focus();
  }

  function rememberText(owner, text) {
    if(!text?.trim())return;
    const history=owner.history??=[];
    if(history[0]?.text===text || (history.length && Date.now()-history[0].at<60000))return;
    history.unshift({text,at:Date.now()});
    let bytes=0;
    owner.history=history.slice(0,8).filter(i=>(bytes+=i.text.length)<=12000);
  }
  function linkedRows(parent,note){
    for(const id of note.tasks||[]){
      const item=index.get(id);
      if(item?.type!=="task")continue;
      const line=add(parent,"div",null,"linkedRow");
      const check=add(line,"input");
      check.type="checkbox";
      check.checked=!!item.done;
      check.disabled=!!(outgoing(item)||waitingFor(model,item));
      check.setAttribute("aria-label",item.title);
      check.onchange=()=>{
        model=setTaskDone(model,item,check.checked,index);
        index=workspaceIndex([],model);
        changed();
        if(!closeDocument)render();
      };
      button(line,item.title,()=>{
        closeDocument?.();
        openDocument(dialog,item,projectFor(item),null,render);
      });
    }
  }
  function cardSteps(parent,task) {
    const steps=add(parent,"div",null,"cardSteps");
    function draw(){
      steps.replaceChildren();
      for(const step of task.checklist||[]){
        const line=add(steps,"div",null,"linkedRow");
        const check=add(line,"input");
        check.type="checkbox";
        check.checked=!!step.done;
        check.setAttribute("aria-label",step.title);
        check.onchange=()=>{
          step.done=check.checked;
          const done=task.checklist.every(i=>i.done);
          if(done!==!!task.done && !outgoing(task) && !waitingFor(model,task)){
            model=setTaskDone(model,task,done,index);
            index=workspaceIndex([],model);
          }
          changed();
        };
        const edit=simpleInput(line,t("Пункт","Item"),step.title);
        edit.oninput=()=>{
          if(edit.value.trim()){ step.title=edit.value.trim();check.setAttribute("aria-label",step.title);changed() }
        };
        edit.onblur=()=>edit.value=step.title;
        roundAction(line,"dismiss",t("Удалить пункт","Remove item"),()=>{
          task.checklist.splice(task.checklist.indexOf(step),1);
          changed();draw();
        });
      }
      const form=add(steps,"form",null,"linkedRow");
      const input=add(form,"input");
      input.placeholder=t("Добавить пункт","Add item");
      const plus=add(form,"button");
      glyph(plus,"plus");
      plus.setAttribute("aria-label",input.placeholder);
      function insert(lines) {
        if(!lines.length)return;
        if(task.done && !outgoing(task))model=setTaskDone(model,task,false,index);
        (task.checklist??=[]).push(...lines.map(title=>({title,done:false})));
        index=workspaceIndex([],model);
        changed();draw();steps.querySelector("form input").focus();
      }
      form.onsubmit=e=>{e.preventDefault();insert(splitLines(input.value))};
      input.onpaste=e=>{
        const lines=splitLines(e.clipboardData.getData("text/plain"));
        if(lines.length>1&&!input.value){e.preventDefault();insert(lines)}
      };
    }
    draw();
    return steps;
  }
  function saveProjectText(project, note, value) {
    if(note.text!==value)rememberText(note,note.text);
    if(!value.trim() && (note.tasks?.length||note.photos?.length||note.files?.length)) value=t("Заметка","Note");
    note.text = value;
    project.entries ??= [];
    const pos = project.entries.indexOf(note);
    if (value.trim() && pos < 0) project.entries.unshift(note);
    if (!value.trim() && pos >= 0) project.entries.splice(pos, 1);
  }

  function newTask(text, slot) {
    return taskFromText(text, slot, familyInEntry, defaultCurrency());
  }
  function taggedProject(name) {
    const existing=allProjects().find(p=>p.title.toLowerCase()===name.toLowerCase());
    if(existing)return existing.id;
    const id=crypto.randomUUID();
    model.items.push({id,type:"project",title:name});
    return id;
  }
  function addFromBar(text,slot, {fixedSlot = false} = {}) {
    const tags=captureTags(text,recipients());
    const task=newTask(tags.title,slot);
    if (fixedSlot) task.slot = slot;
    checkpoint();
    model.items.push(task);
    if(tags.project)assignProject(task,taggedProject(tags.project));
    refresh();
    if(tags.recipient)delegate(task,tags.recipient);
    return task;
  }
  function savedElsewhere(date) {
    clearTimeout(hideUndo);
    toast.replaceChildren();
    button(toast, t("Добавлено · ", "Added · ") + label(date), () => {
      toast.replaceChildren();
      selectInFeed(date);
    });
    hideUndo = setTimeout(() => toast.replaceChildren(), 5000);
  }
  // A full sort on blur would remove the next click target before mouseup.
  let pendingTitleSort = false;
  let titlePointer = false;
  dialog.addEventListener(
    "pointerdown",
    (event) => {
      titlePointer =
        root.activeElement?.matches(".editableTitle") &&
        !!event.target.closest(".feedTask input, .feedTask button, .quickBar button, .stamp button");
    },
    true,
  );
  function releaseTitlePointer() {
    if (!titlePointer) return;
    titlePointer = false;
    // Wait for the native click. Checkbox changes refresh the feed themselves.
    setTimeout(() => {
      if (dialog.isConnected && !floating && !dialog.querySelector(".quickBar>button[aria-expanded=true],.inlineCapture.entering,.dock.editing:not(.quickTask)"))
        finishTitleEdit(root.activeElement);
    }, 0);
  }
  window.addEventListener("pointerup", releaseTitlePointer, { signal });
  window.addEventListener("pointercancel", releaseTitlePointer, { signal });
  function finishTitleEdit(target) {
    if (pendingTitleSort && !titlePointer && !target?.matches(".editableTitle"))
      render();
  }
  // Keep the title node mounted so native selection, caret and wrapping survive editing.
  function editableTitle(parent, line, item, check) {
    const title = add(parent, "span", item.title, "editableTitle");
    title.setAttribute("role", "textbox");
    title.setAttribute("aria-label", t("Название задачи", "Task title"));
    title.contentEditable = "plaintext-only";
    title.enterKeyHint = "done";
    title.onclick = () => {
      line.draggable = false;
    };
    const value = () => title.innerText.trim().replace(/\s*\n+\s*/g, " ");
    function read(text) {
      const parsed = parseTaskTitle(text, {
        today: localDate(),
        currency: item.money?.currency || defaultCurrency(),
      });
      const next = taskParticipants(item, familyInEntry).resolve(parsed.title);
      if (
        next.people.length !== (item.people?.length || 0) ||
        next.people.some((n) => !item.people?.includes(n))
      )
        Object.assign(parsed, next);
      return parsed;
    }
    function preview({ timing, date, money, people } = {}) {
      const meta = parent.querySelector(".taskMeta");
      line.querySelectorAll(".titleHint").forEach((el) => el.remove());
      for (const kind of ["clock", "money", "people"]) {
        const original = line.querySelector("button.property." + kind);
        if (original) original.hidden = false;
      }
      function hint(kind, text, icon) {
        const original = line.querySelector("button.property." + kind);
        if (original) original.hidden = true;
        const el = add(
          meta,
          "span",
          null,
          "titleHint " + (kind === "clock" ? "timeHint" : kind + "Hint"),
        );
        if (original) original.parentElement.before(el);
        else if (kind !== "money") meta.prepend(el);
        if (icon) glyph(el, icon);
        add(el, "span", text);
      }
      if (timing) hint("clock", dayParts[timing.part] || timing.time, "clock");
      if (date && date !== item.slot)
        hint(
          "date",
          dateText(date, {
            day: "numeric",
            month: "short",
            year: year(date) !== year(localDate()) ? "numeric" : undefined,
          }),
          "calendar",
        );
      if (money) hint("money", price(money));
      if (people) {
        const original = line.querySelector("button.property.people");
        if (original) original.hidden = true;
        if (!people.length) return;
        const el = add(
          parent.parentElement,
          "span",
          null,
          "titleHint property people",
        );
        el.title = peopleText(people);
        showPeople(el, people);
      }
    }
    let confirmed = false;
    title.oninput = () => preview(read(value()));
    title.onkeydown = (e) => {
      if (e.isComposing || !["Escape", "Enter"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      confirmed = e.key === "Enter";
      if (!confirmed) title.textContent = item.title;
      title.blur();
    };
    title.onblur = (event) => {
      line.draggable = mode !== "planning" || movable(item);
      const target = event.relatedTarget;
      const next = value();
      title.textContent = next || item.title;
      // Explicit confirmation also repairs titles saved before inline recognition.
      const explicit = confirmed;
      confirmed = false;
      if (!next || (!explicit && next === item.title)) {
        preview();
        return finishTitleEdit(target);
      }
      const parsed = read(next);
      if (next === item.title && parsed.title === next)
        return finishTitleEdit(target);
      const { schedule, money, date, people } = parsed;
      item.title = parsed.title;
      if (!titlePointer) title.textContent = item.title;
      check.setAttribute("aria-label", item.title);
      const move = line.querySelector(".planMove");
      if (move) move.title = move.ariaLabel = t("Запланировать · ", "Schedule · ") + item.title;
      applyTitleFields(item, parsed);
      if (date && date !== item.slot) {
        rememberMove(item, date);
        item.slot = date;
        if (mode === "stream" && focusedDay) selected = date;
      }
      changed();
      if (schedule || money || date || people) pendingTitleSort = true;
      finishTitleEdit(target);
    };
  }
  // Reuse the same controls and validation as quick entry, anchored to a single field.
  function editProperty(control, item, kind) {
    closeFields();
    const temporary = add(dialog, "div", null, "propertyHost");
    const draft = { text: item.title, parsedTitle: {} };
    let fields, read;
    if (kind === "people") {
      fields = add(temporary, "div", null, "taskFields");
      const people = taskPeople(fields, item, draft);
      read = people.read;
    } else {
      const project = choiceField(
        temporary,
        t("Проект", "Project"),
        [["", ""]],
        "",
      );
      const editor = taskOptions(
        temporary,
        item,
        project,
        item.slot,
        draft,
        () => {},
      );
      fields = editor[kind];
      read = () => {
        const values = editor.read();
        if (!values) return;
        if (kind === "money") return { money: values.money };
        const { time, endTime, approx, part, cadence, due, minutes } = values;
        return { time, endTime, approx, part, cadence, due, minutes, ...(item.routine && cadence!=="schedule"?{routine:undefined}:{}) };
      };
    }
    fields.classList.add("propertyPanel");
    fields.dataset.property = kind;
    if (kind === "money") {
      const status = fields.querySelector(".amountStatus");
      const updateStatus = () => {
        const paid = status.getAttribute("aria-pressed") === "true";
        const expense = fields.querySelector(".amountSign").textContent === "−";
        status.dataset.label = paid
          ? status.getAttribute("aria-label")
          : expense
            ? t("Не оплачено", "Unpaid")
            : t("Не получено", "Pending");
      };
      fields.addEventListener("change", updateStatus);
      updateStatus();
    }
    fields.hidden = false;
    const actions = add(fields, "div", null, "propertyActions");
    function save() {
      const patch = read();
      if (!patch) return;
      Object.assign(item, patch);
      closeFields();
      refresh();
    }
    roundAction(actions, "dismiss", t("Отмена", "Cancel"), () =>
      closeFields(true),
    );
    roundAction(
      actions,
      "confirm",
      kind === "money"
        ? t("Сохранить сумму", "Save amount")
        : t("Сохранить", "Save"),
      save,
    );
    fields.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing && e.target.matches("input")) {
        e.preventDefault();
        save();
      }
    };
    const rect = control.getBoundingClientRect();
    floating = {
      control,
      fields,
      temporary,
      above:
        innerHeight - rect.bottom < 290 && rect.top > innerHeight - rect.bottom,
    };
    control.setAttribute("aria-expanded", "true");
    placeFields();
    const input = fields.querySelector(
      ".timeRange input,.amountField input,.taskPeople button",
    );
    input?.focus({ preventScroll: true });
    input?.select?.();
  }
  const familyNames =
    calendar.people || doc.people || globalThis.planimo?.people || [];
  const avatars = familyAvatars(familyNames);
  function showPeople(people, names) {
    for (const person of names.slice(0, 2)) {
      if (familyNames.includes(person)) people.append(avatars(person));
      else add(people, "b", person[0], "familyAvatar");
    }
    if (names.length > 2) add(people, "span", "+" + (names.length - 2));
  }
  function clearProperty(item, kind) {
    const money = kind === "money";
    const before = money
      ? { money: item.money }
      : {
          time: item.time,
          endTime: item.endTime,
          part: item.part,
          approx: item.approx,
        };
    if (money) delete item.money;
    else
      Object.assign(item, { time: "", endTime: "", part: "", approx: false });
    refresh();
    clearTimeout(hideUndo);
    toast.textContent =
      (money
        ? t("Сумма убрана", "Amount removed")
        : t("Время убрано", "Time removed")) + " ";
    undoAction(() => {
      toast.replaceChildren();
      if (
        !model.items.includes(item) ||
        (money ? item.money : item.time || item.part)
      )
        return;
      Object.assign(item, before);
      refresh();
    });
    hideUndo = setTimeout(() => toast.replaceChildren(), 5000);
  }
  function feedTask(name, line, item, check) {
    line.classList.add("feedTask");
    const title = add(name, "div", null, "taskTitle");
    editableTitle(title, line, item, check);
    const duration = item.minutes ? item.minutes + t(" мин", " min") : "";
    const timing = dayParts[item.part] || timeRange(item);
    const meta = [
      !timing ? duration : "",
      item.due
        ? t("до ", "by ") +
          dateText(item.due, { day: "numeric", month: "short" })
        : "",
    ].filter(Boolean);
    const details = add(title, "div", null, "taskMeta");
    function property(kind, text, label) {
      const b = button(
        kind === "people" ? name : add(details, "span", null, "taskValue"),
        text,
        () => editProperty(b, item, kind),
        label,
      );
      b.className = "property " + kind;
      b.setAttribute("aria-label", label + (text ? " · " + text : ""));
      b.setAttribute("aria-expanded", "false");
      if (kind !== "people") {
        const label =
          kind === "clock"
            ? t("Убрать время", "Remove time")
            : t("Убрать сумму", "Remove amount");
        const remove = () => clearProperty(item, kind);
        const clear = button(b.parentElement, "", remove, label);
        clear.className = "clearValue";
        clear.setAttribute("aria-label", label);
        glyph(clear, "dismiss");
        b.onkeydown = (event) => {
          if (event.key !== "Backspace" && event.key !== "Delete") return;
          event.preventDefault();
          event.stopPropagation();
          remove();
        };
      }
      return b;
    }
    if (item.people?.length) {
      const people = property("people", "", peopleText(item.people));
      showPeople(people, item.people);
    }
    if (timing)
      glyph(
        property(
          "clock",
          (item.approx ? "≈ " : "") +
            [timing, duration].filter(Boolean).join(" · "),
          t("Изменить время", "Edit time"),
        ),
        "clock",
      );
    if (item.money)
      property("money", price(item.money), t("Изменить сумму", "Edit amount"));
    if (meta.length) add(details, "small", meta.join(" · "));
    if(item.routine || item.alertTimes?.length){
      const alarm=button(details,item.alertTimes?.length?item.alertTimes[0]+(item.alertTimes.length>1?" +"+(item.alertTimes.length-1):""):"",()=>routineEditor(item));
      glyph(alarm,item.routine?"repeat":"bell");
      alarm.title=t("Повтор и напоминания","Repeat and reminders");
      alarm.setAttribute("aria-label",alarm.title);
      alarm.className="listProgress reminderTime";
      alarm.disabled=!!item.done;
    }
    const shared = outgoing(item);
    if (shared) {
      check.disabled = true;
      const b = button(details,[memberName(shared.to),shared.time,shared.done?t("Готово","Done"):""].filter(Boolean).join(" · "),()=>delegate(item));
      b.className = "listProgress";
      glyph(b,"bell");
    }
    const prerequisite = waitingFor(model,item);
    if (prerequisite && !item.done) {
      line.classList.add("waiting");
      check.disabled = true;
      add(details,"small",t("После · ","After · ")+prerequisite.title);
    }
    if (item.checklist?.length || expandedLists.has(item.id)) {
      const count = item.checklist?.filter(i=>i.done).length || 0;
      const toggle = button(details,count+"/"+(item.checklist?.length || 0),()=>{
        if (!expandedLists.delete(item.id)) expandedLists.add(item.id);
        render();
      });
      toggle.className = "listProgress checklistCount";
      toggle.setAttribute("aria-expanded",String(expandedLists.has(item.id)));
      glyph(toggle,"taskList");
    }
    const project = projectFor(item);
    if (project && (project.id !== mode || line.closest(".todayAlongside")) && !line.closest(".projectGroup")) {
      const wrap = add(details, "span", null, "taskProject");
      details.prepend(wrap);
      // Keep the project and a single time together with the checklist count.
      // Keep richer metadata (deadlines, people, amounts) free to wrap.
      if (!meta.length && !item.money && !shared && !prerequisite &&
          !(timing && (item.routine || item.alertTimes?.length))) {
        details.classList.add("projectMeta");
      }
      projectLabel(wrap, project, project.title);
      if (line.closest(".dayAgenda")) noteButton(wrap, project, line);
    }
  }
  const expandedLists = new Set();
  function focusList(item) {
    const list = [...body.querySelectorAll(".subtasks")].find(el => el.task === item);
    list?.querySelector("form input")?.focus();
  }
  function checklist(parent, item) {
    const list = add(parent, "div", null, "subtasks");
    list.task = item;
    for (const step of item.checklist || []) {
      const line = add(list,"div",null,"substep");
      const check = add(line,"input");
      check.type = "checkbox";
      check.checked = step.done;
      check.setAttribute("aria-label",step.title);
      check.onchange = () => {
        step.done = check.checked;
        const done = item.checklist.every(s => s.done);
        if (done !== !!item.done && !outgoing(item) && (!index.get(item.after) || index.get(item.after).done)) {
          model = setTaskDone(model,item,done,index);
          if (done) expandedLists.delete(item.id);
        }
        refresh();
      };
      const input = simpleInput(line,t("Пункт","Item"),step.title);
      input.oninput = () => {
        if (input.value.trim()) {
          step.title = input.value.trim();
          check.setAttribute("aria-label",step.title);
          changed();
        }
      };
      input.onblur = () => {input.value = step.title};
      roundAction(line,"dismiss",t("Удалить пункт","Remove item"),()=>{
        item.checklist.splice(item.checklist.indexOf(step),1);
        refresh();
      });
    }
    entry(list,t("Добавить пункт","Add item"),title=>{
      if (item.done) model = setTaskDone(model,item,false,index);
      (item.checklist ??= []).push({title,done:false});
      refresh();
      focusList(item);
    },"step:"+item.id);
  }
  function row(parent, item, inProject = false, scheduleTask) {
    const line = add(parent, "div", null, "task");
    line.dataset.taskId = item.id;
    line.draggable = !scheduleTask || movable(item);
    line.ondragstart = (e) => {
      drag = item;
      e.dataTransfer.setData("text/plain", item.id);
    };
    line.ondragend = () => {
      highlightTarget(null);
      dialog.querySelector(".dropProjects")?.remove();
      drag = null;
      root.querySelectorAll(".over").forEach((x) => x.classList.remove("over"));
    };
    const check = add(line, "input");
    check.type = "checkbox";
    check.checked = !!item.done;
    check.setAttribute("aria-label", item.title);
    check.onchange = () => {
      checkpoint();
      const restoreFocus = root.activeElement === check;
      model = setTaskDone(model, item, check.checked, index);
      refresh();
      if (restoreFocus)
        dialog.querySelector('[data-task-id="' + CSS.escape(item.id) + '"] > input')?.focus({preventScroll:true});
    };
    const name = add(line, "div");
    line.openEditor = () => renameInline(true);
    if (page) feedTask(name, line, item, check);
    else {
      const editTitle = button(
        name,
        "",
        () => renameInline(true),
        t("Изменить дело", "Edit task"),
      );
      editTitle.className = "taskTitle";
      const timing = dayParts[item.part] || timeRange(item);
      if (timing && !item.part)
        add(editTitle, "time", (item.approx ? "≈ " : "") + timing + " ");
      add(editTitle, item.done ? "s" : "span", item.title);
      const meta = [
        item.part ? timing : "",
        peopleText(item.people),
        item.minutes ? item.minutes + t(" мин", " min") : "",
        item.due
          ? t("Срок до ", "Due by ") +
            dateText(item.due, {
              day: "numeric",
              month: "long",
              year:
                year(item.due) !== year(localDate()) ? "numeric" : undefined,
            })
          : "",
      ].filter(Boolean);
      if (meta.length) add(editTitle, "small", meta.join(" · "));
      if (item.money) {
        const value = button(
          name,
          price(item.money),
          () => editAmount(name, item, item.money),
          t("Изменить сумму", "Edit amount"),
        );
        value.className = "taskAmount";
        value.setAttribute(
          "aria-label",
          value.title + " · " + value.textContent,
        );
      }
    }
    if (!inProject && projectFor(item)) line.title = projectFor(item).title;
    if (page && inProject && !item.done && (!item.slot || item.slot === localDate())) {
      const today = item.slot === localDate();
      const sun = roundAction(name,"sun",today ? t("Убрать из сегодняшних","Remove from today") :
        t("На сегодня","Add to today"), () => {
          const next = today ? "" : localDate();
          rememberMove(item, next);
          item.slot = next;
          refresh();
        });
      sun.setAttribute("aria-pressed", String(today));
    } else if (inProject && item.slot && !item.done)
      button(
        name,
        item.slot === localDate()
          ? t("Сегодня", "Today")
          : page && item.slot.startsWith("m" + year(localDate()) + "-")
            ? dateText(item.slot.slice(1) + "-01", { month: "long" })
            : label(item.slot),
        () => {
          const k = item.slot;
          if (k === "later" || k === "inbox") {
            horizon = k;
            mode = "later";
            render();
            return;
          }
          if (/^[mw]/.test(k)) {
            selected = k.startsWith("m") ? k.slice(1) + "-01" : k.slice(1);
            horizon = k.startsWith("m") ? "month" : "week";
            mode = "later";
            render();
          } else go(k);
        },
      ).className = "projectSlot";
    if (page) {
      const open = roundAction(
        name,
        "note",
        t("Открыть задачу", "Open task"),
        () => {
          openDocument(open, item, projectFor(item), null, () => {
            name.querySelector(".editableTitle").textContent = item.title;
            check.setAttribute("aria-label", item.title);
            updateIcon();
          });
        },
      );
      open.classList.add("openTask");
      function updateIcon() {
        const count = item.photos?.length;
        open.replaceChildren();
        glyph(open,count ? "photo" : "note");
        open.classList.toggle("filled", !!item.description?.trim() || !!count);
        open.title = count ? t("Фото","Photos")+" · "+count : t("Открыть задачу","Open task");
        open.setAttribute("aria-label",open.title);
      }
      updateIcon();
      if (scheduleTask && movable(item)) {
        const caption = scheduleTask.caption;
        const action = roundAction(name, "calendar",
          (caption || t("Запланировать", "Schedule")) + " · " + item.title,
          () => scheduleTask.pick(item, action));
        action.classList.add("planMove");
        if (caption) {
          add(action, "span", caption);
          action.title = t("Выбрать дату", "Choose date");
        }
      }
      roundAction(name, "moreDots", t("Действия с задачей","Task actions"), () => edit(item,line));
      taskMenu(line, item);
    } else
      button(
        line,
        "⋯",
        (e) => edit(item, e.currentTarget),
        t("Изменить или перенести", "Edit or move"),
      );
    // Older personal tasks may have notes but no project to receive them.
    if (expandedLists.has(item.id)) checklist(parent,item);
    if (item.note) noteText(add(parent, "div", null, "legacyNote"), item.note);
    const draftKey = "rename:" + item.id;
    function renameInline(focusInput) {
      name.querySelector(".moneyEditor")?.remove();
      line.hidden = true;
      const editor = composer(parent, selected, { item, line, key: draftKey });
      if (focusInput) editor.querySelector(".message").focus();
    }
    if (drafts.has(draftKey)) renameInline(false);
  }
  function projectLabel(parent, project, title) {
    const link = button(
      parent,
      project.title,
      () => openProject(project, link),
      title,
    );
    link.className = "projectLink";
    link.dataset.project = project.id;
    if (mode !== "stream" && !parent.closest(".taskProject")) glyph(link, "folder");
  }

  const byTime = (a,b) => a.slot===b.slot && (a.rank!=null || b.rank!=null)
    ? (a.rank ?? Infinity)-(b.rank ?? Infinity) : taskOrderTime(a).localeCompare(taskOrderTime(b));
  let taskFilter = "all";
  function taskList(parent) {
    const today = localDate();
    const all = model.items.filter(i => i.type === "task");
    const filters = add(parent, "div", null, "taskFilters");
    const groups = new Map();
    const waiting=all.filter(item=>!item.done && (outgoing(item)||waitingFor(model,item)));
    if(!waiting.length && taskFilter==="waiting")taskFilter="all";
    for (const [key, name] of [["all", t("Все", "All")], ["inbox", inbox], ["today", t("Сегодня", "Today")],
      ...(waiting.length?[["waiting",t("Жду","Waiting")]]:[])]) {
      const items = key==="waiting"?waiting:all.filter(i => key === "all" || i.slot === (key === "today" ? today : key));
      const control = button(filters, name, () => {
        taskFilter = key;
        dialog.scrollTop = 0;
        render();
      });
      control.setAttribute("aria-pressed", String(key === taskFilter));
      add(control, "span", items.filter(i => !i.done).length);
      if (key !== taskFilter) continue;
      for (const task of items) {
        const slot = task.slot || "";
        if (!groups.has(slot)) groups.set(slot, []);
        groups.get(slot).push(task);
      }
    }
    const agenda = add(parent, "div", null, "dayAgenda");
    // ISO dates sort chronologically. Keep undated project tasks last.
    for (const slot of [...groups.keys()].sort((a,b) => a === b ? 0 : (a || "~") < (b || "~") ? -1 : 1)) {
      const group = add(agenda, "div", null, "taskGroup");
      const dated = /^\d{4}-/.test(slot);
      if (slot) drop(group, slot);
      const relative = slot === today ? t("Сегодня","Today") :
        slot === shift(today,1) ? t("Завтра","Tomorrow") : "";
      const caption = dated && year(slot) !== year(today)
        ? dateText(slot,{day:"numeric", month:"long", year:"numeric"}) : label(slot);
      const heading = add(group, "h2", relative || caption, "sectionHeading");
      if (relative) add(heading, "small", caption);
      else if (slot === "inbox") add(heading, "small", t("Без даты","No date"));
      else if (dated && slot < today) add(heading, "small", t("Прошло","Past"));
      for (const item of groups.get(slot).sort(byTime)) row(group, item);
    }
    if (taskFilter !== "inbox" && taskFilter!=="waiting") received(agenda, taskFilter==="today" ? today : null);
    if (!groups.size && !agenda.childElementCount) add(agenda, "p", t("Нет открытых задач", "No open tasks"), "freeDate");
    captureRow(agenda);
  }
  function todayAgenda(parent, date, plans, items, beside = false) {
    const birthdays = plans.filter(({p}) => topic(p) === 6);
    appointments(parent, birthdays, date);
    const schedule = plans.filter(({p}) => topic(p) !== 6);
    for (const plan of schedule) appointments(parent,[plan],date);
    const divider = add(parent, "div", null, "agendaDivider");
    if (plans.length) divider.classList.add("afterEvents");
    if (!beside && store.addFamilyEvent)
      roundAction(parent.closest(".dayContent").querySelector(".stamp"), "calendar", t("Добавить событие", "Add event"), () =>
        parent.closest(".dayContent").querySelector(".dayActions .calendar")?.closest("button").click());
    const routines=items.filter(i=>i.routine).sort(byTime);
    const separate=routines.length>1;
    for (const item of items.filter(i=>!separate || !i.routine).sort(byTime)) row(parent,item);
    if(separate){
      const h=add(parent,"h2",t("Рутина","Routine"),"sectionHeading");
      add(h,"small",routines.filter(i=>i.done).length+" / "+routines.length);
      for(const item of routines)row(parent,item);
    }
    received(parent,date);
    if (!beside) captureRow(quickBar);
  }
  function dayAgenda(parent, date, plans, items) {
    if (page && mode === "stream") return todayAgenda(parent, date, plans, items);
    if (!page) {
      appointments(parent, plans, date);
      groupedTasks(parent, items);
      return;
    }
    const timed = [],
      flexible = [];
    for (const plan of plans) {
      const entry = { plan, time: plan.p.time || "" };
      if (plan.p.time) timed.push(entry);
      else flexible.push(entry);
    }
    const unscheduled = [];
    for (const task of items) {
      const entry = { task, time: taskOrderTime(task) };
      if (task.time || task.part) timed.push(entry);
      else unscheduled.push(task);
    }
    function show(container, entry) {
      if (entry.plan) appointments(container, [entry.plan], date);
      else row(container, entry.task);
    }
    for (const entry of timed.sort((a, b) => a.time.localeCompare(b.time)))
      show(parent, entry);
    if (timed.length && (flexible.length || unscheduled.length))
      add(parent, "div", t("Без времени", "Anytime"), "anytime");
    for (const entry of flexible) show(parent, entry);
    groupedTasks(parent, unscheduled);
  }
  function groupedTasks(parent, items, project) {
    const groups = new Map([[undefined, []]]);
    for (const item of items) {
      const p = project ? undefined : projectFor(item);
      if (!groups.has(p)) groups.set(p, []);
      groups.get(p).push(item);
    }
    for (const [p, group] of groups) {
      const container = p ? add(parent, "div", null, "projectGroup") : parent;
      if (p) projectNoteAction(container, p);
      group.sort(
        (a, b) =>
          project ? 0 : byTime(a,b),
      );
      for (const item of group) row(container, item, !!project);
    }
  }
  function tasks(parent, key, project) {
    if (!project) drop(parent.closest(".currentDay") || parent, key);
    const items = project
      ? index.related(project.id, "task").map((r) => r.item)
      : model.items.filter((i) => i.type === "task" && i.slot === key);
    if (page && project) {
      const dateKey = ({ slot = "", due }) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(slot)) return slot;
        if (due) return due;
        if (slot.startsWith("w")) return shift(slot.slice(1), 6);
        if (slot.startsWith("m"))
          return shift(monthAt(slot.slice(1) + "-01", 1), -1);
        return "9999";
      };
      items.sort((a, b) =>
        dateKey(a).localeCompare(dateKey(b)) || byTime(a,b),
      );
      for (const item of items) row(parent, item, true);
      captureRow(parent);
      return;
    } else groupedTasks(parent, items, project);
    if (mode === "stream" || (page && mode === "later")) return;
    entry(
      parent,
      key === "later"
        ? t("Летом съездить в отпуск…", "Go on holiday this summer…")
        : t("Добавить дело", "Add task"),
      (title) => {
        const task = page
          ? newTask(title, key)
          : {
              id: crypto.randomUUID(),
              type: "task",
              title,
              slot: key,
              done: false,
            };
        model.items.push(task);
        if (project) model = connect(model, task.id, project.id, "partOf");
        refresh();
        if (page && task.slot !== key) savedElsewhere(task.slot);
      },
      project?.id || key,
    );
  }
  function focus(parent, key, hint) {
    const input = field(parent, hint, model.focus[key], (value) => {
      model.focus[key] = value;
      if (key === selected) updateStrip(key);
    });
    input.className = "focus";
    return input;
  }
  function updateStrip(d) {
    const stamp = dialog.querySelector(`.strip [data-date="${d}"]`);
    stamp?.classList.toggle(
      "marked",
      !!(
        model.focus[d]?.trim() ||
        model.notes[d]?.trim() ||
        model.reflections[d]?.trim() ||
        events(d).length ||
        feedPayments.some(op => op.date === d) ||
        model.items.some((i) => i.slot === d && !i.done)
      ),
    );
  }

  function folds(dock, showPersonal) {
    if (showPersonal && !dock.querySelector(".personal"))
      personal(dock, dock.dataset.date);
    dock.classList.toggle("showSelf", showPersonal);
    const panel = dock.querySelector(".personal");
    if (panel) panel.hidden = !showPersonal;
    dock.querySelector(".compose").hidden = showPersonal;
    dock
      .querySelector(".selfToggle")
      .setAttribute("aria-expanded", String(showPersonal));
    dock.querySelector(".selfToggle").textContent = showPersonal
      ? t("Назад", "Back")
      : page ? t("О себе", "Personal") : t("О себе", "Reflections");
    glyph(dock.querySelector(".selfToggle"), showPersonal ? "book" : "person");
    if (showPersonal) {
      const area = dock.querySelector(".thought");
      area.style.height = "auto";
      area.style.height = area.scrollHeight + "px";
    }
    dock.querySelector(".message").dispatchEvent(new Event("input"));
  }
  function dayTitle(parent, d, beside = false) {
    const today = localDate();
    const relative =
      d === today
        ? t("Сегодня", "Today")
        : d === shift(today, 1)
          ? t("Завтра", "Tomorrow")
          : d === shift(today, -1)
            ? t("Вчера", "Yesterday")
            : "";
    const el = add(parent, "h2", null, "stamp");
    el.classList.toggle("weekend", weekDay(year(d), day(year(d), d)) >= 6);
    const label = button(
      el,
      "",
      () => focusedDay ? leaveDay() : mode === "review" ? openReviewDay(d) : go(d),
      focusedDay
        ? t("Вся лента", "Show feed")
        : t("Только этот день", "Focus on this day"),
    );
    label.className = "dayName";
    label.setAttribute("aria-pressed", String(focusedDay));
    const date = add(label, "time");
    date.dateTime = d;
    date.classList.toggle("today", d === today);
    if (page) {
      date.textContent = dateText(d, {
        day: "numeric",
        month: "long",
        year: year(d) !== year(today) ? "numeric" : undefined,
      }).replace(/ г\.$/, "");
    } else {
      add(date, "span", String(Number(d.slice(-2))), "dateNumber");
      add(
        date,
        "span",
        dateText(d, { month: "short" }).replace(/\.$/, ""),
        "dateMonth",
      );
      if (year(d) !== year(today))
        add(date, "span", String(year(d)), "dateYear");
    }
    const weekday = dateText(d, { weekday: page ? "short" : "long" }).replace(
      /\.$/,
      "",
    );
    const content = add(parent, "div", null, "dayContent");
    const name = page
      ? label
      : button(content, "", () => label.click(), label.title);
    name.classList.add("dayHeading");
    const caption = add(
      name,
      "span",
      weekday[0].toLocaleUpperCase(lang) + weekday.slice(1),
    );
    if (page) {
      content.prepend(el);
      caption.className = "shortWeekday";
    }
    if (relative) add(name, "span", relative, "relativeDay");
    label.setAttribute(
      "aria-label",
      label.title +
        " · " +
        dateText(d, {
          day: "numeric",
          month: "long",
          year: "numeric",
          weekday: "long",
        }),
    );
    if (page && (mode === "stream" || beside)) {
      const fullDay = dateText(d, {weekday:"long"});
      const heading = relative || fullDay[0].toLocaleUpperCase(lang) + fullDay.slice(1);
      label.replaceChildren();
      add(label, "span", heading, "dayTitle");
      if (relative) date.textContent = fullDay + ", " + date.textContent;
      label.append(date);
      glyph(date, "chevronDown");
      const hint = returnToReview ? t("К итогам","Back to summary") : t("Выбрать дату","Choose date");
      label.title = hint;
      label.setAttribute("aria-label", hint + " · " + date.textContent);
      label.removeAttribute("aria-pressed");
      const choose = beside ? changeSideDate : go;
      if (beside) {
        const picker = feedCalendar(parent, null, choose);
        picker.popover = "auto";
        picker.hidden = false;
        label.onclick = null;
        label.popoverTargetElement = picker;
        picker.onbeforetoggle = event => {
          if (event.newState === "open") picker.showMonth();
        };
      } else {
        label.onclick = () => returnToReview ? leaveDay() : quickBar.querySelector(".quickDate").click();
      }
      for (const [step, icon, text] of [[-1,"previousWeek",t("Предыдущий день","Previous day")],[1,"nextWeek",t("Следующий день","Next day")]])
        roundAction(el, icon, text, () => choose(shift(d,step)));
    }
    return content;
  }
  const familyInEntry = familyMentions(familyNames);
  // Paint behind the native textarea. The editable text and selection never change.
  function highlightEntry(layer, text, literal) {
    layer.replaceChildren();
    let offset = 0;
    for (const word of text.split(/(\s+)/)) {
      if (!word) continue;
      if (/^\s+$/.test(word)) {
        layer.append(word);
        continue;
      }
      const token = word.replace(/^,|,$/g, "");
      const kept = literal.slice(offset).trimStart();
      const retained =
        kept.startsWith(token) && /^(?:$|[\s,])/.test(kept.slice(token.length));
      if (retained) offset = literal.length - kept.length + token.length;
      if (!retained || familyInEntry(token).size) add(layer, "mark", word);
      else layer.append(word);
    }
  }
  function composer(parent, date, edit = null, quick = false) {
    const currentProject =
      quick && index.get(mode)?.type === "project" ? index.get(mode) : null;
    const key = quick
      ? currentProject
        ? "quickProject:" + mode
        : "quickTask"
      : edit?.key || "compose:" + date;
    const state = drafts.get(key) || {
      answers: [],
      text: edit?.item.title || "",
      kind: edit || quick ? "task" : null,
      projectId: edit ? projectFor(edit.item)?.id : currentProject?.id,
      guided: false,
    };
    const dock = add(parent, "div", null, "dock");
    dock.setAttribute("role", "group");
    if (quick) {
      dock.classList.add("quickTask");
      quickBar.sizeBar.disconnect();
      quickBar.sizeBar.observe(dock);
      dock.dataset.kind = "task";
      dock.setAttribute("aria-label", t("Быстрое добавление", "Quick entry"));
    } else if (edit) {
      dock.classList.add("inlineTask");
      dock.dataset.kind = "task";
      dock.setAttribute("aria-label", t("Изменить дело", "Edit task"));
      edit.line.after(dock);
    } else {
      dock.dataset.date = date;
      dock.setAttribute(
        "aria-label",
        dateText(date, { weekday: "long", day: "numeric", month: "long" }),
      );
      placeEditor(parent, dock, state.kind);
      if (date === selected) personal(dock, date);
    }
    const actions = edit || quick ? null : add(dock, "div", null, "dayActions");
    let startNote, startTask;
    function action(icon, label, handler) {
      const control = button(actions, "", handler, label);
      control.setAttribute("aria-label", label);
      glyph(control, icon);
      return control;
    }
    if (actions) {
      startNote = action("note", t("Текст", "Text"), () => start("note"));
      if (store.addFamilyEvent)
        action("calendar", t("Событие", "Event"), (e) =>
          calendarEvent(date, dock, e.currentTarget),
        );
      startTask = action("plus", t("Задача", "Task"), () => start("task"));
      startTask.className = "addTask";
      if (page && focusedDay) {
        startNote.append(t("Запись","Journal entry"));
        startNote.setAttribute("aria-label", startNote.textContent);
        actions.querySelector(".calendar")?.closest("button")?.append(t("Событие", "Event"));
        startTask.hidden = true;
      }
    }
    function start(kind) {
      state.kind = kind;
      placeEditor(parent, dock, kind);
      paint();
      input.focus({ preventScroll: true });
      dock.scrollIntoView({ block: "nearest" });
    }
    function cancel() {
      if (!quick && state.kind === "note" && paragraph() &&
          !confirm(t("Удалить несохранённую запись и ответы?", "Discard the unsaved entry and answers?"))) {
        input.focus({preventScroll:true});
        return;
      }
      const trigger = state.kind === "task" ? startTask : startNote;
      drafts.delete(key);
      if (quick) {
        closeFields();
        if (dock.closest(".inlineCapture")) {
          render();
          dialog.querySelector(".homePlus,.addDaily")?.focus({preventScroll:true});
          return;
        }
        dock.remove();
        composer(parent, date, null, true);
        return;
      }
      if (edit) {
        dock.remove();
        edit.line.hidden = false;
        edit.line
          .querySelector(".editableTitle,button.taskTitle")
          .focus({ preventScroll: true });
        return;
      }
      closeFields();
      delete state.manualPeople;
      delete state.excludedPeople;
      delete state.beforeAmount;
      delete state.moneyOverride;
      delete state.beforeHint;
      delete state.override;
      delete state.options;
      delete state.projectId;
      extra.replaceChildren();
      optionsEditor = null;
      Object.assign(state, {
        kind: null,
        answers: [],
        text: "",
        guided: false,
      });
      input.value = "";
      placeEditor(parent, dock);
      paint();
      trigger.focus({ preventScroll: true });
    }
    let kinds, rich;
    if (currentProject) {
      kinds = add(dock, "div", null, "projectKinds");
      // WebKit blurs the editor on mouse down before dispatching the click.
      kinds.onmousedown = event => event.preventDefault();
      for (const [kind, icon, label] of [
        ["task", "check", t("Задача", "Task")],
        ["note", "note", t("Заметка", "Note")],
      ]) {
        const control = roundAction(kinds, icon, label, () => {
          closeFields();
          selects.close();
          dock.closest(".inlineCapture")?.classList.add("entering");
          state.kind = kind;
          dock.classList.remove("showOptions");
          dock.querySelector(".adjust").setAttribute("aria-expanded", "false");
          paint();
          (rich || input).focus({ preventScroll: true });
        });
        control.dataset.entry = kind;
      }
    }
    const write = add(dock, "div", null, "compose");
    const thread = add(write, "div", null, "thread");
    thread.setAttribute("aria-live", "polite");
    const hints = quick && add(write, "div", null, "phraseHints");
    const input = add(write, "textarea", null, "message");
    if (hints) {
      hints.setAttribute("aria-hidden", "true");
      input.onscroll = () => {
        hints.scrollTop = input.scrollTop;
        hints.scrollLeft = input.scrollLeft;
      };
    }
    input.rows = 1;
    input.value = state.text;
    const tools = add(dock, "div", null, "composerTools");
    const extra = add(tools, "div", null, "taskOptions");
    let optionsEditor, project;
    function ensureOptions() {
      if (optionsEditor) return;
      project = choiceField(
        extra,
        t("Проект", "Project"),
        projectOptions(t("Без проекта", "No project")),
        state.projectId || "",
      );
      optionsEditor = taskOptions(
        extra,
        state.options || edit?.item || {},
        project,
        date,
        state,
        () => {
          state.projectId = project.value;
          const values = optionsEditor.read(false);
          if (values) {
            state.options = { ...values, done: edit?.item.done };
            if (edit || input.value.trim()) drafts.set(key, state);
          }
        },
      );
    }
    const self = button(tools, "", () => {
      folds(dock, !dock.classList.contains("showSelf"));
      if (dock.classList.contains("showSelf"))
        dock.querySelector(".thought").focus();
      else if (state.kind) input.focus();
      else startNote.focus();
    });
    self.className = "selfToggle";
    const dismiss = roundAction(
      tools,
      "dismiss",
      t("Отмена", "Cancel"),
      cancel,
    );
    if (quick) {
      const toggle = roundAction(
        tools,
        "adjust",
        t("Параметры задачи", "Task settings"),
        () => {
          closeFields();
          const open = dock.classList.toggle("showOptions");
          toggle.setAttribute("aria-expanded", String(open));
          if (!open) input.focus({ preventScroll: true });
        },
      );
      toggle.setAttribute("aria-expanded", "false");
      extra.addEventListener(
        "invalid",
        () => {
          dock.classList.add("showOptions");
          toggle.setAttribute("aria-expanded", "true");
        },
        true,
      );
    }
    function addTask() {
      if (!input.value.trim()) return;
      ensureOptions();
      const options = optionsEditor.read();
      if (!options) return;
      const tags=captureTags(input.value.split("\n")[0],recipients());
      const parsed = tags.project || tags.recipient || input.value.includes("\n")
        ? parseTaskTitle(tags.title,{today:localDate(),currency:defaultCurrency()}) : state.parsedTitle;
      if(!parsed.title.trim()) return;
      checkpoint();
      const projectId=tags.project?taggedProject(tags.project):project.value;
      const target = parsed.date ?? (currentProject ? "" : date);
      const title = parsed.resolve(
        state.beforeHint !== undefined ||
          (state.override && (options.time || options.part)),
        options.money && (state.beforeAmount || state.moneyOverride),
      );
      const task = edit?.item || {
        id: crypto.randomUUID(),
        type: "task",
        slot: target,
        done: false,
      };
      if (edit && parsed.date && task.slot !== parsed.date) {
        rememberMove(task, parsed.date);
        task.slot = parsed.date;
      }
      Object.assign(task, options, { title });
      if (!edit) model.items.push(task);
      const description=input.value.split("\n").slice(1).join("\n").trim();
      if(description) task.description=description;
      if(state.steps) task.checklist=state.steps.map(title=>({title,done:false}));
      assignProject(task,projectId);
      if (edit) {
        drafts.delete(key);
        refresh();
        return;
      }
      index = workspaceIndex([], model);
      finish(
        currentProject && project.value === currentProject.id
          ? date
          : target || date,
      );
      if (quick && mode === "stream" && target === selected) revealTask(body, task);
      if(tags.recipient) delegate(task,tags.recipient);
    }
    const expandDraft = page && !quick && !edit && roundAction(
      tools, "fullPage", t("Развернуть запись", "Expand journal entry"), () => {
        const sheet = add(dialog, "dialog", null, "noteFullscreen");
        const top = add(sheet, "div", null, "noteTop");
        const heading = dateText(date, { weekday:"long", day:"numeric", month:"long" });
        sheet.setAttribute("aria-label", heading);
        add(top, "strong", heading);
        roundAction(top, "collapse", t("Свернуть", "Collapse"), () => sheet.close());
        const done = roundAction(top, "confirm", t("Сохранить", "Save"), () => {
          if (paragraph()) { restore(); submit(); }
        });
        const restore = () => {
          if (!sheet.isConnected) return;
          sheet.onclose = null;
          sheet.close();
          write.append(input);
          sheet.remove();
          sync();
          input.focus({ preventScroll:true });
        };
        sheet.onclose = restore;
        sheet.onkeydown = event => event.stopPropagation();
        sheet.append(input);
        sheet.showModal();
        input.focus();
        done.disabled = !paragraph();
        sheet.oninput = () => { done.disabled = !paragraph(); };
      });
    if (expandDraft) tools.insertBefore(expandDraft, self);
    const save = roundAction(tools, "confirm", t("Сохранить", "Save"), submit);
    save.classList.add("record");
    const reflect = button(tools, "", () => {
      if (state.guided) {
        input.value = paragraph();
        state.answers = [];
        state.guided = false;
        paint();
      } else advance();
      input.focus();
    });
    reflect.className = "promptMode";
    const next = button(tools, t("Дальше", "Next"), advance);
    // Keep the input focused while clicking its tools in WebKit.
    tools.onmousedown = (e) => {
      if (!e.target.closest(".taskOptions")) e.preventDefault();
    };
    function paragraph() {
      return [...state.answers, input.value]
        .map((x) => x.trim())
        .filter(Boolean)
        .join("\n\n");
    }
    function sync() {
      state.text = input.value;
      if (quick) {
        dock.classList.toggle("multiline",state.text.includes("\n"));
        if(state.steps?.length) {
          let badge=dock.querySelector(".stepPreview");
          if(!badge) badge=button(dock,"",()=>{delete state.steps;badge.remove();sync()});
          badge.className="stepPreview";
          badge.textContent=t("Чек-лист","Checklist")+" · "+state.steps.length+" ×";
          badge.title=state.steps.join("\n");
        }
      }
      if (edit ? state.text !== edit.item.title || state.options : paragraph())
        drafts.set(key, state);
      else drafts.delete(key);
      const typing = !!input.value.trim();
      const personalOpen = dock.classList.contains("showSelf");
      const writing = !!state.kind;
      extra.hidden = state.kind !== "task";
      if (currentProject) {
        dock.dataset.kind = state.kind;
        for (const b of kinds.children)
          b.setAttribute(
            "aria-pressed",
            String(state.kind === b.dataset.entry),
          );
        input.hidden = extra.hidden;
        if (extra.hidden && !rich) {
          rich = noteEditor(add(write, "div"), {
            text: input.value,
            label: t("Заметка проекта", "Project note"),
            update(value) {
              input.value = value;
              sync();
            },
            finish: submit,
            cancel,
          });
        } else if (!extra.hidden && rich) {
          rich.parentElement.remove();
          rich = null;
        }
        hints.hidden = extra.hidden;
        dock.querySelector(".adjust").hidden = extra.hidden;
      }
      if (!extra.hidden) {
        ensureOptions();
        const firstLine=captureTags(input.value.split("\n")[0],recipients()).title;
        const parsed = parseTaskTitle(firstLine, {
          today: page ? localDate() : undefined,
          currency: edit?.item.money?.currency || defaultCurrency(),
        });
        state.parsedTitle = parsed;
        if (quick) showQuickDate(parsed.date ?? date);
        optionsEditor.previewPeople(parsed.title);
        if (
          !edit ||
          state.text !== edit.item.title ||
          state.beforeHint !== undefined ||
          state.beforeAmount
        )
          optionsEditor.preview(parsed);
        if (hints) {
          const literal = parsed.resolve(
            state.beforeHint !== undefined,
            !!state.beforeAmount,
          );
          highlightEntry(hints, input.value, literal);
        }
      }
      if (actions) actions.hidden = personalOpen || writing;
      write.hidden = personalOpen || !writing;
      tools.hidden = !personalOpen && !writing;
      if (quick)
        dock.classList.toggle(
          "hasDraft",
          typing || (!extra.hidden && !!state.options),
        );
      dock.classList.toggle("editing", writing);
      const extras =
        !currentProject && focusedDay && state.kind === "note" && !typing;
      if (expandDraft) expandDraft.hidden = state.kind !== "note" || state.guided || personalOpen;
      reflect.hidden = !state.guided && !extras;
      self.hidden = !personalOpen && (!extras || state.guided);
      dismiss.hidden = state.guided;
      const dayNote = !quick && state.kind === "note";
      if (save.classList.contains("saveEntry") !== dayNote) {
        save.classList.toggle("saveEntry", dayNote);
        save.replaceChildren();
        if (dayNote) save.textContent = t("Сохранить", "Save");
        else glyph(save, "confirm");
      }
      save.disabled = !paragraph();
      next.hidden = !state.guided || state.answers.length >= 2;
      next.disabled = !typing;
      input.style.height = "auto";
      input.style.height = input.scrollHeight + "px";
    }
    function paint() {
      const future = date > localDate();
      const prompts = [
        future
          ? t("Что тебе хочется сделать?", "What would you like to do?")
          : t("Какой момент запомнился?", "Which moment stayed with you?"),
        future
          ? t("Чего ты от этого ждёшь?", "What are you hoping for?")
          : t("Что ты тогда чувствовал?", "How did you feel then?"),
        t(
          "Что это говорит о том, что тебе важно?",
          "What does that tell you about what matters to you?",
        ),
      ];
      if (!state.startedWithQuestion) {
        prompts[1] = t(
          "Что для тебя здесь важно?",
          "What matters to you about this?",
        );
        prompts[2] = t(
          "К чему хочется вернуться позже?",
          "What would you like to revisit later?",
        );
      }
      thread.hidden = !state.guided;
      thread.replaceChildren();
      if (state.guided) {
        state.answers.forEach((a, i) => {
          if (i || state.startedWithQuestion) add(thread, "small", prompts[i]);
          add(thread, "div", a);
        });
        add(thread, "strong", prompts[state.answers.length]);
      }
      dock.classList.toggle("guided", state.guided);
      input.placeholder = state.guided
        ? t("Ответ…", "Answer…")
        : currentProject
          ? state.kind === "note"
            ? t("Заметка проекта", "Project note")
            : t("Задача проекта", "Project task")
          : quick
            ? mode === "stream" || mode === "review"
              ? t("Добавить задачу", "Add task")
              : t("Задача на сегодня", "Task for today")
            : state.kind === "task"
              ? t("Название задачи", "Task name")
              : t("Напишите текст", "Write a note");
      input.setAttribute(
        "aria-label",
        edit ? t("Название дела", "Task name") : input.placeholder,
      );
      reflect.textContent = state.guided
        ? t("Свернуть", "Collapse")
        : page ? t("С вопросами", "Prompts") : t("Обдумать", "Reflect");
      reflect.setAttribute("aria-expanded", String(state.guided));
      if (!state.guided) glyph(reflect, "chat");
      save.title = state.guided
        ? t("В дневник", "Save to journal")
        : state.kind === "task" && !edit
          ? t("Добавить", "Add")
          : t("Сохранить", "Save");
      save.setAttribute("aria-label", save.title);
      sync();
      thread.scrollTop = thread.scrollHeight;
    }
    function advance() {
      if (!state.guided) state.startedWithQuestion = !input.value.trim();
      state.guided = true;
      if (input.value.trim() && state.answers.length < 2) {
        state.answers.push(input.value.trim());
        input.value = "";
      }
      paint();
      input.focus();
    }
    function finish(target = date) {
      drafts.delete(key);
      changed();
      if (quick) {
        const elsewhere =
          target !== date || (mode !== "stream" && !index.get(mode));
        const keepPosition =
          elsewhere &&
          (mode !== "stream" ||
            body.querySelector(".dayEntry,.currentDay,.pendingTasks"));
        if (keepPosition) {
          // Inserting an earlier day can change scrollHeight above the viewport.
          const edge = quickBar.getBoundingClientRect().bottom;
          const stamp = [...body.querySelectorAll(".stamp time")].find(
            (el) => el.getBoundingClientRect().bottom >= edge,
          );
          const offset = stamp?.getBoundingClientRect().top;
          const scroll = dialog.scrollTop;
          render();
          dialog.scrollTop = scroll;
          if (stamp) {
            const replacement = body.querySelector(
              '.stamp time[datetime="' + stamp.dateTime + '"]',
            );
            if (replacement)
              dialog.scrollTop +=
                replacement.getBoundingClientRect().top - offset;
          }
          savedElsewhere(target);
        } else {
          if (elsewhere) {
            mode = "stream";
            selected = target;
            focusedDay = returnToReview = false;
            dialog.scrollTop = 0;
          }
          render();
        }
        focusEntry();
        return;
      }
      showSavedDay(date, state.kind === "task" ? "plus" : "note");
      if (target !== date) savedElsewhere(target);
    }
    function submit() {
      if (state.kind === "task") return addTask();
      const text = paragraph();
      if (!text) return;
      if (currentProject)
        saveProjectText(currentProject, { date, text: "" }, text);
      else writeParts(date, [...noteParts(date), text]);
      finish();
    }
    if(quick) {
      const hintsBox=add(dock,"div",null,"tagChoices");
      hintsBox.hidden=true;
      function suggest() {
        hintsBox.replaceChildren();
        const match=state.kind==="task" && input.value.match(/(?:^|\s)([#@])([\p{L}\p{N}_-]*)$/u);
        hintsBox.hidden=true;
        if(!match) return;
        const [,mark,query]=match;
        const names=mark==="#"?allProjects().filter(p=>!p.archived).map(p=>p.title):recipients().map(p=>p.name);
        for(const name of names.filter(n=>n.toLowerCase().startsWith(query.toLowerCase())).slice(0,5)){
          const b=button(hintsBox,mark+name,()=>{
            input.value=input.value.slice(0,input.value.length-query.length)+(/\s/u.test(name)?'"'+name+'"':name)+" ";
            hintsBox.hidden=true;
            sync();
            input.focus();
          });
          b.onmousedown=e=>e.preventDefault();
          hintsBox.hidden=false;
        }
      }
      input.addEventListener("input",suggest);
      input.onpaste=e=>{
        const raw=e.clipboardData?.getData("text/plain") || "";
        const lines=splitLines(raw);
        if(lines.length<2 || state.kind!=="task")return;
        e.preventDefault();
        const sheet=panel(t("Вставить строки","Paste lines"));
        const original=input.value;
        const paste=()=>{sheet.close();input.setRangeText(raw,input.selectionStart,input.selectionEnd,"end");sync();input.focus()};
        if(!original.trim()) button(sheet,t("Отдельные задачи","Separate tasks")+" · "+lines.length,()=>{
          checkpoint();
          sheet.close();
          for(const text of lines){
            const item=newTask(text,currentProject?"":date);
            model.items.push(item);
            assignProject(item,project.value);
          }
          index=workspaceIndex([],model);
          finish();
        });
        button(sheet,t("Чек-лист","Checklist"),()=>{
          sheet.close();
          input.value=original.trim()||lines.shift();
          state.steps=[...(state.steps||[]),...lines];
          sync();
          input.focus();
        });
        button(sheet,t("Вставить текст","Paste text"),paste);
      };
    }
    input.addEventListener("fit", sync);
    input.oninput = sync;
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      const sheet = input.closest(".noteFullscreen");
      if (sheet && e.key === "Escape") return;
      if (sheet && e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        sheet.querySelector(".confirm").click();
        return;
      }
      if (state.kind === "note") continueList(e);
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
        return;
      }
      if(e.key==="Enter" && e.shiftKey && quick && state.kind==="task"){
        dock.classList.add("multiline");
        return;
      }
      if (e.defaultPrevented || e.key !== "Enter" || e.shiftKey) return;
      if (state.kind === "note" && !state.guided && !e.ctrlKey && !e.metaKey)
        return;
      e.preventDefault();
      if (!state.guided || e.ctrlKey || e.metaKey) submit();
      else if (state.answers.length < 2) advance();
    };
    extra.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeFields(true);
      } else if (
        e.key === "Enter" &&
        e.target.matches("input:not([type=date])")
      ) {
        e.preventDefault();
        submit();
      }
    };
    paint();
    if (!edit && !quick) folds(dock, false);
    return dock;
  }
  let projectOrigin;
  function openProject(p, source, note) {
    recent=[p.id,...recent.filter(id=>id!==p.id)].slice(0,8);
    const day = source?.closest(".dayEntry,.currentDay");
    projectOrigin = {
      mode,
      scroll: dialog.scrollTop,
      date: day?.querySelector(".stamp time")?.dateTime,
      offset: source?.getBoundingClientRect().top,
      project: p.id,
      position: day
        ? [...day.querySelectorAll("[data-project]")]
            .filter((el) => el.dataset.project === p.id)
            .indexOf(source)
        : -1,
    };
    mode = p.id;
    dialog.scrollTop = 0;
    render();
    if (page && note) {
      const block = [...body.querySelectorAll(".projectNotes>div")].find(
        (el) => el.entry === note,
      );
      if (block) {
        if (block.classList.contains("compactNote")) {
          block.querySelector(".openNote")?.click();
          return;
        }
        block.tabIndex = -1;
        block.focus({ preventScroll: true });
        dialog.scrollTop +=
          block.getBoundingClientRect().top -
          quickBar.getBoundingClientRect().bottom -
          12;
      }
    }
  }
  function leaveProject() {
    const origin = projectOrigin;
    mode = origin?.mode || "projects";
    render();
    dialog.scrollTop = origin?.scroll || 0;
    if (!origin?.date) return;
    const day = body
      .querySelector('.stamp time[datetime="' + origin.date + '"]')
      ?.closest(".dayEntry,.currentDay");
    if (!day) return;
    const el = [...day.querySelectorAll("[data-project]")].filter(
      (link) => link.dataset.project === origin.project,
    )[origin.position];
    if (el) {
      el.focus({ preventScroll: true });
      dialog.scrollTop += el.getBoundingClientRect().top - origin.offset;
    }
  }
  function showProjectNotes(holder, date, range) {
    holder.replaceChildren();
    for (const p of allProjects()) {
      if (range?.filteredView && !range.matches.some(r => r.type === "note" && r.project === p)) continue;
      for (const note of p.entries || []) {
        if (note.date !== date || !note.text?.trim()) continue;
        const preview = button(holder, "", () => openProject(p, preview, note));
        preview.dataset.project = p.id;
        const label = add(preview, "span", p.title);
        glyph(label, "book");
        add(preview, "span", noteSummary(note.text).join(" ").trim());
      }
    }
  }

  function projectDrop(el,project) {
    el.ondragover=e=>{
      if(!drag)return;
      e.preventDefault();e.stopPropagation();
      el.classList.add("over");
    };
    el.ondragleave=()=>el.classList.remove("over");
    el.ondrop=e=>{
      if(!drag)return;
      e.preventDefault();e.stopPropagation();
      checkpoint();
      assignProject(drag,project.id);
      drag=null;
      refresh();
    };
  }
  function materials(project){
    const sheet=panel(t("Материалы","Materials"));
    const owners=[project,...index.related(project.id,"task").map(r=>r.item),...(project.entries||[])];
    const assets=add(sheet,"div",null,"projectAssets");
    for(const owner of owners){
      const text=owner.description||owner.text||owner.why||"";
      const urls=[...new Set([...(text.match(/https?:\/\/[^\s<>()\]]+/gi)||[]),...(owner.photos||[]).map(i=>i.url)].filter(url=>url&&/^https?:\/\//i.test(url)&&URL.canParse(url)))];
      if(!urls.length && !owner.photos?.length && !owner.files?.length)continue;
      const section=add(assets,"section");
      const jump=()=>{
        sheet.close();
        if(owner===project)return dialog.querySelector(".taskGallery")?.scrollIntoView({block:"center"});
        openDocument(dialog,owner.type==="task"?owner:null,project,owner.type?null:owner,render);
      };
      button(section,owner.title||text.split("\n")[0].slice(0,60),jump);
      const grid=add(section,"div",null,"materialGrid");
      for(const photo of owner.photos||[]){
        const tile=button(grid,"",jump);
        const img=add(tile,"img");
        img.alt=photo.sku||t("Фото","Photo");
        store.photos?.read(photo).then(result=>img.src=result.src).catch(()=>img.alt=t("Недоступно","Unavailable"));
      }
      for(const file of owner.files||[])glyph(button(section,file.name,jump),"book");
      for(const url of urls){
        const a=add(section,"a",new URL(url).hostname+new URL(url).pathname);
        a.href=url;a.target="_blank";a.rel="noopener noreferrer";
      }
    }
    if(!assets.childElementCount)add(assets,"p",t("Здесь появятся файлы и ссылки из задач и заметок.","Files and links from tasks and notes will appear here."));
  }
  function projectDirectory(center) {
    const links = add(center, "div", null, "projectShortcuts");
    for (const [name, key] of [[inbox,"inbox"], [t("Все задачи","All tasks"),"all"]]) {
      const control = button(links, name, () => {
        taskFilter = key;
        mode = "tasks";
        dialog.scrollTop = 0;
        render();
      });
      glyph(control, key === "all" ? "taskList" : "inbox");
    }
    const archived=allProjects().filter(p=>p.archived);
    if(archived.length)button(links,t("Архив","Archive"),()=>{
      const sheet=panel(t("Архив","Archive"));
      for(const p of archived)button(sheet,p.title+" · "+t("Вернуть","Restore"),()=>{
        delete p.archived;sheet.close();refresh();
      });
    });
    const list = add(center, "div", null, "projectList");
    if (!allProjects().length) {
      const empty = emptyView(list, "folder", t("Первый проект", "Your first project"),
        t("Соберите задачи и заметки по одной теме.", "Keep related tasks and notes together."));
      collectionEntry(empty);
      return;
    }
    const field = quickBar.querySelector(".message");
    field.placeholder = t("Найти или создать", "Find or create");
    field.setAttribute("aria-label", t("Найти или создать проект", "Find or create a project"));
    function filter() {
      list.replaceChildren();
      const query = field.value.trim().toLowerCase();
      const matches = recentProjects().filter(p => p.title.toLowerCase().includes(query));
      if (!matches.length) {
        if (query) {
          const create = button(list, t("Создать проект «", "Create project “") + field.value.trim() + t("»", "”"),
            () => field.form.requestSubmit());
          create.className = "createProject";
          glyph(create, "plus");
        }
      }
      for (const pinned of [true, false]) {
        const group = matches.filter(p => !!inFocus(p) === pinned);
        if (!group.length) continue;
        for (const p of group) {
          const line = add(list, "div", null, "projectLine");
          projectDrop(line,p);
          const open = button(line, p.title, () => openProject(p));
          glyph(open, "folder");
          const pin = roundAction(line, "star", pinned ? t("Убрать из фокуса", "Remove from focus") : t("В фокус", "Focus"), () => {
            p.pinned = !pinned;
            if (pinned && p.focusYears) p.focusYears = p.focusYears.filter(y => y !== year(localDate()));
            changed();
            filter();
          });
          pin.setAttribute("aria-pressed", String(pinned));
        }
      }
    }
    field.addEventListener("input", filter);
    filter();
  }
  function projectList(center) {
    const search = add(center, "input", null, "projectSearch");
    search.type = "search";
    search.placeholder = t("Найти проект", "Find project");
    search.setAttribute("aria-label", search.placeholder);
    const list = add(center, "div", null, "projectList");
    function filter() {
      list.replaceChildren();
      const query = search.value.trim().toLowerCase();
      for (const p of allProjects()) {
        if (!p.title.toLowerCase().includes(query) || (!query && inFocus(p)))
          continue;
        const link = button(list, p.title, () => openProject(p));
        glyph(link, "folder");
      }
    }
    search.oninput = filter;
    filter();
    entry(center, t("Новый проект", "New project"), (title) => {
      projectOrigin = null;
      mode = crypto.randomUUID();
      model.items.push({ id: mode, type: "project", title });
      refresh();
      dialog.scrollTop = 0;
    });
  }

  function inFocus(p) {
    return p.pinned || p.focusYears?.includes(year(localDate()));
  }

  function noteText(parent, text) {
    let offset = 0;
    for (const match of text.matchAll(/https?:\/\/[^\s<>"“”«»]+/gi)) {
      const href = match[0].replace(/[.,!?:;]+$/u, "");
      if (!URL.canParse(href)) continue;
      parent.append(text.slice(offset, match.index));
      const link = add(parent, "a", href);
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      offset = match.index + href.length;
    }
    parent.append(text.slice(offset));
  }

  // Keep the list mounted while reading so that search, focus and scroll survive.
  let closeDocument;
  function openDocument(source, task, project, note, onReturn) {
    if (closeDocument) return;
    closeFields();
    const scroll = dialog.scrollTop;
    const sheet = add(dialog, "section", null, "documentSheet");
    body.hidden = true;
    if (quickBar) quickBar.hidden = true;
    const bar = add(sheet, "div", null, "documentBar");
    const back = roundAction(bar, "previousWeek", t("Назад", "Back"), () =>
      closeDocument(),
    );
    add(bar, "span", project?.title || t("Задача", "Task"));
    if (note?.date) add(bar, "small", dateText(note.date));
    const read = () => (task ? task.description || "" : note.text);
    const owner=task||note;
    const links=add(sheet,"div",null,"cardLinks");
    function preview(value) {
      links.replaceChildren();
      const urls=new Set(value.match(/https?:\/\/[^\s<>()\]]+/gi)||[]);
      for(const raw of urls){
        if(!URL.canParse(raw))continue;
        const url=new URL(raw);
        const a=add(links,"a");
        a.href=url.href;
        a.target="_blank";a.rel="noopener noreferrer";
        const label=value.split("]("+raw+")")[0].split("[").pop();
        add(a,"strong",value.includes("]("+raw+")") && label ? label : url.hostname);
        add(a,"small",url.hostname+url.pathname);
      }
    }
    const update = (value) => {
      if(task){
        if(task.description!==value)rememberText(task,task.description);
        task.description = value;
      }
      else if (value.trim()) saveProjectText(project, note, value);
      preview(value);
      changed();
    };
    if (task) {
      const name = field(
        sheet,
        t("Название задачи", "Task title"),
        task.title,
        (value) => {
          if (value.trim()) task.title = value.trim();
        },
      );
      name.className = "documentTitle";
      name.onblur = () => {
        name.value = task.title;
      };
      name.onkeydown = (e) => {
        if (!e.isComposing && e.key === "Enter") {
          e.preventDefault();
          area.focus();
        }
      };
    }
    const tools=add(sheet,"div",null,"flowTools");
    if(task){
      const schedule=button(tools,task.slot?label(task.slot):t("Без даты","No date"),()=>{
        const choose=panel(t("Дата","Date"));

        function set(slot){
          task.slot=slot;delete task.rank;
          schedule.textContent=label(slot);
          glyph(schedule,"calendar");
          choose.close();changed();
        }
        calendarChoice(choose,t("Другая дата","Other date"),"",set);
        button(choose,t("Сегодня","Today"),()=>set(localDate()));
        button(choose,t("Без даты","No date"),()=>set(project?"":"inbox"));
      });
      glyph(schedule,"calendar");
      if(project)for(const entry of project.entries||[])if(entry.tasks?.includes(task.id))
        button(tools,t("К заметке","Source note"),()=>{closeDocument();openDocument(dialog,null,project,entry,render)});
    }
    const content = add(sheet, "div", null, "documentContent");
    const area = noteEditor(content, {
      text: read(),
      label: t("Добавить описание…", "Add description…"),
      update,
    });
    area.classList.add("noteBody");
    preview(read());
    if(task){
      const steps=cardSteps(sheet,task);
      steps.hidden=!task.checklist?.length;
      const toggle=button(tools,t("Чек-лист","Checklist"),()=>{
        steps.hidden=false;
        steps.querySelector("form input").focus();
      });
      glyph(toggle,"taskList");
    }else{
      const linked=add(sheet,"div");
      linkedRows(linked,note);
      const link=button(tools,t("Создать задачу","Create task"),()=>{
        const name=area.selectionText().trim()||noteSummary(read())[0]||read().split("\n")[0];
        if(!name.trim())return;
        const item={type:"task",id:crypto.randomUUID(),title:name,slot:"",done:false};
        model.items.push(item);
        assignProject(item,project.id);
        (note.tasks??=[]).push(item.id);
        index=workspaceIndex([],model);
        linked.replaceChildren();
        linkedRows(linked,note);
        changed();
      });
      link.onmousedown=e=>e.preventDefault();
      glyph(link,"check");
    }
    sheet.append(links);
    if(store.photos)taskGallery(sheet,owner,store.photos,{add,button,roundAction,glyph,t,changed:()=>{
      if(note&&!note.text.trim())saveProjectText(project,note,t("Заметка","Note"));
      changed();
    },flush});
    const more=roundAction(bar,"moreDots",t("Действия","Actions"),()=>{
      const actions=panel(t("Действия","Actions"));
      if(note) {
        if(!note.tasks?.length)button(actions,t("Сделать задачей","Turn into task"),()=>{
          if(!read().trim())return;
          actions.close();closeDocument();
          checkpoint();
          const item={...note,type:"task",id:note.origin?.id||crypto.randomUUID(),
            ...note.origin,title:noteSummary(note.text)[0]||note.text.slice(0,100),description:note.text};
          item.slot??="";
          delete item.origin;
          project.entries=project.entries.filter(i=>i!==note);
          model.items.push(item);
          assignProject(item,project.id);
          refresh();
        });
        button(actions,t("Сделать проектом","Turn into project"),()=>{
          if(!read().trim())return;
          actions.close();closeDocument();
          checkpoint();
          const next={id:crypto.randomUUID(),type:"project",title:noteSummary(note.text)[0]||note.text.slice(0,100),entries:[note]};
          project.entries=project.entries.filter(i=>i!==note);
          model.items.push(next);
          for(const id of note.tasks||[])if(index.get(id))assignProject(index.get(id),next.id);
          mode=next.id;projectOrigin=null;refresh();
        });
      }else if(canConvert(task) && !task.entries?.length){
        function convertToNote(destination) {
          actions.close();closeDocument();
          checkpoint();
          const {photos,files,history,...origin}=task;
          const text=[task.title,task.description,...(task.checklist||[]).map(step=>
            "- ["+(step.done?"x":" ")+"] "+step.title)].filter(Boolean).join("\n\n");
          if(!model.items.includes(destination))model.items.push(destination);
          (destination.entries??=[]).unshift({date:localDate(),text,photos,files,history,origin});
          model=removeItem(model,task.id);
          projectOrigin=null;mode=destination.id;refresh();
        }
        button(actions,t("Сделать заметкой","Turn into note"),()=>{
          if(project)return convertToNote(project);
          const choose=panel(t("В какой проект?","Choose a project"));
          for(const p of allProjects().filter(p=>!p.archived))
            button(choose,p.title,()=>{choose.close();convertToNote(p)});
          const name=add(choose,"input");
          name.placeholder=t("Новый проект","New project");
          button(choose,t("Создать проект","Create project"),()=>{
            if(!name.value.trim())return name.focus();
            choose.close();
            convertToNote({id:crypto.randomUUID(),type:"project",title:name.value.trim()});
          });
        });
      }
      button(actions,t("Вставить таблицу","Insert table"),()=>{actions.close();area.insertTable()});
      if(note)button(actions,note.pinned?t("Открепить","Unpin"):t("Закрепить","Pin"),()=>{
        note.pinned=!note.pinned;changed();actions.close();closeDocument();render();
      });
      for(const version of owner.history||[]){
        const b=button(actions,new Date(version.at).toLocaleString(lang)+" · "+version.text.slice(0,48),()=>{
          const history=panel(t("История изменений","Version history"));
          add(history,"p",version.text);
          button(history,t("Восстановить","Restore"),()=>{
            const old=read();
            update(version.text);
            owner.history=[{text:old,at:Date.now()},...owner.history.filter(h=>h!==version)].slice(0,8);
            history.close();actions.close();closeDocument();
            openDocument(dialog,task,project,note,render);
          });
        });
        glyph(b,"clock");
      }
    });
    more.title=t("Действия и история","Actions and history");
    closeDocument = () => {
      closeDocument = null;
      sheet.remove();
      body.hidden = false;
      if (quickBar) quickBar.hidden = false;
      onReturn?.();
      if(onReturn!==render)render();
      dialog.scrollTop = scroll;
      source.focus({ preventScroll: true });
    };
    sheet.onkeydown = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        closeDocument();
      }
    };
    dialog.scrollTop = 0;
    (read().trim() || task?.photos?.length ? back : area).focus({ preventScroll: true });
  }
  function notebook(parent, p) {
    const head = add(parent, "div", null, "bookHead");
    const heading = add(head, "h2", t("Заметки", "Notes"));
    const count = add(heading, "small");
    const findLabel = t("Найти в заметках", "Search notes");
    const find = roundAction(head, "search", findLabel, () => {
      search.hidden = !search.hidden;
      find.setAttribute("aria-expanded", String(!search.hidden));
      if (search.hidden) {
        search.value = "";
        draw();
      } else search.focus();
    });
    find.setAttribute("aria-expanded", "false");
    const createNote = () => {
      search.value = "";
      draw();
      const block = add(list, "div");
      list.prepend(block);
      show({ date: localDate(), text: "" }, block);
      block.querySelector(".noteEditor").focus();
    };
    if (page) roundAction(head, "plus", t("Добавить заметку","Add note"), createNote);
    else button(head, t("Новая заметка", "New note"), createNote).className = "newProjectNote";
    const search = add(parent, "input", null, "projectSearch");
    search.type = "search";
    search.hidden = true;
    search.placeholder = findLabel;
    search.setAttribute("aria-label", findLabel);
    const list = add(parent, "div", null, "projectNotes");
    function show(note, block) {
      block.replaceChildren();
      block.entry = note;
      const actions = add(block, "div", null, "bookHead");
      if(note.pinned)glyph(actions,"star");
      linkedRows(block,note);
      add(
        actions,
        "small",
        !note.date
          ? t("Без даты", "Undated")
          : dateText(note.date, {
              day: "numeric",
              month: "short",
              ...(year(note.date) !== year(localDate())
                ? { year: "numeric" }
                : {}),
            }),
      );
      const journal = () => go(note.date);
      if (note.journal) button(actions, t("Из дневника", "Journal"), journal);
      else {
        roundAction(
          actions,
          "trash",
          t("Удалить заметку", "Delete note"),
          () => {
            if (!confirm(t("Удалить заметку?", "Delete note?"))) return;
            p.entries = (p.entries || []).filter((n) => n !== note);
            changed();
            draw();
          },
        ).classList.add("deleteNote");
        const open = roundAction(
          actions,
          "fullPage",
          t("Открыть заметку", "Open note"),
          () =>
            openDocument(open, null, p, note, () => {
              show(note, block);
              block.querySelector(".openNote")?.focus({ preventScroll: true });
            }),
        );
        open.classList.add("openNote");
      }
      const long = note.text.length > 180 || note.text.split("\n").length > 4;
      block.classList.toggle("compactNote", long);
      if (long || note.journal) {
        const text = add(block, "div", null, "noteBody markdownText");
        if (long) {
          const [title, snippet] = noteSummary(note.text);
          add(text, "strong", title);
          add(text, "span", snippet);
        } else renderMarkdown(text, note.text, null);
        text.tabIndex = 0;
        const open = note.journal
          ? journal
          : () => actions.querySelector(".openNote").click();
        text.onclick = (e) => {
          if (
            !e.target.closest("a,input") &&
            !window.getSelection()?.toString()
          )
            open();
        };
        text.onkeydown = (e) => {
          if (e.target === text && e.key === "Enter") {
            e.preventDefault();
            open();
          }
        };
        return;
      }
      let original = note.text;
      function finish() {
        if (!area.isConnected) return;
        if (!note.text.trim()) block.remove();
        else if (
          !original ||
          note.text.length > 180 ||
          note.text.split("\n").length > 4
        )
          show(note, block);
        count.textContent = list.children.length || "";
        find.hidden = !list.children.length && !search.value;
      }
      const area = noteEditor(add(block, "div"), {
        text: note.text,
        label: t("Заметка проекта", "Project note"),
        focus() {
          original = note.text;
        },
        finish() {
          area.blur();
          finish();
        },
        blur() {
          setTimeout(() => {
            if (!block.contains(root.activeElement)) finish();
          }, 0);
        },
        update(value) {
          saveProjectText(p, note, value);
          changed();
        },
        cancel() {
          saveProjectText(p, note, original);
          changed();
          if (original) show(note, block);
          else block.remove();
        },
      });
      area.classList.add("noteBody");
      if (!note.text)
        roundAction(
          actions,
          "confirm",
          t("Готово", "Done"),
          finish,
        ).onmousedown = (e) => e.preventDefault();
    }
    function draw() {
      list.replaceChildren();
      const notes = [
        ...(p.entries || []),
        ...index.related(p.id, "journal").map(({ item }) => ({
          date: item.date,
          text: model.notes[item.date],
          journal: true,
        })),
      ]
        .filter((n) => n.text?.trim())
        .sort((a, b) => Number(!!b.pinned)-Number(!!a.pinned) || b.date.localeCompare(a.date));
      find.hidden = !notes.length && !search.value;
      const query = search.value.toLowerCase().trim();
      const matches = notes.filter((n) => n.text.toLowerCase().includes(query));
      count.textContent = matches.length || "";

      for (const note of matches) show(note, add(list, "div"));
      if (query && !matches.length)
        add(list, "small", t("Ничего не найдено", "No results"));
    }
    search.oninput = draw;
    draw();
  }
  function directionPanel(parent) {
    const today = localDate();
    const head = add(parent, "div", null, "directionHead");
    add(head, "h2", t("В фокусе", "In focus"));
    const choose = add(parent, "div", null, "choose");
    choose.hidden = true;
    const toggle = button(head, t("Выбрать", "Choose"), () => {
      choose.hidden = !choose.hidden;
      toggle.setAttribute("aria-expanded", String(!choose.hidden));
    });
    const list = add(parent, "div", null, "directions");
    function draw() {
      list.replaceChildren();
      const pinned = allProjects().filter(inFocus);
      if (!pinned.length) {
        add(
          list,
          "small",
          t(
            "Каким делам хочется находить время?",
            "What do you want to make time for?",
          ),
        );
        return;
      }
      for (const p of pinned) {
        const line = add(list, "div", null, "direction");
        const about = button(line, p.title, () => openProject(p));
        if (p.focusYears?.includes(year(today)))
          add(about, "span", String(year(today)), "annualTag");
        if (p.why) add(about, "small", p.why);
      }
    }
    for (const p of allProjects()) {
      const label = add(choose, "label");
      const box = add(label, "input");
      box.type = "checkbox";
      box.checked = !!inFocus(p);
      add(label, "span", p.title);
      box.onchange = () => {
        p.pinned = box.checked;
        if (!box.checked && p.focusYears)
          p.focusYears = p.focusYears.filter((y) => y !== year(localDate()));
        changed();
        draw();
      };
    }
    entry(
      choose,
      t("Новое направление", "New direction"),
      (title) => {
        model.items.push({
          id: crypto.randomUUID(),
          type: "project",
          pinned: true,
          title,
        });
        refresh();
      },
      "direction",
    );
    draw();
  }
  let pendingOpen = false;
  function reviewTasks(items, action) {
    if (!items.length || items.some(item => index.get(item.id) !== item || item.done)) return false;
    if ((action === "delete" || action === "done") && items.some(outgoing)) {
      alert(t("Сначала отзовите поручение.","Withdraw the assignment first."));
      return false;
    }
    if (action === "done" && items.some(item => waitingFor(model,item))) {
      alert(t("Сначала завершите предыдущую задачу.","Finish the prerequisite first."));
      return false;
    }
    const count = items.length;
    if (action === "delete") {
      const prompt = count === 1
        ? t("Удалить дело «", "Delete “") + items[0].title + t("»?", "”?")
        : t("Удалить выбранные дела (", "Delete selected tasks (") + count + ")?";
      if (!confirm(prompt + (items.some(item => item.money)
        ? t(" Связанные суммы тоже удалятся.", " Associated amounts will also be deleted.") : ""))) return false;
      for (const item of items) model = removeItem(model, item.id);
    } else if (action === "done") {
      for (const item of items) model = setTaskDone(model, item, true, index);
    } else {
      // The scheduled slot is independent of a deadline and project membership.
      const moves = items.map(item => ({
        item, before: item.slot, after: action || (projectFor(item) ? "" : "later"),
      })).filter(move => move.before !== move.after);
      if (moves.length) {
        clearTimeout(hideUndo);
        toast.textContent = label(action) + (count > 1 ? " · " + moves.length : "") + " ";
        undoAction(() => {
          toast.replaceChildren();
          for (const {item, before, after} of moves) {
            if (index.get(item.id) === item && item.slot === after) item.slot = before;
          }
          refresh();
        });
        hideUndo = setTimeout(() => toast.replaceChildren(), 5000);
        for (const {item, after} of moves) item.slot = after;
      }
    }
    refresh();
    return true;
  }
  function pendingTasks(parent, today) {
    const entries = pendingForDay(model.items, today, shift);
    if (!entries.length) return;
    const fold = add(parent, "details", null, "pendingTasks");
    fold.open = pendingOpen;
    fold.ontoggle = () => {
      if (fold.isConnected) pendingOpen = fold.open;
      if (!fold.open && selecting) toggleMode();
    };
    add(fold, "summary", t("Незавершённые", "Unfinished") + " · " + entries.length);
    const tools = add(fold, "div", null, "reviewTools");
    const selection = new Set();
    let selecting = false;
    const rows = [];
    const all = button(tools, "", () => {
      const select = selection.size !== entries.length;
      selection.clear();
      if (select) for (const item of entries) selection.add(item);
      update();
    });
    const actions = button(tools, "", () => {
      const items = entries.filter(item => selection.has(item));
      if (items.length) edit(items[0], actions, null, items);
    });
    const toggle = button(tools, "", toggleMode);
    function toggleMode() {
      selecting = !selecting;
      selection.clear();
      update();
    }
    function update() {
      fold.classList.toggle("selecting", selecting);
      toggle.textContent = selecting ? t("Отмена", "Cancel") : t("Выбрать", "Select");
      all.textContent = selection.size === entries.length ? t("Снять все", "Deselect all") : t("Выбрать все", "Select all");
      all.hidden = actions.hidden = !selecting;
      actions.textContent = t("Действия", "Actions") + " · " + selection.size;
      actions.disabled = !selection.size;
      for (const {item, check, title} of rows) {
        check.checked = selection.has(item);
        check.setAttribute("aria-label", (selecting ? t("Выбрать · ", "Select · ") : t("Завершить · ", "Complete · ")) + item.title);
        title.setAttribute("aria-label", (selecting ? "" : t("Перенести · ", "Move · ")) + item.title);
      }
    }
    for (const item of entries) {
      const line = add(fold, "div", null, "pendingRow");
      const check = add(line, "input");
      check.type = "checkbox";
      check.onchange = () => {
        if (!selecting) return reviewTasks([item], "done");
        if (check.checked) selection.add(item);
        else selection.delete(item);
        update();
      };
      const caption = add(line, "div");
      const title = button(caption, item.title, () => selecting ? check.click() : edit(item, title, null, [item]));
      title.className = "pendingTitle";
      rows.push({item,check,title});
      const overdue = item.due && item.due <= today;
      const labels = [];
      if (item.slot && item.slot !== "later" && (!overdue || item.slot !== item.due)) labels.push(label(item.slot));
      if (overdue) labels.push(t("Срок · ", "Due · ") + label(item.due));
      add(caption, "small", labels.join(" · "));
      for (const [date, text] of [
        [today, t("Сегодня", "Today")],
        [shift(today, 1), t("Завтра", "Tomorrow")],
      ]) {
        if (item.slot === date) continue;
        const move = button(line, text, () => reviewTasks([item], date));
        move.setAttribute("aria-label", text + " · " + item.title);
      }
    }
    update();
  }
  function projectDeadlines(parent, date, range) {
    if (
      page &&
      (range || date > localDate() ||
        (date === localDate() && (selected !== date || focusedDay)))
    ) {
      for (const item of model.items) {
        if (
          item.type !== "task" ||
          item.done ||
          (range && !acceptsTask(item)) ||
          item.due !== date ||
          item.slot === date
        )
          continue;
        const link = button(parent, t("Срок · ", "Due · ") + item.title, () =>
          edit(item, link),
        );
        link.className = "projectLink taskDue";
      }
    }
    for (const p of allProjects().filter((p) => p.deadline === date)) {
      if (range?.filteredView && !range.matches.some(r => r.type === "deadline" && r.project === p)) continue;
      const link = button(parent, t("Срок · ", "Due · ") + p.title, () =>
        openProject(p),
      );
      link.className = "projectLink";
    }
  }
  function reflection(parent, d) {
    const link = button(
      parent,
      "",
      () => {
        const dock = parent
          .closest(".dayContent")
          .querySelector(".dock:not(.inlineTask)");
        folds(dock, true);
        dock.querySelector(".thought").focus();
      },
      t("Изменить мысль о себе", "Edit reflection"),
    );
    link.className = "remember";
    glyph(link, "person");
    add(link, "span", model.reflections[d]);
    link.hidden = !model.reflections[d]?.trim();
  }
  function personal(parent, journalDate) {
    const block = add(parent, "div", null, "personal");
    add(block, "h2", t("Что я замечаю в себе", "What I notice about myself"));
    const box = field(
      block,
      t("Мысль, к которой хочу вернуться…", "Something I want to revisit…"),
      model.reflections[journalDate],
      (value) => {
        if (value.trim()) model.reflections[journalDate] = value;
        else delete model.reflections[journalDate];
        const link = parent.closest(".dayContent").querySelector(".remember");
        if (link) {
          link.hidden = !value.trim();
          link.querySelector("span").textContent = value;
        }
      },
    );
    box.className = "thought";

    const dates = Object.keys(model.reflections)
      .filter((d) => d !== journalDate && model.reflections[d]?.trim())
      .sort()
      .reverse();
    const archive = add(block, "div");
    function show(limit) {
      archive.replaceChildren();
      for (const d of dates.slice(0, limit)) {
        const link = button(archive, "", () => {
          go(d);
          const dock = body.querySelector(".currentDay .dock:not(.inlineTask)");
          folds(dock, true);
          dock.querySelector(".thought").focus();
        });
        add(
          link,
          "small",
          dateText(d, { day: "numeric", month: "long", year: "numeric" }),
        );
        add(link, "span", model.reflections[d]);
      }
      if (dates.length > limit)
        button(archive, t("Ещё", "More"), () => show(limit + 6));
    }
    if (focusedDay) show(2);
  }
  function attachPayment(line, payment) {
    if (line.nextElementSibling?.classList.contains("attachPayment"))
      return;
    const attach = add(line.parentElement, "div", null, "attachPayment");
    line.after(attach);
    const project = choiceField(
      attach,
      t("Проект", "Project"),
      projectOptions(t("Выбрать проект", "Choose project")),
      "",
    );
    button(attach, t("Привязать", "Attach"), () => {
      if (!project.value) return;
      payment.legacy.projectId = project.value;
      attachProjectPayments(model);
      refresh();
    });
    button(attach, t("Отмена", "Cancel"), () => attach.remove());
  }
  function acceptsTask(task) {
    return (!reviewProject || projectFor(task)?.id === reviewProject) &&
      (!reviewPerson || task.people?.includes(reviewPerson)) &&
      (reviewMode === "all" || reviewMode === (task.done ? "done" : "task"));
  }
  let feedPayments = [];
  function dayPayments(card, d, payments, tasks) {
    const entries = payments.filter(payment => payment.date === d);
    if (!entries.length) return;
    const holder = add(card, "div", null, "dayPayments");
    for (const payment of entries) {
      if (payment.item && tasks.includes(payment.item)) continue;
      const line = button(holder, "", () => {
        if (payment.legacy) attachPayment(line, payment);
        else if (payment.item) edit(payment.item, line);
        else openProject(payment.project, line);
      });
      add(line, "span", payment.title);
      add(line, "strong", (payment.planned ? "≈ " : "") + price(payment));
    }
    if (entries.length > 1) moneySummary(holder, entries);
    if (!holder.childElementCount) holder.remove();
  }
  function occupiedDays() {
    const days = new Set(feedPayments.map(p => p.date));
    const today = localDate();
    for (const item of model.items) {
      if (item.type === "task") {
        days.add(item.slot);
        if (
          page &&
          !item.done &&
          item.due &&
          (item.due > today || (item.due === today && selected !== item.due))
        )
          days.add(item.due);
      }
      if (item.type === "project") {
        days.add(item.deadline);
        if (page)
          for (const note of item.entries || [])
            if (note.text?.trim()) days.add(note.date);
      }
    }
    for (const notes of [model.notes, model.reflections]) {
      for (const [date, text] of Object.entries(notes))
        if (text?.trim()) days.add(date);
    }
    for (const key of drafts.keys())
      if (key.startsWith("compose:")) days.add(key.slice(8));
    const years = new Set([
      year(selected),
      year(selected) - 1,
      year(localDate()) + 1,
      ...cache.keys(),
    ]);
    for (const record of calendar.records) {
      if (record.year <= year(selected)) years.add(record.year);
    }
    for (const y of years)
      for (const [n, plans] of yearEvents(y))
        if (plans.length) days.add(iso(y, n));
    return new Set(
      [...days].filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)),
    );
  }
  function stream(parent, future, days, range = null) {
    const list = add(parent, "div", null, "timeline");
    if (page) list.classList.add(future ? "upcoming" : "history");
    const end = shift(selected, 1);
    if (!page) days.add(end);
    const dates = [...days]
      .filter((d) =>
        range || (future ? d > selected && (page || d <= end) : d < selected),
      )
      .sort();
    if (!page || !future) dates.reverse();
    const prepend = page && !future;
    let cursor = 0,
      limit = future ? futureLimit : historyLimit;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!list.isConnected || !entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        const anchor = prepend && list.firstElementChild;
        const before = anchor && anchor.getBoundingClientRect().top;
        limit += 30;
        if (future) futureLimit = limit;
        else historyLimit = limit;
        appendBatch();
        if (anchor)
          dialog.scrollTop += anchor.getBoundingClientRect().top - before;
      },
      { root: dialog, rootMargin: "0px 0px 250px" },
    );
    if (future) futureObserver = observer;
    else historyObserver = observer;
    function appendBatch() {
      while (cursor < dates.length && cursor < limit)
        appendDay(dates[cursor++]);
      if (cursor < dates.length)
        observer.observe(
          prepend ? list.firstElementChild : list.lastElementChild,
        );
    }
    let lastMonth;
    appendBatch();
    function appendDay(d) {
      if (range && reviewSize > 1 && monthKey(d) !== lastMonth) {
        lastMonth = monthKey(d);
        const heading = button(list, dateText(d, { month: "long", year: "numeric" }), () => {
          reviewSize = 1;
          reviewDate = d;
          dialog.scrollTop = 0;
          render();
        });
        heading.className = "monthLink";
        moneySummary(list, range.payments.filter(op => monthKey(op.date) === lastMonth));
      }
      const visible = type => !range?.filteredView ||
        range.matches.some(r => r.date === d && r.type === type);
      const items = model.items.filter(
        (i) => i.type === "task" && i.slot === d && (!range || acceptsTask(i)),
      );
      const plans = events(d).filter(({p}) => !range ||
        (!reviewProject && (!reviewPerson || p.people?.includes(reviewPerson)) &&
          (reviewMode === "all" || reviewMode === "event")));
      const block = add(list, "div", null, "dayEntry");
      if (prepend) list.prepend(block);
      drop(block, d);
      const card = dayTitle(block, d);

      const agenda = add(card, "div", null, "dayAgenda");
      dayAgenda(agenda, d, plans, items);
      if (page) dayPayments(card, d, range?.payments || feedPayments, items);
      if (visible("deadline")) projectDeadlines(card, d, range);
      if (page && visible("note"))
        showProjectNotes(add(card, "div", null, "dailyProjectNotes"), d, range);
      const parts = visible("journal") ? noteParts(d) : [];
      parts.forEach((text, i) => {
        if (!text.trim()) return;
        const textBlock = add(card, "div", null, "dayText");
        const excerpt = button(
          textBlock,
          "",
          () => {
            const editor = field(
              textBlock,
              t("Текст", "Text"),
              parts[i],
              (value) => {
                parts[i] = value;
                writeParts(d, parts);
              },
            );
            editor.className = "excerpt";
            excerpt.replaceWith(editor);
            editor.dispatchEvent(new Event("fit"));
            editor.focus();
            editor.onblur = () => {
              if (!editor.value.trim()) editor.remove();
              else {
                excerpt.querySelector("span").textContent = editor.value;
                editor.replaceWith(excerpt);
              }
            };
          },
          t("Изменить запись", "Edit entry"),
        );
        excerpt.className = "excerpt";
        add(excerpt, "span", text);
      });
      if (visible("reflection")) reflection(add(card, "div", null, "dayText"), d);
      composer(card, d);
    }
    if (!list.childElementCount) list.remove();
  }
  function selectInFeed(date) {
    returnToReview = false;
    go(date);
  }
  function weekStrip(parent, start) {
    const days = add(parent, "div", null, "strip");

    for (let i = 0; i < 7; i++) {
      const d = shift(start, i),
        b = button(days, "", () =>
          page && occupiedDays().has(d) ? selectInFeed(d) : go(d),
        );
      b.title = dateText(d, { weekday: "long", day: "numeric", month: "long" });
      if (d === localDate()) b.setAttribute("aria-current", "date");
      b.dataset.date = d;
      drop(b, d);
      b.classList.toggle("active", selected === d);
      b.setAttribute("aria-pressed", String(selected === d));
      const stamp = add(b, "strong");
      add(stamp, "small", dateText(d, { weekday: "short" }));
      add(stamp, "span", dateText(d, { day: "numeric" }));
      updateStrip(d);
    }
  }
  function feedCalendar(parent, left, choose = selectInFeed) {
    const panel = add(parent, "div", null, "feedWeek");
    panel.hidden = true;
    const bar = add(panel, "div", null, "weekBar");
    const heading = add(bar, "strong");
    heading.setAttribute("aria-live", "polite");
    let month;
    for (const [icon, name, offset] of [
      ["previousWeek", t("Предыдущий месяц", "Previous month"), -1],
      ["today", t("Сегодня", "Today"), 0],
      ["nextWeek", t("Следующий месяц", "Next month"), 1],
    ]) {
      const control = button(bar, "", () => {
        if (offset) draw(monthAt(month, offset));
        else choose(localDate());
      }, name);
      control.setAttribute("aria-label", name);
      glyph(control, icon);
    }
    const grid = add(panel, "div", null, "strip");
    if (page && left) {
      const calendarLink = button(panel,t("Открыть календарь","Open calendar"), () =>
        document.querySelector('#dayNavigation [data-section="calendar"]')?.click());
      calendarLink.className = "mobileCalendar";
      glyph(calendarLink,"calendar");
    }
    function draw(first) {
      month = first;
      heading.textContent = dateText(first, {month:"long", year:"numeric"});
      grid.replaceChildren();
      const sunday = globalThis.planimo?.prefs?.firstDay === 0;
      const start = (weekDay(year(first), day(year(first), first)) - (sunday ? 0 : 1)) % 7;
      for (let i = 0; i < 7; i++)
        add(grid, "small", dateText(shift(first, i - start), {weekday:"short"}));
      const today = localDate();
      for (let d = first, end = monthAt(first, 1); d < end; d = shift(d, 1)) {
        const b = button(grid, String(+d.slice(-2)), () => {
          choose(d);
          if (left && drafts.has("quickTask")) focusEntry();
        });
        if (d === first) b.style.gridColumnStart = start + 1;
        b.dataset.date = d;
        b.setAttribute("aria-label", dateText(d, {dateStyle:"long"}));
        b.setAttribute("aria-pressed", String(d === selected));
        b.classList.toggle("active", d === selected);
        if (d === today) b.setAttribute("aria-current", "date");
        drop(b, d);
        updateStrip(d);
      }
    }
    panel.showMonth = () => draw(monthAt(selected));
    if (!left) return panel;
    const toggle = button(panel, t("Фокус дня, недели и месяца", "Day, week and month focus"), () => {
      plans.hidden = !plans.hidden;
      toggle.setAttribute("aria-expanded", String(!plans.hidden));
      if (!plans.hidden)
        for (const field of plans.querySelectorAll("textarea"))
          field.dispatchEvent(new Event("fit"));
    });
    toggle.className = "focusToggle";
    toggle.setAttribute("aria-expanded", "false");
    const plans = add(panel, "div", null, "weekFocus");
    plans.hidden = true;
    const daily = add(plans, "div");
    add(daily, "h2", dateText(selected));
    focus(daily, selected, t("Главное на день", "Main focus"));
    plans.append(...Array.from(left.children).reverse());
  }
  const quickBar = page && add(dialog, "div", null, "quickBar");
  const pageTabs = page && add(quickBar, "nav", null, "pageTabs");
  function closeQuickMenus() {
    for (const control of quickBar.querySelectorAll(
      ":scope > button[aria-expanded=true]",
    )) {
      control.setAttribute("aria-expanded", "false");
      quickBar.querySelector(
        "#" + control.getAttribute("aria-controls"),
      ).hidden = true;
    }
  }
  if (page) {
    header.before(quickBar);
    const sizeBar = new ResizeObserver(([entry]) => {
      requestAnimationFrame(() => {
        if (!entry.target.isConnected) return;
        const height = entry.target.offsetHeight;
        dialog.style.setProperty("--capture-height", height ? Math.min(height + 14, window.innerHeight * .52) + "px" : "0px");
      });
      quickBar.style.setProperty(
        "--menu-top",
        entry.target.offsetHeight + 18 + "px",
      );
    });
    lifetime.signal.addEventListener("abort", () => sizeBar.disconnect());
    quickBar.sizeBar = sizeBar;
    quickBar.addEventListener("focusin", (e) => {
      if (
        e.target.matches(".message") &&
        quickBar.classList.contains("compactDraft")
      ) {
        quickBar.classList.remove("compactDraft");
        e.target.dispatchEvent(new Event("fit"));
      }
      if (e.target.closest(".quickTask")) closeQuickMenus();
    });
    quickBar.addEventListener("focusout", (e) => {
      if (e.relatedTarget && !quickBar.contains(e.relatedTarget))
        closeQuickMenus();
    });
    pageTabs.setAttribute("aria-label", dialog.getAttribute("aria-label"));
    document.addEventListener(
      "pointerdown",
      (event) => {
        const path = event.composedPath();
        if (
          !path.includes(quickBar) &&
          !path.includes(choicePanel) &&
          quickBar.querySelector(".hasDraft")
        ) {
          quickBar.classList.add("compactDraft");
          if (quickBar.classList.contains("todayEntry"))
            quickBar.querySelector(".quickDate").lastChild.textContent = "";
        }
        if (
          !path.includes(pageTabs) &&
          !path.some((node) => node?.matches?.(".quickBar>button,.feedWeek"))
        )
          closeQuickMenus();
      },
      { capture: true, signal },
    );
    // Safari does not focus buttons on tap, so Escape may originate outside the bar.
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const opened = quickBar.querySelector(
        ":scope > button[aria-expanded=true]",
      );
      if (opened) {
        event.preventDefault();
        event.stopPropagation();
        closeQuickMenus();
        const target = opened.hidden || !opened.getClientRects().length
          ? body.querySelector(".dayName") : opened;
        target?.focus({preventScroll:true});
      }
    }, {capture: true, signal});
  }
  function showQuickDate(date) {
    const control = quickBar.querySelector(".quickDate");
    if (!control) return;
    const short =
      date === localDate()
        ? t("Сегодня", "Today")
        : dateText(date, {
            day: "numeric",
            month: "short",
            year: year(date) === year(localDate()) ? undefined : "numeric",
          });
    const today = date === localDate();
    control.lastChild.textContent =
      today && !quickBar.querySelector(".message")?.value.trim() ? "" : short;
    quickBar.classList.toggle("todayEntry", today);
    quickBar.classList.toggle("showYear", year(date) !== year(localDate()));
    control.title =
      t("Выбрать дату", "Choose date") +
      " · " +
      dateText(date, { dateStyle: "long" });
    control.setAttribute("aria-label", control.title);
  }
  let horizon = "week";
  const destination = () => horizon === "week" ? weekKey(selected)
    : horizon === "month" ? monthKey(selected) : horizon;
  function emptyView(parent, icon, heading, detail, actions = []) {
    const view = add(parent, "div", null, "emptyView");
    glyph(view, icon);
    add(view, "h3", heading);
    if (detail) add(view, "p", detail);
    if (actions.length) {
      const controls = add(view, "div", null, "emptyActions");
      for (const [name, run, symbol] of actions) {
        const control = button(controls, name, run);
        if (symbol) glyph(control, symbol);
      }
    }
    return view;
  }
  function startEntry(date, kind) {
    returnToReview = false;
    go(date);
    body.querySelector(".currentDay .dayActions ." + kind)?.closest("button")?.click();
  }
  function captureRow(parent) {
    const wrap = add(parent, "div", null, "inlineCapture");
    const create = parent === quickBar ? quickBar.querySelector(".homePlus") : button(wrap, mode === "tasks" && taskFilter !== "today"
      ? t("Добавить во входящие","Add to inbox") : t("Добавить задачу", "Add task"), focusEntry);
    if (parent !== quickBar) {
      create.className = "addDaily";
      glyph(create, "plus");
    }
    const dock = quickBar.querySelector(".quickTask,.collectionEntry");
    wrap.append(dock);
    const input = dock.querySelector(".message");
    wrap.classList.toggle("entering", !!input.value);
    wrap.onfocusout = () => requestAnimationFrame(() => {
      if (wrap.isConnected && !input.value && !wrap.matches(":focus-within") &&
          !dock.classList.contains("showOptions") && !root.querySelector(":popover-open"))
        wrap.classList.remove("entering");
    });
    wrap.onkeydown = event => {
      if (event.key === "Escape" && !event.defaultPrevented && !input.value) {
        wrap.classList.remove("entering");
        create.focus();
      }
    };
  }
  function focusEntry() {
    closeQuickMenus();
    const wrap = dialog.querySelector(".inlineCapture");
    wrap?.classList.add("entering");
    const input = (wrap || quickBar).querySelector(".message");
    input?.focus({preventScroll:true});
    if (mode !== "stream") input?.scrollIntoView({block:"nearest"});
  }
  function openSection(key) {
    globalThis.planimo?.closeCalendarEvent?.();
    returnToReview = false;
    if (key === "stream") selected = localDate();
    if (key === "review") reviewDate = selected;
    if (key === "tasks") taskFilter = "all";
    mode = key;
    focusedDay = key === "stream";
    dialog.scrollTop = 0;
    render();
  }
  let planMonth = false;
  const expandedPlanGroups = new Set();
  const movable = item => !item.done && !item.routine && !outgoing(item);
  function showPlanTarget(key) {
    if (key.startsWith("m")) {
      if (key !== monthKey(selected)) selected = key.slice(1) + "-01";
      planMonth = true;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
      selected = key;
      // A compact month shows dots, and a full cell only shows the first three entries.
      const cell = body.querySelector('[data-plan-date="'+key+'"]');
      if (!cell || !cell.querySelector(".planDateLink") ||
          cell.querySelector(".planDots").offsetHeight ||
          cell.querySelectorAll(".planLine,.feedTask").length >= 3) planMonth = false;
    }
  }
  function movePlanned(item, key) {
    if (!movable(item) || key === item.slot || !model.items.includes(item)) return;
    checkpoint();
    rememberMove(item, key);
    item.slot = key;
    showPlanTarget(key);
    refresh();
    revealTask(body,item);
  }
  function addPlannedTask(text, key) {
    showPlanTarget(key);
    const task = addFromBar(text, key, {fixedSlot:true});
    if (!root.querySelector("dialog[open]")) {
      quickBar.querySelector(".planNew")?.focus({preventScroll:true});
      revealTask(body,task);
    }
  }
  function planningToolbar() {
    const bar = add(quickBar,"div",null,"planNav periodBar");
    const first = planMonth ? monthAt(selected) : monday(selected);
    const last = planMonth ? shift(monthAt(first,1),-1) : shift(first,6);
    const heading = planMonth ? label(monthKey(selected)) :
      new Intl.DateTimeFormat(lang,{day:"numeric",month:"short",year:"numeric"})
        .formatRange(new Date(first+"T12:00"),new Date(last+"T12:00"));
    add(bar,"h2",heading.replace(/\s+г\.$/, "")).setAttribute("aria-live","polite");
    for (const [icon, name, dir] of [
      ["previousWeek", planMonth ? t("Предыдущий месяц","Previous month") : t("Предыдущая неделя","Previous week"), -1],
      ["nextWeek", planMonth ? t("Следующий месяц","Next month") : t("Следующая неделя","Next week"), 1],
    ]) roundAction(bar,icon,name,()=>{
      selected = planMonth ? monthAt(selected,dir) : shift(selected,dir*7);
      dialog.scrollTop = 0;
      render();
      quickBar.querySelector(".planNav button."+icon)?.focus({preventScroll:true});
    });
    button(bar,t("Сегодня","Today"),()=>{
      selected = localDate();
      dialog.scrollTop = 0;
      render();
      quickBar.querySelector(".planNav .today")?.focus({preventScroll:true});
    }).className="today";
    const tools=add(quickBar,"div",null,"planTools");
    const tabs=add(tools,"div",null,"switches planTabs");
    for (const [month,name] of [[false,t("Неделя","Week")],[true,t("Месяц","Month")]]) {
      const tab=button(tabs,name,()=>{
        planMonth=month;
        dialog.scrollTop=0;
        render();
        quickBar.querySelector('.planTabs [aria-pressed=true]')?.focus({preventScroll:true});
      });
      tab.setAttribute("aria-pressed",String(planMonth===month));
    }
  }
  function planningView(center) {
    const today = localDate();
    const period = planningPeriod({
      date:selected, month:planMonth, items:model.items, events, today,
      assigned:(calendar.assignments || []).filter(a=>a.to === page.uid),
    });
    planBoard(center,period,{
      month:planMonth, today, lang, t, add, button, roundAction, glyph, dateText,
      label, drop, focus, panel, expanded:expandedPlanGroups, byTime, move:movePlanned,
      tools:quickBar.querySelector(".planTools"), create:addPlannedTask,
      readDate:text=>parseTaskTitle(captureTags(text,recipients()).title, {
        today, currency:defaultCurrency(),
      }).date,
      row:(parent,item,choose)=>row(parent,item,false,choose),
      received:(parent,date)=>received(parent,date,true),
      openDay:selectInFeed,
      openWeek(date) {
        selected=date;
        planMonth=false;
        render();
        const cell=body.querySelector('[data-plan-date="'+date+'"]');
        cell.querySelector(".planDayLink").focus({preventScroll:true});
        cell.scrollIntoView({block:"nearest"});
      },
    });
  }
  function periodTasks(center) {
    const periods = add(center, "div", null, "switches horizons taskHorizons");
    for (const [key, name] of [["inbox", inbox], ["week", t("Неделя", "Week")], ["month", t("Месяц", "Month")], ["later", later]]) {
      const tab = button(periods, name, () => {
        horizon = key;
        render();
      });
      tab.setAttribute("aria-pressed", String(key === horizon));
      drop(tab, key === "week" ? weekKey(selected) : key === "month" ? monthKey(selected) : key);
    }
    const group = add(center, "div", null, "period");
    if (horizon === "week" || horizon === "month") {
      const month = horizon === "month";
      const bar = add(group, "div", null, "periodBar");
      add(bar, "h2", month ? label(destination()) : title.textContent);
      for (const [icon, name, dir] of [
        ["previousWeek", month ? t("Предыдущий месяц", "Previous month") : t("Предыдущая неделя", "Previous week"), -1],
        ["today", t("Сегодня", "Today"), 0],
        ["nextWeek", month ? t("Следующий месяц", "Next month") : t("Следующая неделя", "Next week"), 1],
      ]) roundAction(bar, icon, name, () => {
        selected = !dir ? localDate() : month ? monthAt(selected, dir) : shift(selected, dir * 7);
        render();
      });
    }
    tasks(group, destination());
    if (!model.items.some(i => i.type === "task" && i.slot === destination()))
      emptyView(group, "check", t("Здесь пока нет задач", "No tasks here yet"),
        horizon === "inbox" ? t("Запишите задачу без даты. День можно выбрать позже.", "Capture a task now and choose a day later.")
        : horizon === "later" ? t("Оставьте здесь дела, к которым хотите вернуться позже.", "Keep tasks here that can wait.")
        : horizon === "week" ? t("Сюда попадают дела на неделю без привязки к дню.", "Add tasks for this week without choosing a day.")
        : t("Запланируйте дело на месяц, а день выберите позже.", "Plan for the month and choose a day later."),
        [[t("Добавить задачу", "Add task"), focusEntry, "plus"]]);
  }
  function collectionEntry(parent = quickBar) {
    const project = mode === "projects";
    const hint = project ? t("Новый проект", "New project")
      : horizon === "inbox" ? t("Добавить во входящие", "Add to inbox")
      : horizon === "week" ? t("Добавить на неделю", "Add to week")
      : horizon === "month" ? t("Добавить на месяц", "Add to month")
      : t("Добавить на будущее", "Add for later");
    const form = entry(parent, hint, text => {
      if (project) {
        const existing = allProjects().find(p => p.title.toLowerCase() === text.toLowerCase());
        if (existing) return openProject(existing);
        projectOrigin = null;
        mode = crypto.randomUUID();
        model.items.push({id:mode, type:"project", title:text});
        refresh();
        dialog.scrollTop = 0;
      } else {
        const slot = destination();
        const task = addFromBar(text, slot);
        if (task.slot !== slot) savedElsewhere(task.slot);
        focusEntry();
      }
    }, project ? "newProject" : horizon === "inbox" ? "inboxTask" : "periodTask");
    form.className = "collectionEntry";
    const input = form.querySelector("input");
    input.className = "message";
    const save = form.querySelector("button");
    if (parent !== quickBar) {
      input.placeholder = t("Название проекта", "Project name");
      input.setAttribute("aria-label", input.placeholder);
      save.textContent = t("Создать проект", "Create project");
      save.title = save.textContent;
      const sync = () => save.disabled = !input.value.trim();
      input.addEventListener("input", sync);
      sync();
      return;
    }
    save.textContent = "";
    save.setAttribute("aria-label", hint);
    glyph(save, "plus");
  }
  function quickHeader(left, timeline) {
    quickBar.replaceChildren(pageTabs);
    quickBar.classList.remove("todayEntry", "showYear", "compactDraft");
    pageTabs.hidden = true;
    function trigger(panel, cls, text, label, icon) {
      const control = button(
        quickBar,
        text,
        () => {
          const show = panel.hidden;
          closeQuickMenus();
          if (show) {
            panel.showMonth?.();
            panel.hidden = false;
            control.setAttribute("aria-expanded", "true");
            if (control.matches(":focus-visible"))
              (
                panel.querySelector("[aria-pressed=true]") ||
                panel.querySelector("button")
              )?.focus({ preventScroll: true });
          }
        },
        label,
      );
      control.className = cls;
      panel.id = cls + "Panel";
      control.setAttribute("aria-controls", panel.id);
      control.setAttribute("aria-label", label);
      control.setAttribute("aria-expanded", "false");
      glyph(control, icon);
    }

    const home = mode === "stream" || mode === "tasks";
    quickBar.classList.toggle("homeBar", home);
    quickBar.classList.remove("capturing");
    if (mode === "stream") {
      button(quickBar, projects, () => openSection("projects")).className = "homeProjects";
      button(quickBar, t("План","Plan"), () => openSection("planning")).className = "homePlan";
      roundAction(quickBar, "note", t("Заметка дня","Day note"), () =>
        body.querySelector(".currentDay .dayActions .note")?.closest("button").click()).classList.add("dailyNote");
      roundAction(quickBar,"plus",t("Добавить задачу","Add task"),focusEntry).classList.add("homePlus");
    } else if (home) {
      const tabs = add(quickBar, "div", null, "homeTabs");
      for (const [key, name, icon] of [
        ["stream", t("Сегодня","Today"),"calendar"], ["tasks",t("Задачи","Tasks"),"taskList"]
      ]) {
        const control = button(tabs, name, () => openSection(key));
        glyph(control, icon);
        control.setAttribute("aria-pressed", String(mode === key));
      }
      if (mode === "tasks") add(quickBar,"h1",t("Задачи","Tasks"),"mobileTitle");
      roundAction(quickBar,"folder",t("Проекты","Projects"),() => openSection("projects")).classList.add("homeProjects");
      roundAction(quickBar,"plus",t("Добавить задачу","Add task"),focusEntry).classList.add("homePlus");
    }
    if (timeline) {
      feedCalendar(quickBar, left);
      const short =
        selected === localDate()
          ? t("Сегодня", "Today")
          : dateText(selected, { day: "numeric", month: "short" });
      trigger(
        quickBar.querySelector(".feedWeek"),
        "quickDate",
        short,
        t("Выбрать дату", "Choose date") + " · " + short,
        "calendar",
      );
    }
    if (mode === "planning") planningToolbar();
    else if (mode === "reader") {
      quickBar.style.setProperty("--menu-top","52px");
      if (mode === "reader" && Object.values(model.notes).some(text => text?.trim())) {
        const action = button(quickBar, t("Новая запись", "New entry"), () => startEntry(localDate(), "note"));
        action.className = "sectionAction";
        glyph(action, "note");
      }
    } else if (mode === "projects" && !allProjects().length) {
      add(quickBar, "strong", t("Проекты", "Projects"), "sectionName");
    } else if (mode === "tasks" && taskFilter !== "today") {
      horizon = "inbox";
      collectionEntry();
    } else if (mode === "projects" || mode === "later") collectionEntry();
    else composer(quickBar, timeline ? selected : localDate(), null, true);
    if ((timeline && !focusedDay) || mode === "review") feedPeriods(quickBar);
    for(const target of quickBar.querySelectorAll(".homeProjects")){
      target.ondragenter=()=>{
        if(!drag || quickBar.querySelector(".dropProjects"))return;
        const list=add(quickBar,"div",null,"dropProjects");
        for(const p of recentProjects())projectDrop(button(list,p.title,()=>openProject(p)),p);
      };
    }
    const active = pageTabs.querySelector(".active")?.textContent;
    trigger(
      pageTabs,
      "quickMenu",
      "",
      t("Разделы", "Sections") + " · " + active,
      "stream",
    );
  }
  function markDate(event) {
    if (!page) return;
    // A view change rebuilds the cells, while a normal repaint reuses them.
    if (event?.type === "hourzo-painted" && document.querySelector(".planner-date")) return;
    host.toggleAttribute("data-split", document.body.classList.contains("planner-split"));
    document.querySelector(".planner-date")?.classList.remove("planner-date");
    if (
      mode !== "stream" ||
      (!focusedDay && selected === localDate()) ||
      Number(document.querySelector("#year").value) !== year(selected)
    )
      return;
    const cell = document.querySelector('#board .day[data-date="' + selected + '"]');
    cell?.classList.add("planner-date");
    if (cell && host.hasAttribute("data-split")) {
      const scroll = document.querySelector("#scroll");
      const {left, right} = cell.getBoundingClientRect();
      const edge = scroll.getBoundingClientRect().left;
      const start = edge + (cell.closest(".row").querySelector(".label")?.offsetWidth ?? 0);
      const end = edge + scroll.clientWidth;
      const margin = Math.min(48, (end - start) / 4);
      if (right > end) scroll.scrollLeft += right - end + margin;
      else if (left < start) scroll.scrollLeft -= start - left + margin;
    }
  }
  function canRefresh() {
    return !closeDocument &&
      !drafts.size &&
      !root.querySelector(
        ".moneyEditor,.calendarEvent,.inlineTask,.editing:not(.quickTask),.writing,dialog[open],.pendingTasks.selecting",
      ) &&
      !root.activeElement?.matches("input,textarea,[contenteditable]");
  }
  function updateCalendar({ detail }) {
    const current = store.current?.();
    if (current && current.revision > calendar.revision) calendar = current;
    cache.set(detail.year, schedule(detail.year, detail.plans));
    if (canRefresh()) render();
  }
  function render() {
    closeDocument?.();
    if(rollRoutines(model.items,localDate()))changed();
    pendingTitleSort = false;
    if (page) focusedDay = mode === "stream";
    // Reconcile completed family assignments with the original personal task.
    for (const a of calendar.assignments || []) {
      const original = index.get(a.id);
      if (a.done && a.from === page?.uid && original?.type === "task" && !original.done && !waitingFor(model,original)) {
        model = setTaskDone(model,original,true,index);
        index = workspaceIndex([],model);
        changed();
      }
    }
    paintPlanner();
  }
  const wideDay = matchMedia("(min-width:1100px)");
  wideDay.addEventListener("change", () => {
    if (page && host.hasAttribute("data-project")) render();
  }, {signal:lifetime.signal});
  function revealTask(container, task) {
    requestAnimationFrame(() => {
      const row = container.querySelector('[data-task-id="' + CSS.escape(task.id) + '"]');
      row?.scrollIntoView({block:"nearest"});
    });
  }
  function changeSideDate(date) {
    selected = date;
    dialog.querySelector(".todayAlongside")?.remove();
    alongside();
  }
  function alongside() {
    const beside = add(dialog, "aside", null, "todayAlongside");
    const content = dayTitle(beside, selected, true);
    drop(content, selected);
    const agenda = add(content, "div", null, "dayAgenda");
    const items = model.items.filter(i => i.type === "task" && i.slot === selected);
    todayAgenda(agenda, selected, events(selected), items, true);
    drop(agenda,selected);
    const bar = add(beside, "div", null, "sideBar");
    button(bar, projects, () => mode === "projects" ? go(selected) : openSection("projects")).className = "homeProjects";
    roundAction(bar, "note", t("Заметка дня","Day note"), () => startEntry(selected, "note"));
    const key = "sideToday:" + selected;
    const form = entry(bar, t("Добавить задачу","Add task"), text => {
      const task = addFromBar(text, selected);
      if(!root.querySelector("dialog[open]"))dialog.querySelector(".sideBar .homePlus")?.click();
      if (task.slot !== selected) savedElsewhere(task.slot);
      else revealTask(dialog.querySelector(".todayAlongside"), task);
    }, key);
    form.className = "sideEntry";
    form.hidden = !drafts.has(key);
    const submit = form.querySelector("button");
    submit.setAttribute("aria-label",submit.title);
    submit.textContent = "";
    glyph(submit,"confirm");
    const input = form.querySelector("input");
    const plus = roundAction(bar, "plus", t("Добавить задачу","Add task"), () => {
      form.hidden = false;
      input.focus({preventScroll:true});
    });
    plus.classList.add("homePlus");
    input.onkeydown = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      drafts.delete(key);
      input.value = "";
      form.hidden = true;
      plus.focus();
    };
    input.onblur = () => {
      if (!input.value.trim()) form.hidden = true;
    };
  }
  function paintPlanner() {
    futureObserver?.disconnect();
    historyObserver?.disconnect();
    closeFields();
    selects.close();
    markDate();
    const previousDay = dialog.querySelector(".todayAlongside");
    const dayScroll = previousDay?.scrollTop ?? (projectOrigin?.mode === "stream" ? projectOrigin.scroll : 0);
    body.replaceChildren();
    previousDay?.remove();
    host.toggleAttribute("data-daily", page && mode === "stream");
    host.toggleAttribute("data-project", mode === "projects" || index.get(mode)?.type === "project");

    const start = monday(selected),
      end = shift(start, 6);
    title.textContent =
      dateText(
        start,
        monthKey(start) === monthKey(end) ? { day: "numeric" } : undefined,
      ) +
      "–" +
      dateText(end);
    const rail = add(body, "div", null, "rail");
    const center = add(rail, "section"),
      left = add(rail, "aside"),
      right = add(body, "article");
    for (const [key, name, hint] of [
      [
        monthKey(selected),
        dateText(selected, { month: "long" }),
        t("Главное на месяц", "This month"),
      ],
      [
        weekKey(selected),
        t("На неделе", "This week"),
        t("Что важно на неделе?", "What matters this week?"),
      ],
    ]) {
      const group = add(left, "div");
      add(group, "h2", name);
      focus(group, key, hint);
      drop(group, key);
    }
    const peopleList = add(body, "datalist");
    peopleList.id = "plannerPeople";
    for (const name of new Set(
      [...model.items, ...(model.operations || [])].flatMap(
        (item) => item.people || [],
      ),
    ))
      add(peopleList, "option", name).value = name;
    const tabs = pageTabs || add(center, "nav");
    tabs.replaceChildren();
    for (const [key, name] of [
      ["stream", page ? t("Сегодня","Today") : t("Лента", "Feed")],
      ...(page ? [["tasks",t("Задачи","Tasks")], ["planning",t("Планирование","Planning")], ["review",t("Обзор","Summary")]] : []),
      ...(!page ? [["", t("Неделя", "Week")]] : []),
      ["projects", projects],
      ["later", page ? t("Без даты", "Unscheduled") : t("Дела", "Tasks")],
    ]) {
      const b = button(
        tabs,
        !page && key === "stream" && mode === "stream" && focusedDay
          ? returnToReview
            ? page ? t("К итогам", "Back to summary") : t("К обзору", "Review")
            : t("Вся лента", "Full feed")
          : name,
        () => {
          if (page) return openSection(key);
          if (key === "stream") {
            if (mode === "stream" && focusedDay) return leaveDay();
            selected = localDate();

            historyLimit = 14;
          }
          focusedDay = false;
          dialog.scrollTop = 0;
          returnToReview = false;
          mode = key;
          render();
        },
      );
      b.classList.toggle(
        "active",
        key === mode || (key === "projects" && !!index.get(mode)),
      );
    }
    if(page){
      button(tabs,t("Поиск","Search")+(matchMedia("(pointer:fine)").matches?"  ⌘K":""),findAnything);
      const brief=document.querySelector("#dailyBrief");
      if(brief)button(tabs,t("Сводка дня","Daily digest"),async()=>{
        closeQuickMenus();
        if(await flush())brief.click();
      });
    }
    button(tabs, t("Дневник", "Journal"), () => {
      dialog.scrollTop = 0;
      focusedDay = false;
      returnToReview = false;
      mode = "reader";
      render();
    }).className = mode === "reader" ? "active read" : "read";
    if (
      !page &&
      (mode === "stream" ||
        mode === "projects" ||
        index.get(mode)?.type === "project")
    ) {
      ["stream", "calendar", "folder", "check", "book"].forEach((key, i) =>
        glyph(tabs.children[i], key),
      );
    }
    const reviewing = mode === "review";
    if (!page) button(tabs, t("Обзор", "Review"), () => {
      if (!reviewing) reviewDate = selected;
      mode = "review";
      focusedDay = false;
      returnToReview = false;
      dialog.scrollTop = 0;
      render();
    }).classList.toggle("active", reviewing);
    dialog.classList.toggle("reviewing", reviewing);
    dialog.classList.toggle("reading", mode === "reader");
    const timeline = mode === "stream";
    const tasksMode = page && mode === "tasks";
    const planning = page && mode === "planning";
    dialog.classList.toggle("planning", !!planning);
    dialog.classList.toggle("daily", !!page && timeline);
    dialog.classList.toggle("tasksMode", !!tasksMode);
    page?.sectionChanged?.(index.get(mode)?.type === "project" ? "projects" : mode);
    feedPayments = page && (timeline || reviewing) ? moneyEntries(model, projectFor) : [];
    dialog.classList.toggle("streaming", tasksMode || timeline || (page && reviewing));
    dialog.classList.toggle("oneDay", timeline && focusedDay);
    const projectPage =
      mode === "projects" || index.get(mode)?.type === "project";
    dialog.classList.toggle("projects", projectPage);
    dialog.classList.toggle("single", planning || tasksMode || timeline || projectPage || reviewing || (page && (mode === "later" || mode === "reader")));
    if (page) {
      for (const b of tabs.children)
        b.setAttribute("aria-pressed", String(b.classList.contains("active")));
      quickHeader(left, timeline || reviewing);
    } else if (timeline || projectPage || reviewing) {
      tabs.append(exitButton);
    } else header.append(exitButton);

    if (planning) {
      left.remove();
      right.remove();
      planningView(center);
      return;
    }
    if (tasksMode) {
      left.hidden = true;
      add(right, "h1", t("Задачи", "Tasks"), "taskListTitle");
      taskList(right);
      return;
    }
    if (reviewing) {
      left.hidden = true;
      right.remove();
      review(center);
      return;
    }
    if (mode === "reader") {
      left.hidden = true;
      title.textContent = t("Дневник", "Journal");
      readJournal(center, right);
      return;
    }
    const days = timeline && !focusedDay ? occupiedDays() : null;
    if (timeline) {
      if (!page && selected === localDate())
        title.textContent = t("Мой день", "My day");

      if (!focusedDay) stream(right, !page, days);
    } else if (page && mode === "later") {
      right.remove();
      left.hidden = true;
      periodTasks(center);
      return;
    } else if (mode === "later") {
      for (const key of [weekKey(selected), monthKey(selected), "later"]) {
        const group = add(center, "div", null, "period");
        add(group, "h2", label(key));
        tasks(group, key);
      }
    } else if (mode === "projects") {
      if (page) projectDirectory(center);
      else {
        directionPanel(center);
        projectList(center);
      }
    } else if (mode) {
      const p = index.get(mode);
      const heading = add(page ? quickBar : center, "h2", null, "projectTitle");
      const progress = document.createElement("span");
      const jobs = index.related(p.id, "task");
      const count = jobs.filter(({ item }) => item.done).length;
      progress.className = "progress";
      progress.style.setProperty(
        "--done",
        (jobs.length ? count / jobs.length : 0) + "turn",
      );
      progress.title =
        t("Выполнено", "Completed") + " " + count + " / " + jobs.length;
      if (page) {
        const back = roundAction(
          heading,
          "previousWeek",
          t("Назад", "Back"),
          leaveProject,
        );
        heading.prepend(back);
        heading.title = progress.title;
      } else heading.prepend(progress);
      const renameLabel = t("Переименовать проект", "Rename project");
      const name = button(
        heading,
        p.title,
        () => {
          const edit = simpleInput(heading, renameLabel, p.title);
          edit.className = "projectName";
          name.hidden = true;
          name.after(edit);
          function finish(save) {
            const title = edit.value.trim();
            if (save && title && title !== p.title) {
              p.title = title;
              name.textContent = title;
              changed();
            }
            edit.onblur = null;
            edit.remove();
            name.hidden = false;
          }
          edit.onblur = () => finish(true);
          edit.onkeydown = (e) => {
            if (e.isComposing || !["Escape", "Enter"].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            finish(e.key === "Enter");
            name.focus();
          };
          edit.select();
        },
        renameLabel,
      );
      name.className = "projectName";
      projectDrop(name,p);
      const overview = add(center, "div", null, "projectOverview");
      field(
        overview,
        t("Описание проекта", "Project description"),
        p.why,
        (value) => (p.why = value),
      ).className = "focus aboutProject";
      const y = year(localDate());
      const pin = button(overview, t("В фокусе на ", "Focus for ") + y, () => {
        const years = new Set(p.focusYears);
        if (years.has(y)) years.delete(y);
        else years.add(y);
        p.focusYears = [...years];
        pin.setAttribute("aria-pressed", String(years.has(y)));
        changed();
      });
      pin.className = "yearPin";
      pin.setAttribute("aria-pressed", String(!!p.focusYears?.includes(y)));
      focus(
        overview,
        p.id,
        t("Примерные сроки и планы…", "Rough dates and plans…"),
      );
      overview.append(pin);
      projectSettings(overview, p);
      if(page){
        const tools=add(overview,"div",null,"flowTools projectJump");
        button(tools,t("Задачи","Tasks"),()=>overview.querySelector(".feedTask,.addDaily")?.scrollIntoView({block:"center"}));
        button(tools,t("Заметки","Notes"),()=>center.querySelector(".bookHead")?.scrollIntoView({block:"start"}));
        button(tools,t("Материалы","Materials"),()=>materials(p));
        const settings=overview.querySelector(".projectSettings");
        const archive=button(settings,p.archived?t("Вернуть из архива","Unarchive"):t("В архив","Archive"),()=>{
          p.archived=!p.archived;
          mode="projects";projectOrigin=null;refresh();
        });
        glyph(archive,"folder");
        if(!jobs.length)button(settings,t("Сделать задачей","Turn into task"),()=>{
          checkpoint();
          p.type="task";p.slot=p.originalSlot||"inbox";p.done=false;
          p.description=[p.why,...(p.entries||[]).map(n=>n.text)].filter(Boolean).join("\n\n");
          delete p.archived;
          mode="tasks";taskFilter="all";projectOrigin=null;
          refresh();
        });
      }
      add(
        overview,
        "h2",
        page ? "" : t("Дела проекта", "Project tasks"),
        "projectTasks",
      );
      tasks(overview, "", p);
      if (store.photos && (p.photos?.length || p.files?.length)) taskGallery(center,p,store.photos,
        {add, button, roundAction, glyph, t, changed, flush});
      notebook(center, p);
    } else {
      weekStrip(center, start);
    }
    left.hidden = Boolean(mode);
    if (projectPage) {
      if (page && wideDay.matches && host.hasAttribute("data-split")) {
        alongside();
        dialog.querySelector(".todayAlongside").scrollTop = dayScroll;
      }
      right.remove();
      return;
    }

    const dayBlock = add(right, "div", null, "currentDay");
    const group = timeline ? dayTitle(dayBlock, selected) : dayBlock;
    if (!timeline)
      add(
        group,
        "h2",
        dateText(selected, { weekday: "long", day: "numeric", month: "long" }),
      );
    if (!timeline) focus(group, selected, t("Главное на день", "Main focus"));
    const agenda = timeline ? add(group, "div", null, "dayAgenda") : group;
    if (timeline) {
      drop(dayBlock, selected);
      const tasksToday = model.items.filter(i => i.type === "task" && i.slot === selected);
      if (page && selected === localDate()) pendingTasks(agenda, selected);
      dayAgenda(agenda, selected, events(selected), tasksToday);
      if (page) dayPayments(group, selected, feedPayments, tasksToday);
    } else {
      appointments(agenda, events(selected), selected);
      tasks(agenda, selected);
    }
    projectDeadlines(group, selected);
    if (page && timeline)
      showProjectNotes(add(group, "div", null, "dailyProjectNotes"), selected);

    const parts = timeline
      ? noteParts(selected)
      : [model.notes[selected] || ""];
    parts.forEach((_, i) => {
      const textBlock = timeline ? add(group, "div", null, "dayText") : right;
      const journalParent = timeline
        ? add(textBlock, "div", null, "journalSheet")
        : right;
      const journalHeader = add(
        journalParent,
        "h2",
        t("Дневник", "Journal"),
        "journalTitle",
      );
      const d = selected;
      const editors = add(journalHeader, "span", null, "editors");
      const journal = field(
        journalParent,
        t("Что хочется запомнить?", "What would you like to remember?"),
        parts[i],
        (value) => {
          parts[i] = value;
          if (timeline) writeParts(d, parts);
          else editDay(d, value);
          updateStrip(d);
        },
      );
      journal.className = "journal";
      if (
        timeline &&
        !model.notes[d] &&
        !dialog.classList.contains("writing")
      ) {
        journal.hidden = journalHeader.hidden = true;
      } else if (
        d > localDate() &&
        !model.notes[d] &&
        !dialog.classList.contains("writing")
      ) {
        journalHeader.hidden = journal.hidden = true;
        const reveal = button(right, t("＋ Заметка", "＋ Note"), () => {
          journalHeader.hidden = journal.hidden = false;
          reveal.remove();
          journal.focus();
        });
      }
      if (timeline) {
        const saveQuote = button(editors, t("Запомнить", "Keep"), () => {
          const quote = journal.value
            .slice(journal.selectionStart, journal.selectionEnd)
            .trim();
          if (!quote) return;
          const box = group.querySelector(".thought");
          box.value = [box.value, quote].filter(Boolean).join("\n\n");
          box.dispatchEvent(new Event("input"));
          journal.setSelectionRange(journal.selectionEnd, journal.selectionEnd);
          saveQuote.hidden = true;
          folds(group.querySelector(".dock:not(.inlineTask)"), true);
          box.focus();
        });
        saveQuote.className = "saveQuote";
        saveQuote.hidden = true;
        saveQuote.onmousedown = (e) => e.preventDefault();
        journal.onselect = () =>
          (saveQuote.hidden =
            !journal.value
              .slice(journal.selectionStart, journal.selectionEnd)
              .trim() || dialog.classList.contains("writing"));
      }
      let pageOffset = 0;
      const expand = button(editors, "", () => {
        const fraction =
          timeline && !dialog.classList.contains("writing")
            ? Math.max(0, -journal.getBoundingClientRect().top + 56) /
              Math.max(1, journal.clientHeight - dialog.clientHeight)
            : journal.scrollTop /
              Math.max(1, journal.scrollHeight - journal.clientHeight);
        if (!dialog.classList.contains("writing"))
          pageOffset = dialog.scrollTop;
        const wide = dialog.classList.toggle("writing");
        if (page) host.toggleAttribute("data-writing", wide);
        if (timeline) textBlock.classList.toggle("expanded", wide);
        body.querySelector(".rail").inert = wide;
        for (const b of header.querySelectorAll("button:not(:last-child)"))
          b.disabled = wide;
        updateSize();
        if (!wide) journal.dispatchEvent(new Event("fit"));
        if (wide) journal.focus({ preventScroll: true });
        else expand.focus({ preventScroll: true });
        dialog.scrollTop = wide ? 0 : pageOffset;
        journal.scrollTop =
          fraction * (journal.scrollHeight - journal.clientHeight);
      });
      function updateSize() {
        const wide = dialog.classList.contains("writing");
        expand.className = "expand";
        expand.replaceChildren();
        glyph(expand, wide ? "collapse" : "fullPage");
        expand.setAttribute("aria-expanded", String(wide));
        expand.title = wide
          ? t("Свернуть", "Collapse")
          : t("Развернуть", "Expand");

        expand.setAttribute("aria-label", expand.title);
        const heading = dateText(d, {
          day: "numeric",
          month: "long",
          ...(year(d) === year(localDate())
            ? { weekday: "long" }
            : { year: "numeric" }),
        });
        journalHeader.firstChild.textContent = wide
          ? heading[0].toLocaleUpperCase(lang) + heading.slice(1)
          : timeline
            ? ""
            : t("Дневник", "Journal");
      }
      updateSize();

      let note = model.items.find((i) => i.type === "journal" && i.date === d);
      if (i === parts.length - 1) {
        function ensureJournal() {
          if (!note) {
            note = { id: crypto.randomUUID(), type: "journal", date: d };
            model.items.push(note);
          }
          return note;
        }
        const links = add(journalHeader, "div", null, "linkMenu");
        links.popover = "auto";
        const names = note
          ? index.related(note.id, "project").map((r) => r.item.title)
          : [];
        const hint = !page ? t("Проекты дня", "Day projects")
          : allProjects().length ? t("Люди и проекты", "People and projects") : t("Люди", "People");
        const link = button(
          editors,
          "",
          () => links.togglePopover(),
          [hint, ...names].join(" · "),
        );
        link.setAttribute("aria-label", hint);
        link.className = names.length ? "linked" : "";
        link.classList.add("journalDetails");
        glyph(link, "person");
        if (page) link.append(hint);
        link.setAttribute("aria-expanded", "false");
        links.ontoggle = () => {
          link.setAttribute("aria-expanded", String(links.matches(":popover-open")));
          if (links.matches(":popover-open")) {
            const rect = link.getBoundingClientRect();
            links.style.left =
              Math.max(8, rect.right - links.offsetWidth) + "px";
            const below = rect.bottom + 6;
            const above = rect.top - links.offsetHeight - 6;
            links.style.top = Math.max(8, below + links.offsetHeight <= innerHeight - 8
              ? below : above >= 8 ? above : innerHeight - links.offsetHeight - 8) + "px";
          }
        };
        add(links, "small", t("Люди", "People"));
        const participants = peopleInput(links, note || {});
        participants.oninput = () => {
          ensureJournal().people = readPeople(participants.value);
          changed();
        };
        if (allProjects().length) add(links, "small", t("Проекты", "Projects"));
        const search = add(links, "input");
        search.hidden = allProjects().length < 6;
        search.placeholder = t("Найти проект", "Find project");
        search.oninput = () => {
          for (const b of links.querySelectorAll("button"))
            b.hidden = !b.textContent
              .toLowerCase()
              .includes(search.value.trim().toLowerCase());
        };
        for (const p of allProjects()) {
          let linked =
            note && index.related(note.id).some((r) => r.item.id === p.id);
          const option = button(links, (linked ? "✓ " : "") + p.title, () => {
            const item = ensureJournal();
            if (linked)
              model.links = model.links.filter(
                (l) => l.source !== item.id || l.target !== p.id,
              );
            else model = connect(model, item.id, p.id);
            index = workspaceIndex([], model);
            changed();
            option.setAttribute("aria-pressed", String(!linked));
            option.textContent = (linked ? "" : "✓ ") + p.title;
            linked = !linked;
            link.classList.toggle("linked", !!index.related(item.id, "project").length);
          });
          option.setAttribute("aria-pressed", String(!!linked));
        }
      }
    });
    if (timeline) {
      reflection(add(group, "div", null, "dayText"), selected);
      composer(group, selected);
      if (!focusedDay) stream(right, !!page, days);
    }
  }
  let width;
  let measureToolbar;
  const observer = new ResizeObserver(() =>
    requestAnimationFrame(() => {
      measureToolbar?.();
      if (width !== body.clientWidth) {
        width = body.clientWidth;
        for (const area of body.querySelectorAll("textarea:not([hidden])"))
          area.dispatchEvent(new Event("fit"));
      }
    }),
  );
  observer.observe(body);
  if (page) {
    host.dataset.plannerRoot = "";
    // Keep the shared calendar form in the light DOM so its controls retain their styles and IDs.
    add(root, "slot").name = "event";
    const toolbar = document.querySelector("body > header");
    const measure = () =>
      host.style.setProperty(
        "--toolbar",
        toolbar.getBoundingClientRect().height + "px",
      );
    window.addEventListener("hourzo-calendar", updateCalendar);
    window.addEventListener("hourzo-layout", markDate);
    window.addEventListener("hourzo-painted", markDate);
    page.updateTasks?.(model);
    close.openSection = openSection;
    close.focusInbox = () => {
      mode = "tasks";
      taskFilter = "inbox";
      horizon = "inbox";
      focusedDay = false;
      dialog.scrollTop = 0;
      render();
      focusEntry();
    };
    close.focusTask = () => {
      if (closeDocument || root.querySelector(
        ".moneyEditor,.calendarEvent,.inlineTask,.editing:not(.quickTask),.writing,dialog[open],:popover-open",
      )) return;
      // Do not silently redate a draft when the user returns from another view.
      const target = drafts.has("quickTask") ? selected : localDate();
      if (mode !== "stream" || selected !== target) selectInFeed(target);
      closeQuickMenus();
      focusEntry();
    };
    close.showDate = (date) => {
      if (dialog.classList.contains("writing"))
        body.querySelector('.expand[aria-expanded="true"]')?.click();
      mode = "stream";
      returnToReview = false;
      go(date);
    };
    observer.observe(toolbar);
    measure();
    dialog.setAttribute("role", "region");
    dialog.addEventListener("keydown", (e) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !root.querySelector("dialog[open],:popover-open")
      )
        dialog.oncancel(e);
    });
    measureToolbar = measure;
  }
  document.body.append(host);
  if (!page) dialog.showModal();
  dialog.focus({ preventScroll: true });
  render();
  document.addEventListener("visibilitychange",()=>{if(document.hidden && dirty) flush()},{signal});
  const completed=/^#completed=([a-f0-9]{32})$/.exec(location.hash);
  if(completed){
    history.replaceState(history.state,"",location.pathname+location.search);
    const notice=calendar.assignments?.find(a=>a.signal===completed[1] && a.from===page?.uid && a.done);
    if(notice){
      const item=model.items.find(i=>i.after===notice.id && !i.done && i.type==="task") || index.get(notice.id);
      if(item)openDocument(dialog,item,projectFor(item),null,render);
    }
  }
  window.addEventListener("beforeunload", unload);
  // A digest can be opened alongside the planner on wide screens.
  window.addEventListener("hourzo-reminder-edit", ({detail}) => {
    if (dirty || running || !canRefresh()) return;
    undo=null;
    previous = detail;
    model = editablePlanner(previous);
    index = workspaceIndex([],model);
    moveLegacyNotes();
    render();
  }, {signal});
  if (cached) {
    // Refresh in the background, without replacing edits made since opening.
    loadPlanner().then(fresh => {
      if (lifetime.signal.aborted) return;
      if (fresh.locked) return location.reload();
      if (dirty || running || previous !== mine.planner || !canRefresh()) return;
      if (JSON.stringify(previous) === JSON.stringify(fresh.mine.planner) &&
          fresh.doc.revision <= calendar.revision) return;
      undo=null;
      previous = fresh.mine.planner;
      model = editablePlanner(previous);
      index = workspaceIndex([], model);
      moveLegacyNotes();
      calendar = fresh.doc;
      cache.clear();
      page.updateTasks?.(model);
      render();
    }).catch(error => {
      if (!lifetime.signal.aborted && [401, 403].includes(error.status)) location.reload();
    });
  }
  return close;
}
const icons = {
  flag:"M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0",
  openItem:"M10 5H6q-3 0-3 3v10q0 3 3 3h10q3 0 3-3v-4M13 3h8v8M21 3 10 14",
  depends:"M4 3h5v5H4zM15 16h5v5h-5zM6.5 8v5q0 5 5 5H15",
  repeat:"M17 2l4 4-4 4M21 6H9a6 6 0 0 0-6 6M7 22l-4-4 4-4M3 18h12a6 6 0 0 0 6-6",
  people:"M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 20c0-8 14-8 14 0M16 5a3.5 3.5 0 0 1 0 7M18 15q4 1 4 5",
  photo:"M6 4h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V7q0-3 3-3ZM3 16l5-5 5 5 3-3 5 5M15 9a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0",
  inbox:"M3 13l4-9h10l4 9v7H3zM3 13h6l1 3h4l1-3h6",
  chevronDown:"M6 9l6 6 6-6",
  undo:"M9 4 2 11l7 7M3 11h10q8 0 8 9",
  sun:"M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  moreDots:"M5 12h.4m6.4 0h.4m6.4 0h.4",
  bell:"M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0M12 2v1",
  cake: "M3 21v-8q0-3 3-3h12q3 0 3 3v8zM3 15q3 4 6 0 3 4 6 0 3 4 6 0M7 10V6m5 4V5m5 5V6M7 3v-.5M12 2V1m5 2v-.5",
  taskList: "M3 6l2 2 4-5M12 6h9M3 16l2 2 4-5M12 16h9",
  completed: "M2 12l5 5L17 6M12 16l2 2 9-10",
  adjust:
    "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  previousWeek: "M14.5 5.5 8 12l6.5 6.5",
  nextWeek: "M9.5 5.5 16 12l-6.5 6.5",
  today:
    "M7 5h10q4 0 4 4v8q0 4-4 4H7q-4 0-4-4V9q0-4 4-4ZM7 3v4m10-4v4M3 10h18M11 15.5a1 1 0 1 0 2 0 1 1 0 1 0-2 0",

  pencil: "M15 5l4 4M4 20l4-1L21 6a2 2 0 0 0-4-4L4 15l-1 6Z",
  money:
    "M5 5h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2l12-2v3M21 10h-5a2.5 2.5 0 0 0 0 5h5M16 12.5h.1",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
  confirm: "M5 12l5 5L19 7",
  dismiss: "M6 6l12 12M6 18L18 6",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z",
  plus: "M5 12h14M12 5v14",
  note: "M13 5H6a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-7M9 15l1-4L19 2a2 2 0 0 1 3 3l-9 9Z",
  chat: "M7 19l-4 3 1-6a9 9 0 1 1 3 3Z",

  fullPage:
    "M9 4H5q-1 0-1 1v4M15 4h4q1 0 1 1v4M4 15v4q0 1 1 1h4M20 15v4q0 1-1 1h-4",
  collapse:
    "M4 9h4q1 0 1-1V4M20 9h-4q-1 0-1-1V4M4 15h4q1 0 1 1v4M20 15h-4q-1 0-1 1v4",

  search: "M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 16l5 5",

  calendar:
    "M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM7 3v4m10-4v4M3 10h18",
  folder: "M2 7q0-3 3-3h4l3 3h7q3 0 3 3v7q0 3-3 3H5q-3 0-3-3ZM2 10h20",
  stream: "M3 5h3m4 0h11M3 12h3m4 0h11M3 19h3m4 0h11",
  check: "M18 3H6Q3 3 3 6v12q0 3 3 3h12q3 0 3-3V6q0-3-3-3ZM7.5 12l3 3 6-6",
  book: "M12 6q-5-3-10-1v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  person: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 20c0-8 16-8 16 0Z",
};

const styles = `
:host{display:block;container-type:inline-size}
:host([data-event]){container-type:normal}
:host([data-event]) .planner{display:none!important}
*{box-sizing:border-box;min-width:0}
[hidden]{display:none!important}
.planner,dialog.taskMenu{--paper:light-dark(#fcfcf9,#202321);--ink:light-dark(#242825,#f4f5f7);--muted:light-dark(#6c726f,#a9aeba);--accent:light-dark(#236cba,#83baff);--line:light-dark(#e8e9ee,#383a41);--hover:light-dark(#eff0ed,#303238);--ui:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--ink);background:var(--paper);border:none;padding:0 4vw;width:100vw;height:100dvh;max-width:none;max-height:none;font:15px/1.45 var(--ui);overflow-wrap:anywhere}
.toast:not(:empty){position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:var(--hover);padding:6px 14px;border-radius:10px;box-shadow:0 3px 15px #0001;width:max-content;max-width:94vw}
header,nav,.task,form{display:flex;align-items:center;gap:6px}
header{padding:18px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}
output{order:1;margin-left:auto;font-size:12px}
header .exitPlanner{order:2;font-size:21px}
h1,h2{font:650 23px var(--ui);letter-spacing:-.025em;margin:0}
h2:first-letter{ text-transform:uppercase }
h2{font-size:21px;margin:12px 0}
main{display:grid;grid-template-columns:42% 58%;max-width:1160px;margin:auto}
aside,section,article{padding:20px 2vw}
aside{padding-left:0}article{padding-right:0}
aside>div,article>div{padding-bottom:18px;border-radius:10px}
section{border-inline:1px solid var(--line)}
button,input,textarea,select{border:0;background:none;color:inherit;font:inherit;text-align:left;padding:6px}
button,summary{cursor:pointer;color:var(--accent);border-radius:9px;overflow-wrap:anywhere}
button:hover,.active,.over{background:var(--hover)}
nav{flex-wrap:wrap;margin:4px 0 12px}
nav button,small,summary,.task div button{font-size:14px}
input:not([type=checkbox]),textarea,select{width:100%}
textarea{resize:none;display:block;min-height:40px;padding:4px 0;line-height:1.5;field-sizing:content}
.focus{font:500 16px/1.5 var(--ui);color:var(--ink);margin-bottom:10px}
.journal{margin-bottom:20px;min-height:135px;max-height:36dvh;overflow:auto;font:16px/1.45 var(--ui)}
.task{min-height:35px;cursor:grab}
.task div,form input{flex:1}
.task div button,small{display:block;padding:0;opacity:.8}
.task>button,form button{font-size:18px}
input[type=checkbox]{width:16px;height:16px;accent-color:var(--accent);flex:none;cursor:pointer}
s{opacity:.6}
p{font-variant-numeric:tabular-nums}
strong{font-weight:500;color:var(--accent);flex:none}
section>div>button,section>button{display:block}
dialog.taskMenu{position:fixed;inset:auto;margin:0;width:min(262px,94vw);height:fit-content;max-height:calc(100dvh - 16px);border:1px solid var(--line);border-radius:13px;box-shadow:0 6px 30px #0002;padding:6px;scrollbar-gutter:auto;font-size:14px}
.taskMenu button{color:var(--ink);padding:7px 10px}
.taskMenu small{padding:6px 10px;font-size:12px}
.taskMenu .separate{margin-top:9px;position:relative}
.taskMenu .separate::before{content:"";position:absolute;top:-5px;left:8px;right:8px;border-top:1px solid var(--line)}
.taskMenu .projectChoices{display:grid;max-height:min(42dvh,300px);overflow:auto}
.taskMenu .projectChoices button{text-align:left;overflow-wrap:anywhere}
.taskMenu .projectChoices [aria-pressed=true]{color:var(--accent);background:var(--hover)}
.taskMenu input:has(+.projectChoices){width:100%;min-width:0;box-sizing:border-box;padding:8px;font:14px/20px var(--ui);margin-bottom:4px;border:0;border-radius:8px;background:var(--hover);outline-offset:-2px}
.taskMenu button:focus-visible{outline:1px solid var(--accent)}
.single>header{display:none}
.single>header:has(output:not(:empty)){display:block;min-height:0}
.single>header>*:not(output){display:none}
.single nav .exitPlanner{margin-left:auto;font-size:20px}

.planner dialog button{display:block;width:100%}
.planner dialog::backdrop{background:transparent}

header{max-width:1160px;margin:auto;gap:10px}
header h1{margin-right:12px;font-size:27px}
header button{padding:5px 10px}
header button:not(:last-child){border:1px solid var(--line)}
header .exitPlanner{font-size:20px;line-height:20px}
.demo{order:1;font-size:12px;color:var(--accent)}
aside>div+div,article>div:first-child,article>div:last-child{border-radius:0}
aside>div+div{padding-top:6px}
.currentDay{margin-bottom:20px}
article>details{margin:8px 0 16px}
.task{gap:10px;padding:4px 0;min-height:38px}
:is(.task,.pendingRow,.assignedRow,.substep) input[type=checkbox]{appearance:none;flex:none;border-radius:4px;margin:0;border:1.5px solid light-dark(#a9afaa,#888f89);display:grid;place-items:center;padding:0}
:is(.task,.pendingRow,.assignedRow,.substep) input[type=checkbox]:checked{background:var(--accent);border:0}
:is(.task,.pendingRow,.assignedRow,.substep) input[type=checkbox]:checked:after{content:"";width:8px;height:4px;border:solid var(--paper);border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
.task>button{opacity:.7}
.task>button:hover{opacity:1}
form button{order:-1;padding:4px 2px}
form input{padding-left:0}
form:focus-within{box-shadow:0 1px var(--accent)}
textarea:focus,form input:focus{outline:none}
textarea:focus{box-shadow:0 1px var(--accent)}
.past{margin-top:8px;opacity:.8}
summary{padding:4px 0}
p{margin:9px 0}
nav{gap:4px}nav button{font-size:14px;padding:7px 8px}
.planner dialog input,.planner dialog select{border-bottom:1px solid var(--line);margin-bottom:6px}
.planner dialog small{padding:8px 6px 4px}

.planner:focus{outline:0}
output:empty{height:0}
.journalTitle{display:flex;align-items:center;justify-content:space-between}
.journalTitle button{display:flex;color:var(--ink);opacity:.55}
.journalTitle button.linked{color:var(--accent);opacity:1}
.linkMenu{position:fixed;inset:auto;margin:0;max-height:min(320px,65vh);width:min(265px,90vw);padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--ink);box-shadow:0 8px 32px #0002;font:15px/1.45 -apple-system,Arial,sans-serif}
.linkMenu button:not([hidden]){width:100%;opacity:1}
.linkMenu button[hidden]{display:none}

.quick:hover{background:var(--line);opacity:1}
.projectLink{display:block;font-size:14px;padding:6px 0 2px;margin-top:8px}
.period{margin:22px 0}
.period h2:first-letter{text-transform:uppercase}
.editors{display:flex;align-items:center}
.planner.writing:not(.streaming) article>div,.streaming.writing .timeline,.streaming.writing .stamp,.streaming.writing .dayContent>:not(.expanded),.streaming.writing .dayText>:not(.journalSheet){display:none}
.planner.writing .rail,.planner.writing header{opacity:.65}
.planner.writing header .exitPlanner{pointer-events:auto}
.planner.writing article{grid-column:2}

.planner.writing .journal{height:calc(100dvh - 185px)!important;max-height:none;font-size:18px;line-height:1.75}
.journal{field-sizing:fixed;scroll-padding:14px;padding-right:6px}


.rail{border-right:1px solid var(--line);padding:22px 3vw 24px 0}
.rail section,.rail aside{padding:0;border:0}
.rail aside{margin-top:22px}
.rail aside>div{border-top:1px solid var(--line);padding:6px 0;border-radius:0}
article{padding-left:4vw}
.strip,.readerBar,.pager{display:flex;align-items:center;gap:6px}
.strip button{flex:1;text-align:center;padding:8px 0;color:var(--ink)}
.strip strong{display:block;font:600 20px var(--ui);color:inherit}
.strip small{font:14px system-ui;margin-bottom:4px}
.strip button.active{color:var(--accent)}
.strip button:after{content:"";display:block;width:4px;height:4px;border-radius:50%;margin:4px auto 0}
.strip .marked:after{background:var(--accent)}
.readerBar [aria-pressed=true]{background:var(--hover)}
.page{padding:26px 0;border-bottom:1px solid var(--line)}
.page button{font-size:16px;padding:4px 0;margin-bottom:10px}
.page button:first-letter{text-transform:uppercase}
.prose{white-space:pre-wrap;font:17px/1.6 var(--ui)}
mark{background:#ffe7a3;color:#23362e}
.empty{padding:42px 0;text-align:center}

:host>.planner{scrollbar-gutter:stable both-edges}
.reading .rail section{position:sticky;top:12px}
header{min-height:74px}
.reading header>button:not(:last-child){display:none}
.readerBar{display:block;padding-top:12px}
.readerBar input{background:var(--hover);padding:10px 12px;border-radius:9px}
.readerBar nav{margin:12px 0}
.pager{flex-wrap:wrap;justify-content:space-between;font-size:14px}
.pager span{order:-1;width:100%;padding:6px}
.readerEditor{height:calc(100dvh - 235px)!important;font:17px/1.6 var(--ui);overflow:auto}
.reader .page:first-child{padding-top:8px}
.editors .expand{font:14px system-ui;color:var(--accent);opacity:1}
.task>button{font-size:20px;line-height:1}


.streaming nav{gap:1px}
.streaming nav button{padding-inline:6px}
.directionHead,.direction,.choose label{display:flex;align-items:center;gap:8px}
.directionHead{justify-content:space-between;margin-top:12px}
.directionHead button,.saveQuote{font:14px system-ui}
.direction{margin:12px 0}
.direction>button:first-child{flex:1;padding:4px 0;color:var(--ink);font-weight:500}
.direction small{font-weight:400;margin-top:3px}
.personal{border-top:1px solid var(--line);margin-top:24px;padding:8px 0}
.thought{font:500 16px/1.5 var(--ui);color:var(--ink)}
.personal button{display:block;padding:8px 0;color:var(--ink);white-space:pre-wrap}
.personal button span,.excerpt span{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.personal small{margin-bottom:4px;color:var(--accent)}
.dayEntry{padding:16px 0}
.excerpt{font:16px/1.55 var(--ui);color:var(--ink);white-space:pre-wrap;padding:0;margin-top:8px}
.activity{color:var(--accent);padding:7px 0}
.timeline:last-child{padding-bottom:80px!important}
.streaming .currentDay{padding-bottom:12px}
@container (max-width:850px){
.single .rail section{position:static;max-height:none;overflow:visible}
.streaming nav button{padding-inline:4px;font-size:13px}
.single .rail section{display:contents}
.streaming nav{order:-2}
.streaming .directionHead{order:0}

header{min-height:54px}
header h1{font-size:18px}
header .exitPlanner{margin-left:auto}
header output:empty{display:none}
nav{gap:2px}
nav button{padding:7px 6px}
.readerBar{padding-top:0}
.readerBar nav{margin:4px 0}
.planner.writing .rail{display:none}

.reading .rail section{position:static}.rail{padding:0;border:none;display:contents}
.rail aside{order:2}
.rail section{order:-1}


header h1{font-size:18px;margin-right:auto}
header button{padding:4px 6px}
header .demo{display:none}
header output{font-size:11px}

main{display:flex;flex-direction:column}
header{gap:3px;padding:6px 0}h1{font-size:18px}output{order:3;width:100%}
header>button:last-child{order:0}
header>h1{flex:1;margin-right:0}
@container (max-width:520px){
header{display:grid;grid-template-columns:repeat(3,1fr) auto;min-height:82px}
header>h1{grid-column:1/4}
header>button:last-child{grid-column:4;grid-row:1}
header>button:not(:last-child){grid-row:2}
header>output{grid-column:1/-1}
}
section{order:-1;border:0}article{order:0}aside{order:1}
aside,section,article{padding:6px 0}
input,select{font-size:16px}}
.single main,.single header{max-width:600px;padding-inline:16px}.single main{display:block}.streaming{overflow-anchor:none;scroll-padding:18px 0 75px}.single .rail{z-index:3}
.single .rail,.single article{display:block;padding:0;border:0}
.single .rail{position:static;background:var(--paper)}
.single .rail section{display:block;position:static;overflow:visible}
.glyph{width:17px;height:17px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
button{transition:background-color .14s,color .14s,opacity .14s}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button:active:not(:disabled){opacity:.68}
.streaming{--inset:16px;--sheet:light-dark(#fff,#272a28);scroll-padding:12px 0 0;font-size:16px}
.streaming.single main{padding-inline:0}
.streaming .rail{padding-inline:var(--inset)}



.streaming::backdrop{background:light-dark(#fcfcf9,#202321)}
.streaming .focus:focus,.streaming .journal:focus{box-shadow:none;caret-color:var(--accent)}
.streaming .activity{display:flex;align-items:center;flex-wrap:wrap;gap:6px;opacity:1;padding:0;margin-top:8px}
.streaming{--dayFill:light-dark(#fafbf9,#2c302d)}
.dayAgenda:empty,.dayText:not(:has(.excerpt,.journal:not([hidden]),.remember:not([hidden]))){display:none}
.streaming:not(.writing) .dayAgenda{margin-top:4px}
.streaming:not(.writing) .dayText{margin-top:8px;padding-inline:14px}
.streaming:not(.writing) .dayText{background:var(--dayFill);border-radius:12px;padding-block:9px}
.streaming .dayAgenda :is(.task,.appointment):is(:hover,:focus-within):before{background:var(--dayFill)}

.activity button{display:flex;align-items:center;gap:10px;font:inherit;color:inherit;padding:0}
.streaming .journalTitle{font:600 16px/1.45 var(--ui);letter-spacing:normal;margin:12px 0 0}
.streaming .editors button{font:14px var(--ui);color:var(--muted);opacity:1}
.streaming:not(.writing) .journal{margin:0;min-height:36px;max-height:none;font:inherit}
.journalSheet:has(.journal[hidden]){display:none}
.streaming:not(.writing) .journalSheet:not(:has(.journal[hidden])){display:flex;flex-direction:column-reverse;margin:0;padding:0}
.streaming:not(.writing) .journalTitle{margin:0;justify-content:flex-end}
.streaming:not(.writing) .journalTitle:has(+ .longEntry){position:sticky;bottom:0;background:var(--dayFill)}
.streaming:not(.writing) .editors{margin-right:-6px}
.streaming .editors button:hover{color:var(--ink);background:var(--line)}
.streaming.writing .journalSheet{height:100dvh;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);padding:12px 16px 24px}
.streaming.writing .journalTitle{margin:0 0 12px;min-height:40px}
.streaming.writing .journal{height:100%!important;font:inherit;margin:0}
.streaming.writing .currentDay{padding:0}
.streaming .journal{padding-inline:0}
.streaming .excerpt,.streaming .remember{font:inherit;line-height:1.5;padding:4px 0;width:100%;margin:0;display:block}
.streaming .excerpt span{-webkit-line-clamp:5}
.streaming .remember{display:flex;align-items:flex-start;gap:9px;color:var(--muted);white-space:pre-wrap}
.remember .glyph{margin-top:3px}
.streaming button.excerpt:hover,.streaming .remember:hover{color:var(--accent);background:none}
.single .rail nav{margin:0 -10px;padding:12px 0;gap:3px}
.single .rail nav button,.projectLink,.composerTools>button,.composerTools small{display:flex;align-items:center;gap:7px;font-weight:500;color:var(--muted)}
.single .rail nav button{padding:7px 11px;white-space:nowrap}
.single .rail nav .active{color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent)}
.single .rail nav .exitPlanner{font:20px/1 var(--ui);padding:6px 10px}
.streaming.writing .rail,.streaming.writing .dock{display:none}
.streaming:not(.writing) :is(.currentDay,.dayEntry){
 display:grid;grid-template-columns:66px minmax(0,1fr);gap:18px;
 padding:18px 22px 18px 12px;margin:0 0 16px;border-radius:18px;
 background:var(--sheet);box-shadow:0 1px 3px #1b2a2208,0 0 0 1px var(--line)
}
.streaming .timeline{padding:0;margin:0}
.streaming .timeline:last-child{padding-bottom:16px!important}
.stamp{position:sticky;align-self:start;top:12px;margin:0}
.stamp .dayName{width:100%;display:block;text-align:center;padding:0 0 6px;color:var(--muted);font:500 14px/1.4 var(--ui)}
.stamp time span{display:block}
.stamp .dateNumber{font:600 28px/1.15 var(--ui);letter-spacing:-.04em;color:var(--ink)}
.stamp .dateYear{font-size:12px}
.currentDay .stamp .dayName,.currentDay .dateNumber{color:var(--accent)}
.dayHeading{display:flex;align-items:baseline;justify-content:space-between;width:100%;flex-wrap:wrap;gap:10px;padding:2px 0;margin:0 0 4px;font:650 19px/1.35 var(--ui);letter-spacing:-.02em;color:var(--ink)}
.dayHeading .relativeDay{font:400 14px/1.45 var(--ui);color:var(--muted);letter-spacing:0}
.dayHeading:hover{background:none;color:var(--accent)}
.streaming .dayContent .projectGroup{background:none;margin:6px 0 0;padding:0}
.streaming .dayContent .projectGroup:first-child{margin-top:0}

.streaming .dayContent .projectLink{color:var(--muted);background:none;padding:3px 0;font:500 13px/18px var(--ui);margin:0;text-align:left}
.streaming .dayContent .projectLink:hover{color:var(--accent)}
.streaming .dayContent .projectGroup .projectLink{margin-left:25px}
.appointment{display:flex;align-items:center;gap:8px;min-height:34px}
.appointment time{color:var(--muted);max-width:34%;flex:none;font-variant-numeric:tabular-nums}
.appointment:after,.eventHeading:after{content:"";order:-1;flex:none;width:3px;height:18px;margin-inline:7px;border-radius:3px;background:var(--event-color,var(--accent))}


.task,.appointment{position:relative;isolation:isolate;gap:8px;transition:background-color .14s}
.task:before,.appointment:before{content:"";position:absolute;inset:1px -10px;border-radius:8px;z-index:-1;pointer-events:none}
.task input[type=checkbox]{width:17px;height:17px}
.streaming .task{min-height:34px;padding:0}
.streaming .task>button{padding:3px 6px}
.streaming .task:has(.taskTitle small)>input[type=checkbox]{align-self:flex-start;margin-top:6px}
.streaming .task:has(.taskTitle small)>button{align-self:flex-start}
.task div .taskTitle{display:block;width:100%;font:inherit;color:inherit;opacity:1;padding:3px 0}
.task>button{width:32px;text-align:center;color:var(--muted);flex:none}
.inlineTask{margin:4px 0}
.dayContent:has(.inlineTask) .dayActions{display:none}

@media(hover:hover) and (pointer:fine){
 .task>button{opacity:0}
 .task:hover:before,.appointment:hover:before,.task:focus-within:before{background:var(--hover)}
 .task:hover>button,.task:focus-within>button{opacity:1}
 .task .taskTitle:hover,.stamp .dayName:hover,.excerpt:hover,.projectLink:hover{background:none}
 .stamp button.dayName:hover,.projectLink:hover,.single .rail nav button:hover{color:var(--accent)}
 .task>button:hover{background:var(--line)}
 .task input:hover{border-color:var(--accent)}
}
.dock{margin-top:10px}
.dayActions{display:flex;align-items:center;justify-content:flex-end;gap:16px}
.dayActions button{display:grid;place-items:center;width:32px;height:32px;padding:0;color:var(--ink);border-radius:9px}
.dayActions button:hover{background:var(--hover)}
.dayActions .glyph{width:18px;height:18px}
.dayActions .addTask{margin-left:2px;background:light-dark(#1d1e1e,#f4f5f5);color:var(--sheet)}
.dayActions .addTask:hover{background:light-dark(#383939,#dfe1e1)}
.dayActions .plus{width:21px;height:21px;stroke-width:2}
@media(hover:hover) and (pointer:fine){
 :is(.currentDay,.dayEntry):not(:hover) .dayActions:not(:has(:focus-visible)) button{opacity:0}
}
@media(any-pointer:coarse){.dayActions button{width:38px;height:38px}}
.dock.editing,.dock.showSelf{padding:8px 10px;border-radius:12px;background:var(--dayFill)}
.compose{padding:0}
.message{font:16px/1.45 var(--ui);padding:4px 6px;min-height:32px;max-height:18dvh}
.message:focus{box-shadow:none}
.thread{max-height:24dvh;overflow:auto;padding:4px 6px}
.thread>div{white-space:pre-wrap;width:fit-content;margin:6px 0 12px auto;max-width:85%;background:var(--hover);border-radius:14px 14px 4px 14px;padding:8px 12px}
.thread strong{display:block;font:550 16px/1.45 var(--ui);color:var(--ink)}
.composerTools{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:7px}
.composerTools>button{font-size:14px;padding:7px 10px;border-radius:16px}
.composerTools small{margin-right:auto;padding:0 6px;font-size:13px}

.compose .message{padding-inline:4px}
.dock.showSelf .composerTools{justify-content:flex-end}
.dock.showSelf .selfToggle{display:flex!important}
.dock.guided .composerTools>button{white-space:nowrap}
.dock.showSelf .composerTools>button:not(.selfToggle){display:none}
.dock .personal{max-height:38dvh;overflow:auto;border:0;margin:0;padding:0 6px}
.dock .personal h2{margin-top:4px;font-size:18px}
.streaming .toast{position:fixed;z-index:6;bottom:max(16px,env(safe-area-inset-bottom))}
@container (max-width:700px){
.single main{padding-inline:8px}
.streaming{--inset:12px}
.single .rail nav{gap:0;justify-content:space-between;margin:0 -8px}
.streaming:not(.writing) :is(.currentDay,.dayEntry){grid-template-columns:44px minmax(0,1fr);gap:6px;padding:12px 14px 12px 6px;border-radius:15px;margin-bottom:10px}
.stamp .dateNumber,.dayHeading{font:600 17px/22px var(--ui);letter-spacing:-.015em}
.dayHeading{padding:0;gap:4px;margin:0}
.stamp .dayName,.dayHeading .relativeDay,.taskTitle small{font:400 13px/18px var(--ui)}
.streaming:not(.writing) :is(.dayContent,.dayText,.excerpt){font:400 15px/21px var(--ui)}
.streaming:not(.writing) .dayContent .dayHeading{font-weight:600}
.streaming:not(.writing) .dayText{padding-inline:10px}
.single .rail nav .glyph,.composerTools>button .glyph{display:none}
.single .rail nav button{font-size:13px;padding:8px 5px}
.single .rail nav .exitPlanner{margin-left:0;padding:5px}


.streaming .task,.streaming .appointment{min-height:32px}
.streaming .groupTitle button:last-child{height:26px}
.dock.editing,.dock.showSelf{padding-inline:6px}
.composerTools{gap:6px;justify-content:space-between;flex-wrap:wrap}
.composerTools>button,.composerTools .record{font-size:14px;padding:8px}
.composerTools small{font-size:12px;padding:0 3px}
}
.projects main{padding-bottom:72px}
.projects .projectTitle,.bookHead{display:flex;align-items:center;gap:10px}
.projects .projectTitle{font-size:24px;margin:20px 0 8px}
.progress{width:22px;height:22px;border:2px solid var(--accent);border-radius:50%;background:conic-gradient(var(--accent) var(--done),transparent 0) content-box;padding:2px;flex:none}
.projects .projectTitle button{color:var(--muted);font-size:18px}
.projects .focus{font:16px/1.5 var(--ui);margin:0;min-height:28px;padding:2px 0}
.yearPin,.annualTag{color:var(--muted);font-size:13px;border-radius:7px;background:var(--hover);padding:5px 9px;margin:8px 0}
.yearPin[aria-pressed=true],.annualTag{color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,var(--paper))}
.yearPin[aria-pressed=true]:before{content:"✓ ";font-weight:600}
.annualTag{margin-left:8px;padding:2px 5px}
.projects .projectTasks,.bookHead h2,.directionHead h2{font-size:17px;margin:0}
.projects .projectTasks,.projects section>.bookHead{margin:20px 0 6px;color:var(--accent)}
.projects .task{padding:0;min-height:34px}
.projects .task>div{display:flex;align-items:center;gap:8px}
.projects .taskTitle{flex:1}
.projects .task>div>button:not(.taskTitle){font-size:13px;color:var(--muted)}
.bookHead{justify-content:flex-end}
.bookHead h2,.bookHead small{margin-right:auto}
.bookHead button:disabled{opacity:.45;cursor:default}
.bookHead .search{display:block}
.projectNotes .bookHead button{color:var(--muted)}
.projects .bookHead .search{color:var(--muted)}
.bookHead button,.projectNotes button,.directionHead button{font-size:14px}
.bookHead small,.direction small{color:var(--muted);opacity:1}
.projectSearch{background:var(--hover);font-size:15px;padding:9px 12px;border-radius:9px;margin:12px 0}
.projectNotes>div{background:var(--hover);border-radius:12px;margin:10px 0;padding:8px 16px 14px}
.projectNotes button:hover{background:var(--paper)}
.noteBody,.noteEditor{font:16px/1.55 var(--ui);white-space:pre-wrap}

.noteBody a{color:var(--accent);text-underline-offset:3px}
.projectList button{display:flex;align-items:center;gap:10px;width:100%;color:var(--ink);padding:8px 0}
.direction>button:first-child{font-size:16px;font-weight:600}
.direction small{font-size:14px}
@container (max-width:700px){
.single .rail nav button{font-weight:450}
.single .rail nav .active{font-weight:600}
.composerTools{gap:2px}
.composerTools>button{padding:8px 5px}
@container (max-width:450px){
}
}

@container (max-width:510px){



.oneDay.single .rail nav button{padding-inline:3px}
}
.projectGroup{margin:10px 0;padding:8px var(--inset,12px);border-radius:12px;background:var(--hover)}
.projectGroup .task:before{inset:1px -6px}
.projectGroup .task:is(:hover,:focus-within):before{background:var(--paper)}


.calendarEvent,.calendarEvent:focus-within{box-shadow:none;display:grid;gap:6px;margin:0;padding:10px;background:var(--dayFill);border-radius:12px}
.calendarEvent input{background:transparent;padding:4px;border:0;margin:0;font:16px/1.45 var(--ui);box-shadow:none}
.calendarEvent small,.calendarEvent [role=alert]{font:13px/1.4 var(--ui);color:var(--muted);padding-inline:4px}
.eventActions,.dock .composerTools{display:flex;align-items:center;justify-content:flex-end;gap:12px;flex-wrap:wrap}
.eventClock{display:flex;align-items:center;gap:6px;padding:5px 9px;border-radius:9px;background:var(--hover);color:var(--muted);margin-right:auto;cursor:text}
.eventClock:focus-within{box-shadow:0 0 0 1px var(--muted)}
.calendarEvent .eventClock input{width:5.5ch;flex:none;padding:0;font:500 16px/1.4 var(--ui);font-variant-numeric:tabular-nums;color:var(--ink)}
.eventClock input::placeholder{color:var(--muted);opacity:1}
.eventClock input::selection{background:var(--line);color:var(--ink)}
.dayAgenda>.dock{margin:6px 0}
.dock[data-kind="task"].editing{display:flex;align-items:flex-start;gap:6px;padding:6px 8px}
.dock[data-kind="task"] .compose{flex:1}
.dock[data-kind="task"] .composerTools{margin:0;gap:8px}
@container (max-width:360px){.eventActions{gap:6px}.eventClock{padding-inline:6px}}
:is(.dock,.calendarEvent,.quickProjectNote,.moneyEditor) .roundAction{display:grid;place-items:center;flex:none;width:32px;height:32px;padding:0;border-radius:9px;color:var(--muted)}
:is(.dock,.calendarEvent,.quickProjectNote,.moneyEditor) .roundAction:hover{background:var(--hover)}
:is(.dock,.calendarEvent,.quickProjectNote,.moneyEditor) .roundAction.confirm{color:var(--sheet,var(--paper));background:var(--ink)}
:is(.dock,.calendarEvent,.quickProjectNote,.moneyEditor) .roundAction.confirm:disabled{background:var(--line);color:var(--muted);cursor:default;opacity:1}
:is(.dock,.calendarEvent,.quickProjectNote,.moneyEditor) .roundAction .glyph{display:block;width:19px;height:19px;stroke-width:2}
:is(.dock,.calendarEvent,.quickProjectNote,.moneyEditor) .roundAction{order:1}
.calendarEvent [role=alert]:empty{display:none}
.task>div{display:flex;align-items:center}
.task div .taskTitle{flex:1}
.groupTitle{display:flex;gap:6px;align-items:center}
.groupTitle button:last-child{display:grid;place-items:center;width:30px;height:30px;color:var(--muted);flex:none}
.groupTitle .pencil{width:16px;height:16px}
.legacyNote{white-space:pre-wrap;color:var(--muted);margin:0 0 8px 25px}
.legacyNote a{color:inherit}
.projects .projectTitle{flex-wrap:wrap}
@container (max-width:510px){
 .projects .projectTitle{font-size:20px;gap:6px}
 .projects .projectTitle button{padding-inline:3px}
}
.quickProjectNote{display:flex;gap:8px;align-items:flex-end;background:var(--dayFill,var(--hover));padding:8px 10px 8px 12px;border-radius:12px}
.quickProjectNote textarea{font:16px/1.45 var(--ui);min-height:36px;max-height:45dvh;box-shadow:none}
@media(hover:hover) and (pointer:fine){
 .projectGroup:not(:hover,:focus-within) .groupTitle button:last-child{opacity:0}
}
@container (max-width:540px){

}
.single .rail section>nav{gap:2px;justify-content:space-between}
.single .rail section>nav button{padding-inline:7px;gap:4px}
.single .rail section>nav .exitPlanner{margin-left:0}
@container (max-width:700px){.single .rail section>nav button{padding-inline:3px}.single .rail section>nav{margin-inline:-5px}}
@container (max-width:380px){.single .rail section>nav{gap:0}.single .rail section>nav button{font-size:12px;padding-inline:2px}}
.review{padding:10px 0 64px;font:16px/1.45 var(--ui)}
.switches,.reviewHeading,.reviewFilters,.reviewGroup summary,.balanceGrid,.moneyButtons{display:flex;align-items:center;gap:8px}
.switches{gap:3px;background:var(--hover);border-radius:12px;padding:3px}
.switches button{flex:1;text-align:center;color:var(--muted);font-size:14px}
.switches [aria-pressed=true]{color:var(--ink);background:light-dark(white,#404340);box-shadow:0 1px 4px #0001}
.reviewHeading{justify-content:space-between;flex-wrap:wrap;margin:24px 0 12px}
.reviewHeading h2{font-size:21px;margin:0}
.reviewHeading h2:first-letter,.monthLink:first-letter{text-transform:uppercase}
.reviewHeading button,.reviewFilters select{font-size:14px;color:var(--muted)}
.reviewHeading button:disabled{opacity:.5}
.reviewFilters select,.optionFields input:not([type=checkbox]),.optionFields select,.moneyEditor input:not([type=checkbox]),.moneyEditor select,.taskOptions>select{padding:8px;background:var(--hover);border-radius:9px;min-width:0;width:100%;text-overflow:ellipsis}
.reviewFilters select{flex:1}
.reviewMonth{margin:20px 0;background:light-dark(white,#282a28);padding:14px 18px;border-radius:16px;box-shadow:0 0 0 1px var(--line)}
.monthLink{font:600 19px var(--ui);padding:6px 0;color:var(--ink)}
.reviewGroup summary{color:var(--ink);padding:9px 0;font-weight:550;list-style:none}
.reviewGroup summary::-webkit-details-marker{display:none}
.reviewGroup summary span{font-weight:400;color:var(--muted);margin-left:auto}
.reviewGroup summary:after{content:"+";width:16px;color:var(--muted);text-align:center}
.reviewGroup[open] summary:after{content:"−"}
.reviewGroup button{display:grid;grid-template-columns:74px minmax(0,1fr);width:100%;gap:8px;color:var(--ink);font:inherit;padding:7px 0}
.reviewGroup small,.taskTitle small,.projectBalance small,.balanceGrid small,.taskTitle time{font-weight:400;color:var(--muted);opacity:1}
.reviewText{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-wrap}
.reviewGroup strong{display:block;font-weight:500}
.balanceGrid{margin:14px 0;align-items:flex-start;flex-wrap:wrap;gap:14px}
.balanceGrid>div{flex:1 1 28%;font-variant-numeric:tabular-nums}
.balanceGrid strong{font-size:17px;display:block;font-weight:550}
.balanceGrid small{font-size:13px}
.moneyEditor,.optionFields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0;font:15px var(--ui)}
.moneyEditor:focus-within{box-shadow:none}
.moneyButtons,.optionFields .full{grid-column:1/-1}
.projectSettings summary{display:flex;gap:8px;align-items:flex-start;font-size:14px;color:var(--muted);margin:12px 0;list-style:none}
.projectSettings summary::-webkit-details-marker{display:none}
.projectSettings summary span{flex:1;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-line}
.projectSettings summary .glyph{order:1;flex:none;width:17px;height:17px;margin:4px 6px}
.projectSettings[open] summary .glyph,.projectSettings summary:hover .glyph{color:var(--accent)}
.projects .projectTasks{display:flex;align-items:center;justify-content:space-between;min-height:30px}
.projects .projectTasks button{display:grid;place-items:center;width:30px;height:30px;padding:0;color:var(--muted)}
.projects .projectTasks button[aria-expanded=true]{background:var(--hover);color:var(--accent)}
.projects .projectTasks .glyph{width:17px;height:17px}
[role=region].projects .projectOverview .projectTasks{margin:16px 0 0}
[role=region].projects section>.bookHead{margin-top:16px}

[role=region].projects .feedTask .taskMeta{margin-top:0}
[role=region].projects .feedTask div.taskTitle{padding:6px 0 4px}
.dock[data-kind="task"].editing{flex-direction:column;align-items:stretch;gap:4px;padding:8px}
.dock[data-kind="task"] .compose{flex:auto}
.dock[data-kind="task"] .composerTools{gap:4px;flex-wrap:nowrap;align-items:flex-start}
.dock .taskOptions{display:flex;flex-wrap:wrap;min-width:0;align-items:center;flex:1;gap:clamp(1px,1cqw,6px)}
.dock .taskOptions>button{display:grid;place-items:center;height:32px;width:32px;padding:0;border-radius:9px;color:var(--muted)}
.dock .taskOptions>button>span{display:none}
.dock .taskOptions>button .glyph{display:block;width:18px;height:18px}
.dock .taskOptions>button:is(:hover,[aria-expanded=true]){background:var(--hover);color:var(--ink)}
.dock .taskOptions>button.filled{display:flex;gap:5px;width:auto;max-width:100%;padding:0 8px;color:var(--accent);background:color-mix(in srgb,var(--accent) 9%,transparent)}
.dock .taskOptions>button.filled .glyph{flex:none;width:16px;height:16px}
.dock .taskOptions>button.filled>span{display:block;min-width:0;max-width:18ch;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:500 13px/18px var(--ui);font-variant-numeric:tabular-nums}
.dock .taskOptions>button.filled[aria-expanded=true]{justify-content:center}
.dock .taskOptions>button.filled[aria-expanded=true]>span{display:none}
.dock .taskOptions>button.filled[aria-expanded=false] .glyph.money{display:none}
.dock .taskOptions>button.filled:hover{background:color-mix(in srgb,var(--accent) 16%,transparent)}
@container (max-width:500px){
 .reviewFilters{gap:4px}.reviewFilters select{font-size:13px;padding-inline:5px}
 .reviewGroup button{grid-template-columns:58px minmax(0,1fr)}
 .reviewMonth{padding:12px}.reviewHeading h2{font-size:19px}
 .balanceGrid{gap:6px}.balanceGrid strong{font-size:15px}
 .balanceGrid small{font-size:12px}
 .dayActions{gap:10px}
}

.reviewHeading>div{display:flex;gap:4px}
.reviewHeading button{padding-inline:4px}
.monthDays{margin:0 0 12px}
.monthDays summary,.projectHistory{color:var(--muted);font:14px var(--ui);padding:5px 0}
.monthDays>div{display:grid;grid-template-columns:repeat(7,1fr);margin:8px 0}
.monthDays button,.monthDays small{text-align:center;color:var(--ink);padding:8px 0}
.monthDays [aria-current]{font-weight:600;background:var(--hover)}
.monthExcerpt{display:-webkit-box;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical;margin:6px 0 10px;color:var(--muted)}
.balanceGrid strong,.reviewGroup strong{color:var(--ink)}
.optionFields label{font:14px var(--ui);color:var(--muted)}
.optionFields label input{margin-top:4px;color:var(--ink)}
.optionFields input,.moneyEditor input{font:16px var(--ui)}
.optionFields select,.moneyEditor select,.reviewFilters select{appearance:none;cursor:pointer}
.optionFields select:hover,.moneyEditor select:hover,.reviewFilters select:hover{box-shadow:0 0 0 1px var(--line)}
.projectHistory{padding:6px 0;margin:4px 0 12px}
[role=region].planner{position:relative;width:100%;height:100%;padding-inline:var(--planner-gutter,clamp(12px,4cqw,18px));overflow:auto;overscroll-behavior:contain;--paper:light-dark(oklch(.99 .004 106),oklch(.202 .003 106));--accent:light-dark(#20735a,#83cbb0);--muted:var(--tabs-text)}
[role=region] .switches{
  display:flex;flex-wrap:nowrap;align-items:center;gap:var(--tabs-inset);
  background:var(--tabs-bg);border-radius:var(--tabs-radius);padding:var(--tabs-inset)
}
[role=region] .switches button{
  flex:1 0 0;min-height:28px;text-align:center;font:var(--tab-font);color:var(--tabs-text);padding:var(--tab-padding);
  line-height:normal;white-space:nowrap;border-radius:var(--tab-radius);background:transparent
}
[role=region] .switches button[aria-pressed=true]{
  color:var(--tab-active-text);background:var(--tab-active-bg);box-shadow:var(--tab-shadow)
}
[role=region].single header:has(output:not(:empty)){display:flex}
[role=region].single main{padding-inline:0}
[role=region] .journalSheet{max-height:calc(100dvh - var(--toolbar))}
@container (max-width:600px){
[role=region] .switches button{flex-basis:auto;font-size:12px;padding:6px 3px}
}
[role=region].streaming .rail{padding:0}
.feedWeek{margin:0 0 10px}
.weekBar{display:flex;gap:2px;align-items:center;flex-wrap:wrap;margin-bottom:5px}
.weekBar button{color:var(--muted);border-radius:7px}
.weekBar strong{margin-right:auto;padding-left:5px;color:var(--ink);font:600 14px/20px var(--ui)}
.weekBar strong:first-letter{text-transform:uppercase}
.weekBar button{display:grid;place-items:center;width:30px;height:30px;padding:0}
.weekBar button:hover{background:var(--tabs-bg);color:var(--ink)}
.feedWeek .strip{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px}
.feedWeek .strip small{text-align:center;font:500 12px/24px var(--ui);color:var(--muted)}
.feedWeek .strip button{position:relative;padding:0;height:34px;border-radius:8px;font:500 14px/20px var(--ui)}
.feedWeek .strip button:hover{background:var(--hover)}
.feedWeek .strip button:after{position:absolute;bottom:3px;left:calc(50% - 2px)}
.feedWeek .focusToggle{margin-top:6px;padding:6px;color:var(--muted);font:500 13px/18px var(--ui)}
.feedWeek .focusToggle:hover{color:var(--accent)}
.feedWeek .strip button.active{background:var(--tabs-bg);color:var(--ink)}
.feedWeek .strip button[aria-current]{color:var(--accent)}
.feedWeek .strip button:after{margin-top:3px;background:transparent}
.feedWeek .strip button.marked:after{background:var(--accent)}
.weekFocus{padding:10px 6px}
.weekFocus h2{font:550 14px var(--ui);margin:8px 0 2px}
@container(max-width:375px){.weekBar button{font-size:12px;padding-inline:3px}}
/* Keep the hover controls out of the day layout. Touch keeps the inline row. */
@media(hover:hover) and (pointer:fine){
  @container (min-width:310px) {
    .streaming .dayContent{position:relative}
    .streaming .dayContent>.dock:has(>.dayActions:not([hidden])){margin:0}
    .streaming .dayContent>.dock>.dayActions{position:absolute;top:-3px;right:0;gap:8px}
    .streaming .dayContent>.dock>.dayActions button{width:28px;height:28px}
    .streaming .dayActions .glyph{width:16px;height:16px}
    .streaming .dayContent:has(.dayActions:focus-within) .relativeDay{visibility:hidden}
    .streaming :is(.currentDay,.dayEntry):hover:has(.dayActions:not([hidden])):not(:has(.inlineTask)) .relativeDay{visibility:hidden}
    .streaming :is(.currentDay,.dayEntry):not(:hover) .dayActions:not(:focus-within){pointer-events:none}
    .streaming .dayContent .dayActions:focus-within button{opacity:1}
  }
}
.task>div:has(.moneyEditor){display:block}
.task>div:has(.moneyEditor) .taskAmount{display:none}
.task:has(.moneyEditor)>input[type=checkbox]{align-self:flex-start;margin-top:6px}
.task:has(.moneyEditor)>button{align-self:flex-start}
.amountField button.amountStatus{order:0}
.moneyEditor .roundAction.confirm{color:var(--paper)}

.moneyEditor .moneyButtons button{opacity:1}
.task:has(.moneyEditor){align-items:flex-start}
.task div .taskAmount{color:var(--accent);font:500 13px/20px var(--ui);padding:3px 5px;white-space:nowrap;opacity:1}
.projectPayments>button{display:flex;justify-content:space-between;gap:6px;width:100%;padding:5px 0;font:14px var(--ui)}
.moneyEditor{flex:0 0 100%;grid-template-columns:minmax(0,1fr);padding:0;border:0;box-shadow:none}
.moneyButtons{justify-content:flex-end;gap:6px}
.moneyButtons>button:first-child:not(.roundAction){padding:7px;color:var(--muted);margin-right:auto}
.amountField{display:flex;align-items:center;gap:3px;padding:3px;background:var(--hover);border-radius:10px}
.amountField:focus-within:focus-within{box-shadow:0 0 0 1px var(--accent)}
:is(.optionFields,.moneyEditor) .amountField input:not([type=checkbox]){padding:4px;flex:1;min-width:0;background:none;margin:0;border:none;box-shadow:none;outline:0;font:16px/22px var(--ui)}
.amountField .amountSign,.amountField .amountStatus,.currencySymbol{display:grid;place-items:center;flex:none;width:28px;height:30px;padding:0;border-radius:7px;color:var(--muted);font:500 18px/1 var(--ui);opacity:1}
.amountField button.amountSign{background:var(--tab-active-bg,var(--paper));color:var(--ink);box-shadow:0 1px 3px #0002}
.amountField .amountStatus{width:auto;font-size:13px;padding-inline:6px}
.amountField .currencySymbol{position:relative;width:auto;min-width:28px;color:var(--ink);font:500 15px var(--ui)}
.currencySymbol button.editorSelect{display:grid;place-items:center;background:transparent;min-height:28px;width:auto;height:28px;color:var(--ink);padding:0 5px;font:500 16px var(--ui);opacity:1}
.currencySymbol button.editorSelect:after{display:none}
.planner:has(.currencySymbol [aria-expanded=true]) #choiceList{grid-template-columns:repeat(3,minmax(0,1fr))}
.planner:has(.currencySymbol [aria-expanded=true]) #choiceList button{justify-content:center;font-size:17px;padding:4px}
.planner:has(.currencySymbol [aria-expanded=true]) #choiceList button:after{display:none}
.currencySymbol:focus-within,.amountField button:focus-visible{outline:2px solid var(--accent)}
.amountField .amountStatus:hover,.currencySymbol:hover{background:var(--paper)}
.taskFields{position:fixed;z-index:26;container-type:inline-size;overflow:auto;overscroll-behavior:contain;width:min(304px,calc(100vw - 32px));background:var(--sheet,var(--paper));border:1px solid var(--line);box-shadow:0 5px 24px #0002;border-radius:14px;padding:10px}
.taskFields:has(.amountField){container-type:normal;width:max-content;max-width:calc(100vw - 32px);padding:5px}
.taskFields:has(.amountField) .optionFields{display:flex;min-width:0}
.taskFields .optionFields>.amountField{justify-self:center}
.taskFields .optionFields{margin:0;gap:8px}
.taskFields .optionFields>:is(select,input:not([type=checkbox]),.dueField){
  appearance:none;height:38px;margin:0;border:0;border-radius:10px;padding:0 11px;
  font:400 15px/20px var(--ui);background:var(--hover);color:var(--ink);width:100%;box-shadow:none
}
.taskFields .dueField{display:flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap}
.taskFields .dueField .glyph{width:16px;height:16px;flex:none}
.taskFields .dueField:is(:hover,[aria-expanded=true]){color:var(--accent)}
.monthTitle,.dueDays{display:grid;align-items:center;text-align:center;font:14px var(--ui)}
.monthTitle{grid-template-columns:32px 1fr 32px}
.dueDays{grid-template-columns:repeat(7,1fr)}
.dueCalendar button{display:grid;place-items:center;height:32px;border-radius:8px;font:14px var(--ui)}
.dueCalendar button:hover,.dueDays [aria-pressed=true]{background:var(--hover);color:var(--accent)}
.dueDays [aria-current]{font-weight:700;color:var(--accent)}
.dueDays span{display:block;padding-block:5px;font:13px/18px var(--ui);color:var(--muted)}
.optionFields:has(>.dueCalendar:not([hidden]))>:not(.dueCalendar){display:none}
.dueBar{display:flex;align-items:center;gap:8px;padding-left:8px;font:500 14px var(--ui)}
.dueBar span{margin-right:auto}
.dueBar .cancelDue{width:32px}
.taskFields .dueCalendar button{color:var(--ink)}
.taskFields .dueCalendar .dueBar button,.taskFields .dueCalendar .monthTitle button{color:var(--muted)}
.taskFields .dueDays button[aria-current]{color:var(--accent)}
.taskFields .dueDays button[aria-pressed=true]{background:var(--accent);color:var(--paper)}
.taskFields .dueCalendar button:focus:not(:focus-visible){outline:none}
.taskFields .dueCalendar button:focus-visible{outline:1px solid var(--accent)}
.taskFields .editorSelect,.taskFields .timeRange{display:flex;align-items:center;gap:8px;padding:0 11px;min-height:38px;border-radius:10px;background:var(--hover);color:var(--ink);font:400 15px/20px var(--ui)}
.taskFields .editorSelect span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.taskFields .editorSelect::after{content:"";flex:none;margin-left:auto;width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)}
.taskFields .editorSelect:is(:hover,[aria-expanded=true]),.taskPeople button:hover{background:color-mix(in srgb,var(--accent) 9%,var(--hover))}
.taskFields .timeRange .glyph{color:var(--muted)}
.taskFields .timeRange input:not([type=checkbox]){flex:1;background:transparent;color:inherit;font:inherit;font-variant-numeric:tabular-nums;padding:4px;text-align:center;margin:0;box-shadow:none;outline:none}
.taskFields .timeRange input:not([type=checkbox]){text-align:left;font-size:16px;padding-inline:0}
.timeRange span{flex:none;font:13px var(--ui);color:var(--muted)}
.timeRange button{padding:3px;flex:none;display:grid;place-items:center}
.taskFields .timeRange:focus-within{box-shadow:0 0 0 1px var(--accent)}
.quickTimes{display:grid;gap:4px;grid-template-columns:repeat(3,minmax(0,1fr))}
.quickTimes.endChoices{grid-template-columns:auto repeat(5,minmax(0,1fr));align-items:center}
.quickTimes.endChoices span{font-size:13px;color:var(--muted)}
.quickTimes.endChoices button{font-size:13px}

.quickTimes button{color:var(--accent);font:500 14px var(--ui);font-variant-numeric:tabular-nums;background:var(--hover);padding:8px 0;border-radius:8px;text-align:center}
.quickTimes:not(:has(button)){display:block;color:var(--muted);font-size:14px}
.quickTimes button{transition:none;color:var(--ink)}
.quickTimes button:hover{background:color-mix(in srgb,var(--accent) 15%,var(--hover))}
.quickTimes button.chosen{color:var(--paper);background:var(--accent)}
@container (max-width:260px){.quickTimes{grid-template-columns:repeat(3,minmax(0,1fr))}}
#choicePanel{position:fixed;display:flex;flex-direction:column;z-index:30;gap:4px;padding:5px;border:1px solid var(--line);border-radius:11px;background:var(--sheet,var(--paper));color:var(--ink);box-shadow:0 6px 24px #0003}
#choicePanel input{flex:none;border:0;border-radius:8px;padding:8px;background:var(--hover);color:inherit;font:15px var(--ui)}
#choiceList{display:grid;gap:3px;overflow:auto;overscroll-behavior:contain}
#choiceList button{display:flex;align-items:center;gap:6px;text-align:left;padding:7px 10px;min-height:34px;border-radius:8px;color:inherit;font:15px/20px var(--ui)}
#choiceList button:is(:hover,[aria-pressed=true]){background:var(--hover);color:var(--accent)}
#choiceList button[aria-pressed=true]:after{content:"✓";margin-left:auto}
.taskPeople{display:flex;gap:4px;flex-wrap:wrap;margin-right:4px}
.taskPeople button{display:grid;place-items:center;width:32px;height:32px;padding:0;border-radius:9px;color:var(--muted)}
.taskPeople button[aria-pressed=true]{box-shadow:inset 0 0 0 1px var(--accent);color:var(--accent)}
.taskPeople .familyAvatar{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:light-dark(oklch(92% .039 var(--avatar-hue)),oklch(31% .042 var(--avatar-hue)));color:light-dark(oklch(40% .095 var(--avatar-hue)),oklch(89% .07 var(--avatar-hue)));font:600 12px var(--ui)}
.taskFields .optionFields>.amountField,.moneyEditor .amountField{padding:2px 4px;width:fit-content;max-width:100%;min-width:0;height:34px;gap:1px}
.amountDigits{position:relative;display:grid;min-width:0;max-width:20ch;font:400 16px/20px var(--ui);font-variant-numeric:tabular-nums}
.amountDigits>span{grid-area:1/1;visibility:hidden;white-space:pre;padding:0 2px}
:is(.taskFields .optionFields,.moneyEditor) .amountDigits input:not([type=checkbox]){position:absolute;inset:0;height:100%;width:100%;min-width:0;padding:0 2px;font:inherit;font-variant-numeric:tabular-nums}
.amountField .currencySymbol{min-width:20px}
.amountField .currencySymbol button.editorSelect{padding:0 2px}
.amountField button.amountStatus{width:28px;padding:0;margin-left:4px;color:var(--muted)}
.amountField .amountStatus .glyph{width:17px;height:17px;border:1.5px solid currentColor;border-radius:50%;stroke-width:2.5}
.amountField .amountStatus[aria-pressed=false] path{visibility:hidden}
.amountField .amountStatus[aria-pressed=true] .glyph{color:var(--paper);background:var(--accent);border-color:var(--accent)}
.amountField button.amountSign{background:none;box-shadow:none}
.amountField button.amountSign:hover{background:var(--paper)}

.taskFields .optionFields>:is(input,select,.dueField,.amountField):focus-within{box-shadow:0 0 0 1px var(--accent);outline:none}
.taskFields .optionFields>select:hover{box-shadow:0 0 0 1px var(--muted)}
.taskFields .optionFields input::placeholder{color:var(--muted)}


@media(prefers-reduced-motion:reduce){*{transition:none!important}}


[role=region].streaming:not(.writing) :is(.currentDay,.dayEntry){background:none;box-shadow:none;border:0;border-radius:0;display:block;padding:0 4px;margin:8px 0 24px}
[role=region] .stamp{position:static}
[role=region].planner:not(:has(.quickBar:focus-within)){scroll-padding-top:68px}
[role=region].planner:has(.quickBar:focus-within){scroll-padding-top:0}
@media(hover:hover) and (pointer:fine){
 @container (min-width:310px) and (max-width:349px){
  .streaming .dayContent>.dock>.dayActions{gap:2px}
  .streaming .dayContent>.dock>.dayActions button{width:26px}
 }
}
dialog.taskMenu:focus{outline:none}
[role=region] .taskMenu button.menuAction{display:flex;align-items:center;gap:10px;text-align:left;width:100%;min-height:32px;padding:5px 9px}
.menuAction .glyph{width:16px;height:16px;opacity:.8;pointer-events:none}
@media(pointer:coarse){
 [role=region] .taskMenu button.menuAction{min-height:44px;font-size:15px}
}
[role=region] dialog.taskMenu{width:min(248px,94vw);border-radius:12px;box-shadow:0 5px 22px #0002}
[role=region] .taskMenu button{font:400 14px/20px var(--ui);border-radius:7px;padding:6px 10px}
[role=region] .stamp .dayHeading{display:flex;align-items:baseline;justify-content:flex-start;gap:8px;padding:0;text-align:left;color:var(--ink);font:600 16px/24px var(--ui)}
[role=region] .stamp .dayHeading time{font:600 15px/22px var(--ui);letter-spacing:-.01em;color:var(--ink);white-space:nowrap}
[role=region] .stamp .shortWeekday,[role=region] .stamp .relativeDay{font:400 13px/20px var(--ui);letter-spacing:0;color:var(--muted)}
[role=region] .stamp .relativeDay{margin-left:auto}
[role=region] .stamp time.today,[role=region] .stamp .today~.relativeDay{color:var(--accent)}
[role=region] .feedTask .titleHint{display:flex;gap:5px;align-items:center;font:400 13px/20px var(--ui);color:var(--accent)}
[role=region] .feedTask .titleHint .glyph{width:14px;height:14px}
[role=region] :is(button,.stamp,.feedTask,.taskMeta,.quickBar){-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
[role=region] :is(.editableTitle,input,textarea){-webkit-user-select:text;user-select:text}
[role=region] ::selection{background:color-mix(in srgb,var(--accent) 32%,transparent);color:inherit}
[role=region] .toast:not(:empty){left:auto;right:16px;transform:none;max-width:calc(100cqw - 32px);box-shadow:0 4px 16px #0002}
[role=region] :is(.feedTask,.dayAgenda .appointment){font:400 16px/22px var(--ui);min-height:36px;gap:10px}
[role=region].streaming .dayAgenda input[type=checkbox]{width:17px;height:17px}
[role=region] .feedTask>div{display:flex;align-items:flex-start;gap:8px;min-width:0}
[role=region] .feedTask div.taskTitle{flex:1;min-width:0;padding:6px 0 4px}
.feedTask .editableTitle{display:block;white-space:pre-wrap;overflow-wrap:anywhere;cursor:text;outline:none;caret-color:var(--accent)}
.feedTask input:checked+div .editableTitle:not(:focus){text-decoration:line-through;color:var(--muted)}
[role=region] .feedTask .taskMeta{display:flex;align-items:center;gap:0 12px;flex-wrap:wrap;margin-top:2px}
[role=region] .feedTask .taskValue{display:inline-flex;align-items:center;gap:4px}
[role=region] .feedTask .taskValue:has(.property[hidden]){display:none}
[role=region] .feedTask .clearValue{display:grid;place-items:center;padding:0;width:20px;height:20px;min-height:0;border-radius:9px;background:none;color:var(--muted)}
[role=region] .feedTask .clearValue .glyph{width:14px;height:14px}
@media(hover:hover) and (pointer:fine){
  [role=region] .feedTask .taskValue:not(:hover,:focus-within) .clearValue{opacity:0;pointer-events:none}
  [role=region] .feedTask .clearValue:hover{background:var(--hover);color:var(--ink)}
}
[role=region] .feedTask .taskMeta:empty{display:none}
[role=region] .feedTask>input[type=checkbox]{align-self:flex-start;margin-top:9px}
[role=region] .feedTask :is(button.property,.taskMeta small){display:flex;align-items:center}
[role=region] .feedTask button.property.people{min-height:20px;padding:0;opacity:1;color:var(--muted)}
[role=region] .feedTask button.property{white-space:nowrap;position:relative;background:none}
[role=region] .feedTask button.property:before{content:"";position:absolute;inset:-3px -4px;border-radius:6px;pointer-events:auto}
[role=region] .feedTask .property .glyph{width:14px;height:14px}
[role=region] .feedTask .property.people{margin-top:7px;gap:1px}
[role=region] .feedTask button.property:is(:focus-visible,[aria-expanded=true]){color:var(--accent)}
[role=region] .feedTask:has(.editableTitle:focus):before{background:color-mix(in srgb,var(--accent) 6%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 18%,transparent)}
.property .familyAvatar{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:light-dark(oklch(94% .025 var(--avatar-hue,165)),oklch(31% .035 var(--avatar-hue,165)));color:light-dark(oklch(42% .08 var(--avatar-hue,165)),oklch(87% .06 var(--avatar-hue,165)));font:500 12px var(--ui)}
@media(hover:hover) and (pointer:fine){
 [role=region] .feedTask button.property:hover{color:var(--ink)}
 [role=region] .feedTask button.property:hover:before{background:color-mix(in srgb,currentColor 6%,transparent)}
}
@media(prefers-reduced-motion:no-preference){
 [role=region] :is(.feedTask,.dayActions,.propertyActions) button{transition:transform 120ms ease-out}
 [role=region] :is(.feedTask,.dayActions,.propertyActions) button:active{transform:scale(.96)}
}
.propertyHost>:not(.propertyPanel){display:none!important}
.propertyActions{display:flex;justify-content:flex-end;gap:8px;margin-top:8px}
.propertyActions .roundAction{width:30px;height:30px;display:grid;place-items:center;border-radius:9px;color:var(--muted)}
.propertyActions .confirm{background:var(--ink);color:var(--paper)}
.propertyPanel:has(.taskPeople,.amountField){container-type:normal;width:fit-content;max-width:calc(100vw - 32px)}
.propertyPanel .taskPeople{max-width:245px}
.taskFields.propertyPanel[data-property=money]{display:flex;align-items:center;gap:8px;width:max-content;max-width:min(320px,calc(100vw - 28px));padding:7px 8px}
.propertyPanel[data-property=money] .propertyActions{margin:0;gap:3px;flex:none}
.propertyPanel[data-property=money] .optionFields>.amountField{background:none;padding:0;box-shadow:none}
.propertyPanel[data-property=money] .amountField button.amountStatus{width:auto;font:500 12px/1 var(--ui);padding-inline:6px;background:var(--hover)}
.propertyPanel[data-property=money] .amountStatus .glyph{display:none}
.propertyPanel[data-property=money] .amountStatus:after{content:attr(data-label)}
.propertyPanel[data-property=money] .amountStatus[aria-pressed=true]{color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,transparent)}
.propertyPanel[data-property=money] .amountDigits{max-width:8ch;min-width:2ch}
.propertyPanel[data-property=money] .amountField .currencySymbol{min-width:16px}
.propertyPanel[data-property=money] .amountDigits input:focus{outline:none;box-shadow:none}

[role=region] .dayAgenda .anytime{font:500 13px/20px var(--ui);color:var(--muted);margin:10px 0 1px}
[role=region] .dayAgenda .appointment[hidden]{display:none}
[role=region] .dayAgenda .eventText{padding:7px 0;font:inherit;line-height:22px;color:inherit;text-align:left;flex:1;min-width:0;overflow-wrap:anywhere;background:none}
[role=region] .dayAgenda .calendarEvent{min-width:0}
[role=region] .dayAgenda .eventText time{display:flex;gap:5px;align-items:center;max-width:none;color:var(--muted);font:400 13px/20px var(--ui);margin-top:2px}
[role=region] .eventText .glyph{width:14px;height:14px}
[role=region] .dayAgenda .appointment:after{align-self:flex-start;margin-top:9px}
[role=region] .appointments>.calendarEvent{margin:1px -10px;padding:0 10px 9px;border-radius:8px;grid-template-columns:minmax(0,1fr)}
[role=region] .appointments>.calendarEvent .eventActions{margin-left:18px}
[role=region] .appointments>.calendarEvent>:is(small,[role=alert]){padding:0 0 0 27px}
.eventHeading{display:flex;align-items:center;min-width:0;gap:0;font:400 16px/22px var(--ui)}
.eventHeading:after{margin-right:17px}
.calendarEvent .eventHeading input{padding:6px 0;min-width:0;flex:1;font:inherit;border-radius:0}
.appointment .eventKind{padding:0;color:var(--muted);font:400 14px/22px var(--ui);white-space:pre}
[role=region] .taskProject{display:flex;align-items:center;gap:4px;min-width:0}
[role=region] .taskProject .writeProjectNote{display:grid;place-items:center;width:26px;height:22px;padding:0;color:var(--muted)}
[role=region] .taskProject .glyph{width:15px;height:15px}
@media(hover:hover) and (pointer:fine){
 [role=region] .feedTask:not(:hover,:focus-within) .writeProjectNote{opacity:0}
}
[role=region] .dailyProjectNotes:empty{display:none}
[role=region] .dailyProjectNotes button{display:block;text-align:left;width:100%;margin:6px 0;padding:9px 12px;color:var(--ink);background:var(--dayFill,var(--hover));border-radius:10px;font:400 15px/21px var(--ui);overflow-wrap:anywhere}
[role=region] .dailyProjectNotes button span:first-child{display:flex;align-items:center;gap:5px;color:var(--muted);font:500 13px/18px var(--ui);margin-bottom:3px}
[role=region] .dailyProjectNotes .glyph{width:14px;height:14px;flex:none}
[role=region] .dailyProjectNotes span:last-child{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.projects .projectTitle .projectName{color:var(--ink);padding:3px 0;font:inherit;letter-spacing:inherit;flex:1}
.projects .projectTitle button.projectName{text-align:left}
[role=region].projects .projectTitle{position:sticky;top:56px;z-index:3;background:var(--paper);padding:5px 0;margin:12px 0 6px;font:600 18px/24px var(--ui);overflow-wrap:anywhere}
[role=region].projects .projectTitle .previousWeek{width:17px;height:17px;padding:0}
[role=region].projects .projectTitle button.previousWeek{height:30px;width:26px;display:grid;place-items:center;margin-left:-5px}
[role=region].projects .projectSettings summary{cursor:pointer;margin:4px 0;font:400 14px/24px var(--ui)}
[role=region].projects .feedTask .projectSlot{padding:6px 0 6px 4px;line-height:22px;max-width:36%;text-align:right}
[role=region].projects .projectTasks,[role=region].projects section>.bookHead h2{color:var(--ink);font:600 16px/24px var(--ui)}
[role=region].projects section>.bookHead button{padding:6px;color:var(--muted)}
[role=region].projects .bookHead .glyph{width:17px;height:17px;display:block}
[role=region].projects .projectNotes>div{padding:8px 12px 12px;margin:6px 0 10px;overflow-wrap:anywhere}
[role=region].projects .noteBody{font:400 15px/22px var(--ui)}
[role=region] .pendingTasks{margin:8px 4px 16px;position:relative}
[role=region] .pendingTasks[open]:not(.selecting) summary{padding-right:76px}
[role=region] .reviewTools{display:flex;flex-wrap:wrap;align-items:center;gap:4px;justify-content:space-between}
[role=region] .pendingTasks:not(.selecting) .reviewTools{position:absolute;right:0;top:0}
[role=region] .reviewTools button{min-height:30px;padding:4px 5px;font:500 13px/20px var(--ui);color:var(--accent)}
[role=region] .reviewTools button:disabled{color:var(--muted)}
[role=region] .reviewTools button[hidden],[role=region] .selecting .pendingRow>button{display:none}
[role=region] .taskMenu .reviewDelete{color:light-dark(#b73732,#ff948b)}
[role=region] .selecting .pendingRow .pendingTitle{width:100%}
[role=region] .pendingTasks summary{cursor:pointer;font:500 14px/30px var(--ui);color:var(--ink)}
[role=region] .pendingRow{display:flex;gap:8px;align-items:center;padding:6px 0;font:400 15px/21px var(--ui)}
[role=region] .pendingRow div{flex:1;min-width:0;overflow-wrap:anywhere}
[role=region] .pendingRow .pendingTitle{display:block;color:var(--ink);text-align:left;padding:0;font:inherit;overflow-wrap:anywhere;max-width:100%}
[role=region] .pendingRow small{color:var(--muted);font:400 13px/20px var(--ui)}
[role=region] .pendingRow button{padding:6px 3px;font:500 13px/20px var(--ui)}

[role=region] .dayAgenda .dock[data-date][data-kind=task].editing{background:none;margin:0;padding:0;gap:0}
[role=region] .dayAgenda .dock[data-date][data-kind=task] .compose{position:relative;padding-left:27px}
[role=region] .dayAgenda .dock[data-date][data-kind=task] .compose:before{content:"";position:absolute;top:10px;left:0;width:17px;height:17px;border:1.5px solid var(--muted);opacity:.65;border-radius:4px;box-sizing:border-box}
[role=region] .dayAgenda .dock[data-date][data-kind=task] .message{padding:7px 0;font:400 16px/22px var(--ui);background:none}
[role=region] .quickBar.todayEntry .quickTask .compose{margin-right:78px}
[role=region] .quickBar.todayEntry .quickDate .glyph{display:block}
[role=region] .quickBar.todayEntry .quickDate{width:32px}
[role=region] .quickBar .quickTask:not(.hasDraft) .composerTools{display:none}
[role=region] .quickTask .compose{position:relative}
[role=region] .quickTask .phraseHints{position:absolute;inset:0;pointer-events:none;overflow:hidden;white-space:pre-wrap;overflow-wrap:break-word;padding:5px 6px;font:400 16px/22px var(--ui);color:transparent}
[role=region] .phraseHints mark{color:transparent;border-radius:4px;background:color-mix(in srgb,var(--accent) 10%,transparent)}
[role=region] .quickTask .message{position:relative;background:transparent;white-space:pre-wrap;overflow-wrap:break-word}
@media(hover:hover) and (pointer:fine){
 [role=region].streaming:not(.oneDay) .dayContent:has(.dayAgenda:hover) .dayActions:not(:focus-within) button{opacity:0}
 [role=region].streaming:not(.oneDay) .dayContent:has(.dayAgenda:hover):not(:has(.dayActions:focus-within)) .relativeDay{visibility:visible}
}
[role=region].writing .quickBar{display:none}
.quickBar{position:sticky;top:0;z-index:12;display:grid;box-sizing:border-box;grid-template-rows:max-content;grid-template-columns:minmax(0,1fr) auto auto;gap:6px;align-items:start;background:var(--paper);padding:8px 0;max-width:var(--planner-column,600px);margin:0 auto;height:56px}
[role=region] .quickBar .collectionEntry{grid-area:1/1/2/4;display:flex;align-items:center;margin:0;gap:4px;background:var(--tabs-bg);border-radius:10px;padding:4px 0 4px 13px;height:40px;box-shadow:none;grid-column:1/3}
.quickBar:has(.collectionEntry)::before{content:"";background:var(--tabs-bg);grid-area:1/1/2/4;height:40px;border-radius:10px}
.collectionEntry .message{min-width:0;flex:1;padding:0;margin:0;color:var(--ink);font:400 16px/22px var(--ui);background:none;border:none}
.collectionEntry button{order:0;display:grid;place-items:center;width:30px;height:30px;border-radius:9px;padding:0;background:var(--ink);color:var(--paper)}
.collectionEntry:has(:placeholder-shown) button{display:none}
.collectionEntry .glyph{width:17px;height:17px}
[role=region] .projectList .projectLine{display:flex;gap:8px;align-items:center}
[role=region] .projectLine>button:first-child{flex:1;min-width:0;overflow-wrap:anywhere;text-align:left;font:400 16px/22px var(--ui);padding:10px 0}
[role=region] .projectLine .glyph{flex:none;color:var(--muted)}
[role=region] .projectLine .star{width:17px;height:17px}
[role=region] .projectLine button.star{width:32px;height:32px;justify-content:center;padding:0}
.projectLine [aria-pressed=true] svg{fill:currentColor}
.periodBar h2{font:600 16px/24px var(--ui);margin:0}
.planner :is(header,.periodBar,.reviewHeading,.pager) button.roundAction{border:0;padding:0;display:grid;place-items:center;width:32px;height:32px;border-radius:8px;color:var(--muted)}
.planner :is(header,.periodBar,.reviewHeading,.pager) button.roundAction:hover{background:var(--hover)}
.planner .pager span{flex:1;width:auto;padding-inline:0}
[role=region] .period{margin:12px 0}
.periodBar{display:flex;align-items:center;gap:4px;margin-bottom:6px}
.periodBar h2{flex:1}
.periodBar h2:first-letter{text-transform:uppercase}

[role=region] .horizons{width:fit-content;margin:0;background:transparent;padding:0;gap:2px}
[role=region] .taskHorizons{max-width:100%;flex-wrap:wrap}
@media(max-width:420px){[role=region] .taskHorizons.horizons button{padding-inline:5px;font-size:13px}}
[role=region] .horizons button[aria-pressed=true]{background:var(--tabs-bg);box-shadow:none}
[role=region] .horizons button{flex:auto;font:500 14px/20px var(--ui);padding:4px 8px;border-radius:7px}
.quickBar .quickTask.editing{grid-area:1/1/2/4;position:relative;box-shadow:0 0 0 6px var(--paper);margin:0;background:var(--tabs-bg);border-radius:10px;padding:4px 7px}
[role=region].projects .quickBar:has(.projectKinds){height:auto;min-height:64px}
[role=region].projects .quickBar:not(.compactDraft) .quickTask.hasDraft .projectKinds{top:auto;bottom:4px}
[role=region].projects .quickBar:not(.compactDraft) .quickTask.hasDraft:has(.projectKinds) .compose{margin-inline:0}
[role=region].projects .quickBar:not(.compactDraft):has(.hasDraft)~main .projectTitle{position:static}
.quickBar .projectKinds{display:flex;gap:2px;position:absolute;left:5px;top:4px}
.quickBar .projectKinds .roundAction{border-radius:7px}
.quickBar .projectKinds .roundAction[aria-pressed=true]{background:var(--paper);color:var(--ink)}
.quickBar .projectKinds .roundAction .glyph{width:17px;height:17px;stroke-width:1.7}
[role=region] .quickBar .quickTask:has(.projectKinds) .compose{margin-inline:70px 38px}
[role=region] .quickBar .quickTask:has(.projectKinds) .message{min-height:32px}
.quickBar .quickTask .compose{margin-right:134px}
.quickBar.showYear .quickTask .compose{margin-right:174px}
.quickBar:not(:has(.quickDate)) .quickTask .compose{margin-right:102px}
.quickBar .quickTask .message{display:block;padding:5px 6px;font:400 16px/22px var(--ui)}
[role=region] .quickBar:not(.compactDraft) .quickTask.hasDraft .compose{margin-right:0}
[role=region] .quickBar:not(.compactDraft):has(.hasDraft) .quickMenu{display:none}
[role=region] .quickBar:not(.compactDraft):has(.hasDraft) .quickDate{grid-area:1/1/2/4;align-self:end;justify-self:start;width:auto;margin:0 0 4px 7px}
[role=region] .quickBar .quickTask:not(.showOptions) :is(.taskOptions,.roundAction.dismiss){display:none}
[role=region] .quickTask.showOptions .composerTools{flex-wrap:wrap;row-gap:6px}
[role=region] .quickTask.showOptions .taskOptions{flex:1 0 100%;padding-inline:4px;box-sizing:border-box}
[role=region] .quickTask .adjust[aria-expanded=true]{background:var(--hover);color:var(--ink)}
[role=region] .quickTask .composerTools .adjust{margin-right:4px}
[role=region] .quickBar .quickTask.hasDraft .message{max-height:26dvh;overflow-y:auto}
[role=region] .quickBar.compactDraft .quickTask .message{height:32px!important;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
[role=region] .quickBar.compactDraft :is(.composerTools,.phraseHints){display:none}
.quickBar>button{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;color:var(--muted);gap:5px;font:500 13px var(--ui);height:32px;padding:0 6px;margin-top:4px;border-radius:9px}
.quickBar>button:hover,.quickBar>button[aria-expanded=true]{background:var(--hover);color:var(--ink)}
.quickBar>button .glyph{width:17px;height:17px}
.quickBar .message::placeholder{color:var(--muted);opacity:1}
.quickBar .quickMenu{grid-area:1/3/2/4;margin-right:6px;min-width:32px}
.quickBar .quickDate{grid-area:1/2/2/3}
[role=region] .quickBar :is(.pageTabs,.feedWeek){position:absolute;inset:var(--menu-top,58px) 0 auto auto;z-index:2;width:min(100%,330px);max-height:60dvh;overflow:auto;padding:10px;background:var(--sheet,var(--paper));color:var(--ink);margin:0;box-shadow:0 5px 24px #0002,0 0 0 1px var(--line);border-radius:14px}
[role=region] .quickBar .pageTabs{width:170px;display:grid;gap:2px;padding:6px}
[role=region] .quickBar .pageTabs button{padding:7px 10px;text-align:left;font:500 14px/20px var(--ui);border-radius:8px;box-shadow:none}
.quickBar .pageTabs button[aria-pressed=true]{color:var(--accent);background:var(--tabs-bg)}
.quickBar .pageTabs button:hover{background:var(--hover)}
.feedTask .openTask,.bookHead .roundAction,.documentBar .roundAction{display:grid;place-items:center;width:28px;height:28px;flex:none;color:var(--muted);padding:0}
.feedTask .openTask .glyph,.bookHead .roundAction .glyph,.documentBar .glyph{display:block;width:16px;height:16px}
.feedTask .openTask{margin:3px -5px 0 0}
@media(hover:hover) and (pointer:fine){
 .feedTask:not(:hover,:focus-within) .openTask:not(:has(.photo)),.projectNotes>div:not(:hover,:focus-within):not(.compactNote) .openNote{opacity:0}
}
.documentSheet{width:100%;margin:0 auto;max-width:600px;padding:0 4px 72px;border:none;overflow-wrap:anywhere}
.documentBar{position:sticky;top:0;z-index:4;background:var(--paper);display:flex;gap:8px;align-items:center;min-height:52px;color:var(--muted);font:500 14px/20px var(--ui)}
.documentBar span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.documentBar button:first-child{margin-left:-6px}
.documentBar .confirm,.bookHead .confirm{color:var(--accent)}
.documentSheet .documentTitle{font:650 22px/1.25 var(--ui);letter-spacing:-.025em;padding:0;margin:12px 0 16px;min-height:28px;box-shadow:none}
.markdownText,.noteEditor{font:400 16px/1.5 var(--ui);overflow-wrap:anywhere}
.markdownText{cursor:text;white-space:normal;user-select:text;-webkit-user-select:text}
.markdownText :is(h1,h2,h3,h4,h5,h6){color:inherit;font:600 17px/1.35 var(--ui);margin:1.15em 0 .4em;letter-spacing:-.015em}
.markdownText h1{font-size:21px}
.markdownText h2{font-size:18px}
.markdownText :is(p,ol,ul,blockquote,pre){margin:0 0 .75em}
.markdownText :is(ol,ul){padding-left:1.4em}
.markdownText li{margin:.2em 0}
.markdownText li>ul,.markdownText li>ol{margin:0}
.markdownText li[data-check]{list-style:none}
.markdownText input[type=checkbox]{appearance:none;display:inline-grid;padding:0;place-items:center;cursor:pointer;width:16px;height:16px;margin:0 6px 0 -22px;vertical-align:middle;border:1.5px solid var(--muted);border-radius:4px}
.markdownText input[type=checkbox]:checked{background:var(--accent);border-color:var(--accent)}
.markdownText input[type=checkbox]:checked:before{content:"";width:8px;height:4px;border:solid var(--paper);border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
.markdownText li:has(>input:checked){color:var(--muted)}
.markdownText blockquote{margin-left:0;padding-left:12px;border-left:2px solid var(--line);color:var(--muted)}
.markdownText pre{white-space:pre-wrap}
.markdownText code{font-size:.9em;background:var(--hover);border-radius:4px}
.markdownText>:first-child{margin-top:0}
.markdownText>:last-child{margin-bottom:0}
.documentContent .noteBody,.documentContent .noteEditor{min-height:42dvh;padding:0;box-shadow:none}
.documentContent .noteEditor,.projectNotes .noteEditor{white-space:pre-wrap;background:none;border:0;outline:none;box-shadow:none}
.richNote{min-width:0;flex:1}
.richNote .noteEditor{outline:none;white-space:pre-wrap;word-wrap:break-word;position:relative;font:400 16px/24px var(--ui);cursor:text}
.richNote .noteEditor *{user-select:text;-webkit-user-select:text}
.richNote .noteEditor:has(>p:only-child>br:only-child):before{content:attr(data-placeholder);position:absolute;color:var(--muted);pointer-events:none;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;max-width:100%}
.richNote .noteEditor li p{margin:0}
.richNote .noteEditor ul[data-type=taskList]{list-style:none;padding-left:0}
.richNote .noteEditor li:has(>label){display:flex;align-items:flex-start;gap:7px}
.richNote .noteEditor li>label{flex:none;display:flex;align-items:center;height:24px}
.richNote .noteEditor li>label input[type=checkbox]{margin:0}
.richNote .noteEditor li>div{flex:1;min-width:0}
.richNote .noteEditor li:has(>label input:checked)>div>p:first-child{color:var(--muted)}
.richNote .noteEditor a{cursor:pointer}
.richNote .noteEditor .ProseMirror-separator{display:inline!important;border:0!important;margin:0!important;width:0!important;height:0!important}
.quickProjectNote .noteEditor,.quickBar .richNote .noteEditor{padding:4px 6px;max-height:26dvh;overflow:auto}
.quickBar .message[hidden]{display:none!important}
.projectNotes>div:not(:focus-within):not(:hover) .deleteNote{opacity:0}
.projectNotes .compactNote .noteBody{cursor:pointer}
.markdownText strong{font-weight:600;color:inherit}
.bookHead h2 small{display:inline;margin-left:7px;font:400 14px var(--ui)}
.projectNotes .bookHead{min-height:28px;gap:4px}
.projectNotes .bookHead small{font:400 13px/18px var(--ui)}
.projectNotes .compactNote .noteBody strong{display:-webkit-box;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.projectNotes .compactNote .noteBody span{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;clear:both}
.projectNotes .compactNote .noteBody span{font-size:14px;line-height:20px;color:var(--muted)}
[role=region].projects .projectNotes .compactNote{background:none;padding:8px 0;margin:0}
[role=region].projects .compactNote .bookHead{float:right;margin:-2px 0 -2px 10px}
[role=region].projects .compactNote:has(.noteEditor) .bookHead{float:none;margin:0}
[role=region].projects .noteBody,.documentSheet .noteBody{font:400 16px/24px var(--ui)}

@container(max-width:360px){.quickBar .quickDate .glyph{display:none}.quickBar .quickTask .compose{margin-right:108px}.quickBar .quickTask .message{font-size:16px}}

[role=region] .quickBar .sectionName{align-self:center;font:600 15px/22px var(--ui)}
[role=region] .emptyView .collectionEntry{display:grid;gap:10px;width:min(100%,310px);padding:0;margin:12px 0 0;background:none;box-shadow:none}
[role=region] .emptyView .collectionEntry .message{box-sizing:border-box;min-width:0;width:100%;background:var(--tabs-bg);border-radius:10px;height:42px;padding:0 12px}
[role=region] .emptyView .collectionEntry .message:focus{outline:2px solid var(--accent);outline-offset:1px}
[role=region] .emptyView .collectionEntry button{display:block;text-align:center;width:100%;height:40px;border-radius:10px;background:var(--accent);color:var(--paper);font:550 15px var(--ui)}
[role=region] .emptyView .collectionEntry button:disabled{opacity:.5;cursor:default}
[role=region] .emptyView {
  display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;
  padding:clamp(36px,10dvh,92px) 8px 32px;text-wrap:balance;
}
[role=region] .emptyView>.glyph{width:32px;height:32px;stroke-width:1.5;color:var(--muted);margin-bottom:8px}
[role=region] .emptyView h3{font:600 18px/24px var(--ui);letter-spacing:-.02em;margin:0;color:var(--ink)}
[role=region] .emptyView p,[role=region] .freeDate{font:400 14px/21px var(--ui);color:var(--muted);margin:0;max-width:350px}
[role=region] .emptyActions{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:10px}
[role=region] .emptyActions button,[role=region] .createProject,[role=region] .quickBar .sectionAction{
  display:inline-flex;justify-content:center;align-items:center;gap:6px;padding:7px 10px;
  color:var(--accent);font:500 14px/20px var(--ui);border-radius:8px;
}
[role=region] .emptyActions button{background:var(--tabs-bg);color:var(--ink)}
[role=region] .emptyActions button:hover{color:var(--accent);background:var(--hover)}
[role=region] :is(.emptyActions,.createProject) .glyph{width:16px;height:16px;flex:none}
[role=region] .quickBar .sectionAction{justify-self:start;padding-left:4px}
[role=region] .projectOverview:has(.emptyView) .projectTasks{display:none}
[role=region] .quickBar.todayEntry .quickTask .compose{margin-right:122px}
[role=region].streaming:not(.oneDay) .quickBar:not(.todayEntry) .quickTask .compose{margin-right:172px}
[role=region].streaming:not(.oneDay) .quickBar.showYear .quickTask .compose{margin-right:210px}
[role=region].streaming .quickBar:not(.compactDraft) .quickTask.hasDraft .compose{margin-right:0}
[role=region] .quickBar:has(.sectionAction) .quickMenu{background:var(--tabs-bg)}
[role=region].oneDay .currentDay .dayContent>.dock>.dayActions:not([hidden]){position:static;pointer-events:auto;justify-content:flex-start;gap:8px;margin-top:8px}
[role=region].oneDay .currentDay .dayActions:not([hidden]) button{
  opacity:1;width:auto;height:34px;display:flex;gap:6px;align-items:center;background:var(--tabs-bg);
  border-radius:8px;padding:0 10px;font:500 14px/20px var(--ui);
}
[role=region].oneDay .currentDay .dayActions button:hover{color:var(--accent)}
[role=region].streaming .quickBar .quickTask:not(.hasDraft) .message{height:32px!important;min-height:32px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[role=region] .quickBar:not(:has(.quickTask,.collectionEntry)) .quickMenu{grid-column:3;margin-right:0;background:var(--tabs-bg)}
[role=region] .quickBar:has(.sectionAction) .sectionAction{grid-column:1;grid-row:1;padding:0 4px}
[role=region] .period .projectGroup{padding:0;background:transparent}
[role=region] .period .groupTitle{padding:0;min-height:32px}
[role=region] .period .groupTitle .folder{width:17px;height:17px}
[role=region] .quickBar .horizons{grid-column:1/3;grid-row:1;align-self:center}
[role=region].reviewing .reviewHeading{margin-top:17px}
[role=region] .readerBar nav.horizons{padding:0;margin-inline:0}
[role=region].single .readerBar nav.horizons button{font:500 14px/20px var(--ui);min-height:28px;padding:4px 8px}
[role=region] .readerBar .pager:empty{display:none}

[role=region] .review{padding-top:0}
[role=region] .reviewHeading{margin:12px 0 6px;gap:4px;flex-wrap:nowrap}
[role=region] .reviewHeading h2{font:600 15px/22px var(--ui);text-wrap:balance}
[role=region] .reviewMonth{background:none;padding:0;box-shadow:none;margin-top:12px}
[role=region] .monthDays{margin-bottom:8px}
[role=region] .monthDays summary{display:flex;align-items:center;gap:8px;width:fit-content;list-style:none;cursor:pointer}
[role=region] .monthDays summary::-webkit-details-marker{display:none}
[role=region] .monthDays summary:after{content:"";width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)}
[role=region] .monthDays[open] summary:after{transform:translateY(2px) rotate(225deg)}
[role=region] .reviewFilters{flex-wrap:wrap;gap:6px}
[role=region] .reviewFilters button.editorSelect{display:flex;align-items:center;justify-content:space-between;min-height:34px;max-width:100%;gap:8px;padding:5px 10px;background:var(--tabs-bg);border-radius:8px;font:500 13px/20px var(--ui);color:var(--ink)}
[role=region] .reviewFilters .editorSelect:has(+select option:not(:first-child):checked){color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,var(--paper))}
[role=region] .reviewFilters .editorSelect span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[role=region] .reviewFilters .editorSelect:after{content:"";flex:none;width:6px;height:6px;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)}
[role=region] .readerBar .horizons{margin:10px 0}
[role=region] .reader .page{border:0;padding:14px 0}
[role=region] .reader .page>button{font:600 16px/22px var(--ui);color:var(--ink);margin-bottom:5px}
[role=region].oneDay .currentDay .relativeDay{visibility:visible}
[role=region] .dayContent:has(.editing,.calendarEvent) .freeDate{display:none}
@container(max-width:420px){
  [role=region].streaming:not(.oneDay) .quickBar .quickMenu{font-size:13px;gap:4px}
  [role=region].streaming .quickBar:not(:has(.hasDraft)) .quickDate{font-size:0;gap:0;width:32px}
  [role=region].streaming .quickBar:not(:has(.hasDraft)) .quickDate .glyph{display:block}
  [role=region].streaming .quickBar:not(:has(.hasDraft)) .quickTask .compose{margin-right:120px}
  [role=region].oneDay.streaming .quickBar:not(:has(.hasDraft)) .quickTask .compose{margin-right:78px}

  [role=region] .emptyActions{gap:4px}
  [role=region] .emptyActions button{font-size:13px;gap:4px;padding-inline:7px}
}
[role=region].streaming:not(.writing) :is(.currentDay,.dayEntry){padding-inline:0}
[role=region] .quickBar:has(.feedPeriods){height:auto;min-height:56px}
[role=region].streaming .quickBar .feedPeriods{grid-area:2/1/3/4}
[role=region].streaming .quickBar:has(.hasDraft):not(.compactDraft) .feedPeriods{display:none}
[role=region] .quickBar .quickMenu{width:32px;gap:0}
[role=region] .quickBar:not(:has(.quickDate,.hasDraft)) .quickTask .compose{margin-right:38px}
[role=region].streaming .quickBar.todayEntry:not(:has(.hasDraft)) .quickTask .compose{margin-right:78px}
@container(max-width:420px){
  [role=region].streaming:not(.oneDay) .quickBar:not(:has(.hasDraft)) .quickTask .compose{margin-right:78px}
}
[role=region].streaming{--dayFill:light-dark(#f0f2ed,#303531)}
[role=region]:not(.writing) .editors .journalDetails{display:none}
[role=region] .dayPayments>button{display:flex;gap:12px;justify-content:space-between;align-items:baseline;width:100%;padding:6px 0;text-align:left;color:var(--ink);font:400 15px/21px var(--ui)}
[role=region] .dayPayments>button span{overflow-wrap:anywhere}
[role=region] .dayPayments>button strong{color:var(--ink);font-weight:500;white-space:nowrap}
[role=region] .balanceGrid{background:var(--dayFill,var(--tabs-bg));padding:10px 12px;border-radius:10px;gap:8px;margin:10px 0}
[role=region] .balanceGrid>div{flex:1 1 auto}
[role=region] .balanceGrid strong{font-size:15px}
[role=region] .review .monthLink{font:600 15px/22px var(--ui)}
[role=region] .reviewHeading h2{min-width:0;flex:1}
[role=region] .reviewHeading>div{display:flex;flex:none}
[role=region] .dock[data-date] .composerTools{gap:4px}
[role=region] .dock[data-date] .composerTools>.fullPage{margin-right:auto}
[role=region] .composerTools>.fullPage .glyph,.noteTop .glyph,.editors .glyph{display:block;width:17px;height:17px}
[role=region] .dayContent .dock[data-date]:not([data-kind=task]).editing{padding:10px}
[role=region] .dayContent .dock[data-date]:not([data-kind=task]) .message{padding:0}
[role=region] .dock.guided .thread{padding:0 0 8px}
[role=region] .dock.guided .thread>div{width:auto;max-width:none;background:none;padding:0;margin:2px 0 12px}
[role=region] .dock.guided .composerTools>.promptMode{margin-right:auto;padding-inline:0 6px}
[role=region] .dock .composerTools .saveEntry{display:flex;align-items:center;justify-content:center;width:auto;padding:0 10px;font:540 14px/20px var(--ui)}
[role=region] .journalTitle{gap:8px;flex-wrap:wrap}
[role=region] .journalTitle .editors{flex:none;margin-left:auto;align-items:center;gap:4px}
[role=region] .editors button{height:32px;min-width:32px;gap:5px;align-items:center;justify-content:center;padding:4px 6px;border-radius:8px;font:500 13px/18px var(--ui)}
[role=region] .linkMenu{display:none;padding:12px;gap:4px;box-sizing:border-box;text-align:left;font:400 14px/20px var(--ui)}
[role=region] .linkMenu:popover-open{display:grid}
[role=region] .linkMenu small{font:500 13px/18px var(--ui);color:var(--muted);padding:0 4px}
[role=region] .linkMenu input{width:100%;box-sizing:border-box;min-height:36px;background:var(--tabs-bg);border-radius:8px;padding:6px 9px;margin:0 0 5px;font:400 14px/20px var(--ui)}
[role=region] .linkMenu button{box-sizing:border-box;padding:7px 8px;font:400 14px/20px var(--ui);overflow-wrap:anywhere}
[role=region] .linkMenu button:hover{background:var(--tabs-bg)}
[role=region] .linkMenu button[aria-pressed=true]{color:var(--accent)}
.planner .noteFullscreen[open]{position:fixed;inset:0;width:100%;height:100dvh;max-width:none;max-height:none;margin:0;border:0;border-radius:0;box-sizing:border-box;padding:16px max(18px,(100vw - 680px)/2) max(18px,env(safe-area-inset-bottom));background:var(--paper);color:var(--ink);display:grid;grid-template-rows:auto minmax(0,1fr);gap:16px}
.noteTop{display:flex;align-items:center;gap:8px}
.planner .noteTop .roundAction{display:grid;place-items:center;flex:0 0 34px;width:34px;height:34px;padding:0;border-radius:9px;color:var(--muted)}
.planner .noteTop .confirm{background:var(--accent);color:var(--paper)}
.planner .noteTop .confirm:disabled{background:var(--line);color:var(--muted)}
.noteTop strong{flex:1;min-width:0;font:600 18px/24px var(--ui)}
.noteTop strong::first-letter{text-transform:uppercase}
.planner .noteFullscreen .message{font:400 18px/1.6 var(--ui);height:100%!important;max-height:none;overflow:auto;padding:0;border:0;background:none;resize:none}
[role=region].writing .journalSheet{box-sizing:border-box;padding:16px 0;max-width:680px;margin:auto}
[role=region].writing .journal{font:400 18px/1.6 var(--ui);padding:0}

/* Today and Tasks share the same title, gutter and task rows. */
[role=region]:is(.daily,.tasksMode):not(.writing) .homeBar{display:flex;align-items:center;gap:8px;height:auto;min-height:64px;padding:14px 4px 10px}
.homeTabs,.taskFilters{display:flex;align-items:center;gap:3px}
.homeTabs{margin-right:auto;margin-left:-8px}
.homeTabs button,.taskFilters button{display:flex;align-items:center;gap:6px;padding:0 10px;min-height:32px;font:500 14px/20px var(--ui);border-radius:9px;color:var(--muted)}
.homeTabs button[aria-pressed=true]{color:var(--ink);background:var(--hover);font-weight:600}
.homeTabs .glyph{display:none}
.taskFilters .glyph{width:16px;height:16px}
[role=region] .homeBar .homePlus{display:grid;place-items:center;width:36px;height:36px;flex:none;padding:0;border-radius:10px;background:var(--hover);color:var(--ink);order:3}
[role=region] .quickBar.homeBar:not(:has(.quickTask,.collectionEntry)) .quickMenu{margin:0;background:none}
[role=region] .homeBar .quickDate,.mobileTitle,.homeBar:before,
[role=region] .homeBar:not(.capturing)>:is(.quickTask,.collectionEntry),
[role=region] .homeBar.capturing>:is(.homeTabs,.homePlus,.mobileTitle){display:none}
[role=region] .homeBar.capturing>:is(.quickTask,.collectionEntry){flex:1;min-width:0;background:var(--tabs-bg);border-radius:10px}
[role=region] .homeBar :is(.pageTabs,.feedWeek){top:100%}
[role=region].daily:not(.writing) .currentDay .dayContent>.dock>.dayActions:not([hidden]){display:none}
[role=region].daily .currentDay .stamp{display:flex;align-items:center;gap:2px;margin:0 0 16px;padding:0}
[role=region].daily .stamp .dayName{flex:1;min-width:0}
[role=region].daily .stamp .dayName time,[role=region] :is(.taskListTitle,.mobileTitle){font:670 25px/34px var(--ui);letter-spacing:-.035em;color:var(--ink);white-space:normal}
[role=region].daily .stamp .relativeDay{display:none}
[role=region].daily .stamp .shortWeekday{font:450 17px/22px var(--ui)}
.daily .stamp .roundAction,.sectionHeading .roundAction{display:grid;place-items:center;flex:none;width:32px;height:34px;padding:0}
[role=region] .sectionHeading{display:flex;align-items:center;justify-content:space-between;gap:6px;font:640 17px/24px var(--ui);letter-spacing:-.025em;color:var(--ink);margin:22px 0 6px;padding:0}
[role=region] .sectionHeading:first-child{margin-top:0}
[role=region] .sectionHeading small,.daily .freeDate{color:var(--muted);font:400 14px/20px var(--ui);letter-spacing:0}
[role=region] .sectionHeading .roundAction{color:var(--muted);height:26px}
[role=region] .addDaily{display:flex;align-items:center;gap:10px;padding:7px 0;color:var(--muted);font:400 15px/22px var(--ui)}
.addDaily .glyph{width:18px;height:18px}
[role=region]:is(.daily,.tasksMode) .dayAgenda .feedTask{min-height:42px;padding-block:3px;box-sizing:border-box}
[role=region] .dayAgenda .appointment:not(.birthday):has(time):after{display:none}
[role=region] .dayAgenda .eventText:has(time){display:flex;align-items:center;gap:12px}
[role=region] .dayAgenda .eventText time{order:-1;margin:0;width:62px;box-sizing:border-box;padding-right:8px;font:400 15px/19px var(--ui);border-right:3px solid var(--event-color,var(--accent));font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
[role=region] .dayAgenda .eventText time .glyph,.appointment.birthday:after{display:none}
[role=region] .dayAgenda .birthday{background:color-mix(in srgb,var(--event-color,#bb4d72) 10%,var(--paper));border-radius:12px;padding:6px 12px;color:color-mix(in srgb,var(--event-color,#bb4d72) 35%,var(--ink))}
[role=region] .dayAgenda .birthday:before{display:none}
.birthday .cake{width:21px;height:21px;color:var(--event-color,#bb4d72)}
[role=region] .dayAgenda .birthday .eventText{display:flex;align-items:center;gap:8px;font:550 15px/22px var(--ui)}
.birthday .eventKind{margin-left:auto;font-size:13px}
[role=region].tasksMode article{padding:8px 0}
[role=region] .homeBar.capturing>.quickDate{display:flex;position:static;margin:0;padding:0;min-width:32px;width:32px;justify-content:center;font-size:0;gap:0;align-self:center}
[role=region] .homeBar.capturing .quickTask .compose{margin-right:0!important}
[role=region]:is(.daily,.tasksMode) .feedTask div.taskTitle:has(.taskMeta>.taskValue:only-child){display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline}
[role=region]:is(.daily,.tasksMode) .feedTask .taskTitle .editableTitle{min-width:0}
[role=region]:is(.daily,.tasksMode) .feedTask .taskMeta{margin-left:auto;flex:0 0 auto;max-width:100%}
[role=region] .dayAgenda .eventText:has(time){flex-wrap:wrap}
[role=region] .dayAgenda .eventText:has(time)>span{flex:1;min-width:100px}
[role=region] .dayAgenda .eventText time{width:auto;min-width:62px;max-width:100%}
.taskFilters{gap:6px;margin:15px 0 22px;flex-wrap:wrap}
.taskFilters button{border-radius:9px;background:var(--hover)}
.taskFilters span{opacity:.8;font-size:12px}
.taskFilters button[aria-pressed=true]{background:var(--ink);color:var(--paper)}
.taskGroup+.taskGroup{border-top:1px solid var(--line);padding-top:17px;margin-top:14px}
@media(max-width:700px){
  [role=region] .toast:not(:empty){bottom:calc(var(--bottom-nav,66px) + 12px)}
  [role=region].daily:has(.capturing) .currentDay .stamp{display:none}
  [role=region].daily:has(.capturing) .currentDay{margin-top:6px}
  [role=region] .homeTabs,.taskListTitle{display:none}
  .mobileTitle{display:block}

}

[role=region] .sectionHeading small{margin-left:auto}
[role=region] .toast:not(:empty){display:flex;align-items:center;gap:10px;max-width:min(360px,90vw);padding:5px 7px 5px 13px;background:var(--ink);color:var(--paper);box-shadow:none;border-radius:13px;font-size:14px}
[role=region] .toast button{color:inherit}
[role=region] .toast button:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
[role=region] .toast .undo{display:grid;place-items:center;width:34px;height:34px;padding:0}
[role=region] .homeProjects{width:34px;height:36px;display:grid;place-items:center;flex:none;padding:0}
[role=region] .inlineCapture{min-height:46px;margin:3px 0;scroll-margin-block:80px}
[role=region] .inlineCapture .addDaily{height:46px;width:100%;justify-content:start;gap:11px;border-radius:10px}
[role=region] .inlineCapture .addDaily:hover{background:none;color:var(--accent)}
[role=region] .inlineCapture.entering .addDaily,[role=region] .inlineCapture:not(.entering)>:not(.addDaily){display:none}
[role=region] .inlineCapture.entering>:is(.quickTask,.collectionEntry){display:flex;align-items:center;gap:2px;min-width:0;width:100%;min-height:46px;background:var(--tabs-bg);border:0;padding:6px 7px;margin:0;box-sizing:border-box;border-radius:11px}
[role=region] .inlineCapture .quickTask .compose{flex:1;min-width:0;margin:0;padding:0}
[role=region] .inlineCapture .quickTask .message{box-sizing:border-box;display:block;padding:5px 6px;font:400 16px/22px var(--ui);height:32px!important;min-height:32px;max-height:32px;white-space:pre;overflow:auto;scrollbar-width:none}
[role=region] .inlineCapture .phraseHints{white-space:pre}
[role=region] .inlineCapture .composerTools,[role=region] .inlineCapture .projectKinds{display:flex;align-items:center;margin:0;padding:0;gap:2px}
[role=region] .inlineCapture .roundAction{display:grid;place-items:center;padding:0;width:32px;height:32px}
[role=region] .inlineCapture .projectKinds [aria-pressed=true]{background:var(--paper)}
[role=region] .inlineCapture .quickTask:not(.showOptions) :is(.taskOptions,.roundAction.dismiss){display:none}
[role=region] .inlineCapture .quickTask.showOptions{flex-wrap:wrap}
[role=region] .inlineCapture .quickTask.showOptions .composerTools{width:100%}
[role=region] .inlineCapture .quickTask[data-kind=note]{flex-wrap:wrap}
[role=region] .inlineCapture .quickTask[data-kind=note] .compose{flex-basis:100%}
[role=region] .inlineCapture .quickTask[data-kind=note] .message{height:auto!important;max-height:30dvh;white-space:pre-wrap}
[role=region] .feedTask button:is(.sun,.moreDots){display:grid;place-items:center;width:30px;height:34px;padding:0;flex:none;color:var(--muted);border-radius:9px}
[role=region] .feedTask .moreDots .glyph{stroke-width:3.6}
[role=region] .feedTask .sun[aria-pressed=true]{color:var(--accent);background:var(--hover)}
[role=region] .jobGroup{font:550 14px/20px var(--ui);color:var(--muted);margin:16px 0 6px}
@media(max-width:700px){
 [role=region] .homeBar .homeProjects{margin-left:auto}
}

[role=region] .inlineCapture.entering .dock.quickTask{flex-direction:row;flex-wrap:nowrap;border-radius:11px}
[role=region] .inlineCapture.entering .dock.quickTask:is(.showOptions,[data-kind=note]){flex-wrap:wrap}
[role=region] .inlineCapture .quickTask .message{width:100%}
[role=region] .inlineCapture .quickTask .composerTools{flex:none}
[role=region] .inlineCapture .quickTask.showOptions .composerTools{flex-wrap:wrap}
[role=region] .feedTask .listProgress{display:flex;white-space:nowrap;max-width:100%;overflow:hidden;align-items:center}
[role=region] .listProgress .glyph{width:16px;height:16px}
[role=region] .feedTask div.taskTitle:has(.listProgress:only-child){display:flex;align-items:center;flex-wrap:wrap}
[role=region] .feedTask .taskMeta:has(.listProgress:only-child){margin-left:auto;max-width:100%;margin-top:0}
[role=region]:is(.daily,.tasksMode) .feedTask .openTask:not(.filled){display:none}
[role=region]:is(.daily,.tasksMode) .feedTask div.taskTitle:has(.listProgress:only-child){gap:2px 8px;align-items:baseline}
[role=region]:is(.daily,.tasksMode) .feedTask .editableTitle{flex:1 1 auto}
[role=region] .feedTask .taskMeta:has(.taskProject:only-child){margin-top:0}
[role=region] .feedTask .taskProject{max-width:100%}
[role=region] .feedTask .taskProject button.projectLink{text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
[role=region] .feedTask.waiting .taskTitle{color:var(--muted)}
[role=region] .subtasks{padding:0 0 10px 26px}
[role=region] :is(.substep,.subtasks form,.sideEntry,.sideHeading){display:flex;align-items:center;gap:8px;min-height:40px;margin:0}
[role=region] :is(.substep,.subtasks form,.sideEntry) input:not([type=checkbox]){flex:1;min-width:0;font:400 16px/22px var(--ui);border:0;background:none;padding:5px;color:var(--ink)}
[role=region] .substep input:checked+input{text-decoration:line-through;color:var(--muted)}
[role=region] .substep button{color:var(--muted);width:32px;height:32px;padding:6px}
[role=region] .substep .glyph{width:16px;height:16px}
[role=region] .aboutProject{min-height:32px;display:block;width:100%;font:400 15px/22px var(--ui);color:var(--muted);padding:3px 0}
[role=region] .projectTasks:empty{display:none}
.todayAlongside{display:none}
@media(min-width:1100px){
 :host([data-split]:not([data-event])) .planner:not(.writing) .todayAlongside{display:flex;position:fixed;right:var(--panel-gap);top:calc(var(--toolbar) + var(--panel-gap));bottom:var(--panel-gap);width:var(--today-width);box-sizing:border-box;background:var(--paper);padding:0 24px;scroll-padding-block:90px 135px;overflow:auto;overscroll-behavior:contain;border-radius:0 var(--panel-radius) var(--panel-radius) 0}
 .sideHeading h2{font:650 24px/30px var(--ui);margin:0}
 .sideHeading span{color:var(--muted);font-size:14px}
}

[role=region] .delegation{width:min(370px,94vw);box-sizing:border-box;padding:18px 20px;border:0;border-radius:18px;color:var(--ink);background:var(--paper);font:400 16px/22px var(--ui)}
.delegation::backdrop{background:#1115}

.delegation :is(select,input){display:block;min-width:0;width:100%;box-sizing:border-box;border:0;border-radius:9px;padding:8px;background:var(--hover);color:var(--ink);font:400 16px/22px var(--ui)}

.delegation small,.assignedRow small{min-width:0;color:var(--muted);font:400 13px/19px var(--ui);display:block}
.delegation .shareTask{display:block;background:var(--ink);color:var(--paper);width:100%;padding:10px;margin-top:16px}
[role=region] .assignedRow{display:flex;align-items:center;gap:10px;padding:9px 0}
.assignedRow input:checked+div{text-decoration:line-through}

/* Both panes scroll independently inside the same rounded outline. */
@media(min-width:701px){
 :host([data-split]:not([data-event],[data-writing]))::before{
   content:"";position:absolute;inset:0 calc(-1 * var(--today-width)) 0 0;pointer-events:none;
   border-radius:var(--panel-radius);box-shadow:0 0 0 1px light-dark(#15271c12,#ffffff16),0 5px 22px #17271d0e,0 2px 5px #17271d08;
 }
 :host([data-split]:not([data-writing])) .planner{border-radius:var(--panel-radius)}
}
@media(min-width:1100px){
 :host([data-project][data-split]:not([data-writing])) .planner{border-radius:var(--panel-radius) 0 0 var(--panel-radius)}
 :host([data-project][data-split]:not([data-event],[data-writing]))::after{
   content:"";position:absolute;inset:20px 0 20px auto;border-left:1px solid var(--line,light-dark(#17271d14,#ffffff20));pointer-events:none
 }
}
[role=region].projects .quickBar:has(.projectTitle){height:auto;min-height:56px;align-items:center;padding:10px 0 6px;gap:4px}
[role=region].projects .quickBar .pageTabs{top:100%;z-index:5}
[role=region].projects .quickBar .projectTitle{position:static;z-index:auto;grid-area:1/1/2/3;min-width:0;padding:0;margin:0;gap:3px;font:640 22px/29px var(--ui);letter-spacing:-.035em}
[role=region].projects .projectTitle .projectName{min-width:0;overflow-wrap:anywhere}
[role=region].projects .quickBar .quickMenu{background:none;color:var(--muted);align-self:center;margin:0}
[role=region].projects .projectOverview{position:relative}
[role=region].projects .projectOverview>.feedTask{min-height:36px;padding-block:0}
[role=region].projects .projectOverview .aboutProject{margin-bottom:7px}
[role=region].projects .projectOverview .inlineCapture{min-height:36px;margin:0}
[role=region].projects .projectOverview .addDaily{height:36px}
[role=region].projects section>.bookHead{border-top:1px solid var(--line);margin-top:12px;padding-top:8px}
[role=region].projects section>.bookHead .roundAction{width:32px;height:32px;border-radius:9px}
/* Keep the day action aligned with the header even when sibling tools are hidden. */
[role=region].projects .projectOverview .feedTask button.sun{order:2;width:32px;height:36px}
[role=region].projects .projectOverview .feedTask>div{gap:4px}
[role=region].projects .projectOverview .feedTask .openTask{margin-right:0}
@media(pointer:coarse){
 [role=region].projects .projectOverview .feedTask button.sun{height:40px;width:40px;margin-right:-4px}
 [role=region].projects .projectOverview .feedTask button.moreDots{width:40px;height:40px}
 [role=region].projects .projectOverview .addDaily{height:40px}
}
[role=region].projects section>.bookHead h2{margin-right:auto}
[role=region].projects .aboutProject{box-sizing:border-box;padding:3px 34px 3px 0;margin:0}
[role=region].projects .projectSettings summary{position:absolute;top:0;right:0;display:grid;place-items:center;width:32px;height:32px;margin:0;border-radius:8px}
[role=region].projects .projectSettings summary span{display:none}
[role=region].projects .projectSettings summary .glyph{margin:0}
[role=region].projects .projectSettings[open] summary,[role=region].projects .projectSettings summary:hover{background:var(--hover)}
[role=region].projects .projectOverview .projectTasks button{width:auto;gap:6px;font-size:14px;display:flex;align-items:center}
[role=region].projects .jobGroup{margin:22px 0 5px;font:550 14px/20px var(--ui)}
[role=region] .feedTask .moreDots{background:none}
[role=region] .feedTask button.sun[aria-pressed=true]{background:none}
@media(hover:hover) and (pointer:fine){
 [role=region] .feedTask:not(:hover,:focus-within) :is(button.moreDots,button.sun[aria-pressed=false],.writeProjectNote){opacity:0}
}
@media(hover:none), (pointer:coarse){
 [role=region] .feedTask .openTask:not(:has(.photo)){display:none}
 [role=region] .feedTask button:is(.sun,.moreDots){width:34px;height:38px}
}
@media(forced-colors:active){[role=region] input[type=checkbox]{appearance:auto}}
/* The footer stays in the planner scrollport, including in split view. */
[role=region].daily:not(.writing),[role=region].projects .todayAlongside:not([hidden]){flex-direction:column}
[role=region].daily:not(.writing){display:flex;padding-inline:clamp(16px,6cqw,24px)}
[role=region].daily:not(.writing)>main{flex:1 0 auto;width:100%;padding-block:0 calc(12px + var(--capture-height,0px));margin-block:0}
[role=region].daily:not(.writing) .quickBar.homeBar,[role=region] .sideBar{
 position:sticky;top:auto;bottom:0;order:20;flex:none;display:flex;align-items:center;gap:8px;
 width:100%;height:auto;min-height:50px;padding:6px 0 calc(6px + env(safe-area-inset-bottom));
 margin:0 auto;background:var(--paper);pointer-events:auto;border-top:1px solid var(--line);z-index:12
}
[role=region].daily .homeBar .pageTabs{inset:auto auto 100% 0}
[role=region].daily .homeBar .feedWeek{position:fixed;inset:calc(env(safe-area-inset-top) + 90px) 0 auto;margin:auto;width:min(360px,calc(100vw - 28px));padding:16px;border-radius:16px;max-height:calc(100dvh - 175px)}
:host([data-split]) [role=region].daily .homeBar .feedWeek{inset:calc(var(--toolbar) + var(--panel-gap) + 88px) calc(var(--panel-gap) + 16px) auto auto;width:calc(var(--planner-width) - 32px)}
[role=region] .feedWeek .strip button{height:39px;border-radius:10px}
[role=region] .feedWeek .strip button.active{background:var(--accent);color:var(--paper)}
.feedWeek .strip button.active.marked:after{background:currentColor}
.mobileCalendar{display:none}
[role=region].daily .homeBar .inlineCapture{display:none}
[role=region].daily .homeBar .inlineCapture.entering{display:block;position:absolute;bottom:100%;left:-6px;right:-6px;margin:0;padding:7px 0;background:var(--paper);max-height:52dvh;overflow:auto}
[role=region].daily .homeBar .inlineCapture .quickTask .compose{margin:0}
[role=region].daily .homeBar .inlineCapture .quickTask .composerTools{position:static}
[role=region].daily .quickBar.homeBar>button:not(.quickDate),[role=region] .sideBar>button{
 display:grid;place-items:center;flex:none;width:36px;height:36px;padding:0;margin:0;border-radius:10px;background:none;color:var(--muted)
}
[role=region].daily .quickBar.homeBar>button.homeProjects,[role=region] .sideBar>button.homeProjects{margin:0 auto 0 -7px;width:auto;padding:0 7px;font:540 16px/22px var(--ui);color:var(--ink)}
[role=region].daily .quickBar.homeBar>button.dailyNote{order:2}
[role=region].daily .quickBar.homeBar>button.homePlus,[role=region] .sideBar>button.homePlus{background:var(--accent);color:var(--paper)}
[role=region].daily .homeBar>button .glyph,[role=region] .sideBar .glyph{width:17px;height:17px}
[role=region].daily .homeBar>button.homePlus .glyph,[role=region] .sideBar .homePlus .glyph{width:20px;height:20px}
[role=region].daily .quickBar.homeBar>button:not(.homePlus):is(:hover,[aria-expanded=true]),[role=region] .sideBar>button:not(.homePlus):hover{background:var(--hover)}
[role=region].daily .toast:not(:empty){z-index:14;bottom:calc(85px + var(--capture-height,0px) + env(safe-area-inset-bottom))}
[role=region].daily:not(.writing) .currentDay .stamp,[role=region] .todayAlongside .stamp{
 display:flex;position:sticky;top:0;z-index:3;align-items:center;gap:4px;margin:0 -8px 6px 0;padding:20px 0 12px;min-height:0;background:var(--paper)
}
[role=region] :is(.currentDay,.todayAlongside) .stamp .dayName:has(.dayTitle){display:flex;flex:1;flex-direction:column;align-items:flex-start;gap:3px;margin:0;padding:0;background:none}
[role=region] .stamp .dayTitle{font:670 26px/32px var(--ui);letter-spacing:-.035em;color:var(--ink)}
[role=region] .stamp .dayName .dayTitle+time{display:flex;align-items:center;gap:5px;white-space:normal;color:var(--muted);font:400 14px/20px var(--ui);letter-spacing:0}
.dayTitle+time .glyph{width:15px;height:15px;order:1}
[role=region] :is(.currentDay,.todayAlongside) .stamp .roundAction{display:grid;place-items:center;width:36px;height:40px;flex:none;padding:0;color:var(--muted)}
[role=region] .dayAgenda>.agendaDivider{position:relative;margin:0;height:0}
[role=region] .dayAgenda>.agendaDivider.afterEvents{margin:16px 0 14px;border-top:1px solid var(--line)}
[role=region] .currentDay .stamp button.calendar{order:1}
[role=region] .currentDay .stamp button:is(.previousWeek,.nextWeek){order:2}
[role=region].daily{scroll-padding-block:90px calc(80px + var(--capture-height,0px) + env(safe-area-inset-bottom))}
[role=region].daily .currentDay .stamp .glyph.calendar{width:17px;height:17px}
[role=region] .currentDay .stamp .dayTitle+time{flex-wrap:wrap;gap:1px 4px}
[role=region]:is(.daily,.projects,.tasksMode) .dayAgenda .feedTask{min-height:34px;padding-block:0}
[role=region].daily .dayAgenda .appointment{min-height:36px}
[role=region] .dayAgenda .feedTask .editableTitle{flex:1 1 auto}
[role=region] .dayAgenda .substep input[type=checkbox]{width:17px;height:17px}
[role=region] .feedTask .taskProject button.projectLink:hover{color:var(--accent)}
[role=region] .subtasks{padding:0 0 8px 27px}
[role=region] .substep{gap:10px;min-height:34px}
[role=region] .subtasks form{min-height:34px}
@media(pointer:coarse){
 [role=region] :is(.substep,.subtasks form){min-height:38px}
}
[role=region] .substep input:not([type=checkbox]){padding-inline:0}
.projectShortcuts{padding:6px 0 12px;border-bottom:1px solid var(--line);margin-bottom:12px}
[role=region] .projectShortcuts button,.feedWeek .mobileCalendar{align-items:center;gap:10px;font:400 16px/22px var(--ui);padding:10px 0}
.projectShortcuts button{display:flex;width:100%}
.projectShortcuts .glyph,.mobileCalendar .glyph{width:18px;height:18px;color:var(--muted)}
@media(max-width:700px){
 .feedWeek .mobileCalendar{display:flex}
 [role=region].daily:not(.writing){padding-inline:clamp(16px,5vw,20px);padding-top:env(safe-area-inset-top)}
 [role=region].daily .quickBar.homeBar>button:not(.quickDate){min-width:44px;min-height:44px}
 [role=region].daily .quickBar.homeBar>button.homePlus{background-clip:content-box;padding:4px;box-sizing:border-box;border-radius:14px}
}
@media(min-width:1100px){
 .todayAlongside>.dayContent{flex:1 0 auto;padding-bottom:16px}
 .todayAlongside:has(.sideEntry:not([hidden]))>.dayContent{padding-bottom:70px}
 .sideBar .sideEntry{position:absolute;bottom:calc(100% + 7px);inset-inline:0;background:var(--tabs-bg);border-radius:12px;padding:4px 7px}
 .sideBar .sideEntry button{display:grid;place-items:center;width:34px;height:34px;color:var(--accent)}
 .todayAlongside .feedWeek:popover-open{position:fixed;inset:calc(var(--toolbar) + var(--panel-gap) + 88px) calc(var(--panel-gap) + 16px) auto auto;margin:0;width:calc(var(--planner-width) - 32px);max-height:calc(100dvh - var(--toolbar) - 126px);background:var(--paper);color:var(--ink);border:0;border-radius:16px;box-shadow:0 5px 24px #0002,0 0 0 1px var(--line);padding:16px}
}
${galleryStyles}
${flowStyles}
${cardStyles}
${projectStyles}
${planningStyles}
`;
