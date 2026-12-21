import { readYear } from "../../packages/private/document.js";
import { day, iso, weekDay } from "../../shared/dates.js";
import { schedule } from "../../shared/planning.js";
import {
  workspace,
  workspaceIndex,
  connect,
  removeItem,
} from "../../shared/workspace.js";

const year = (d) => Number(d.slice(0, 4));
const shift = (d, n) => iso(year(d), day(year(d), d) + n);
const monday = (d) => shift(d, 1 - weekDay(year(d), day(year(d), d)));
const localDate = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};

export async function openPlanner(store, lang) {
  const { locked, mine, doc } = await store.load();
  if (locked) throw Error("Locked");
  let calendar = doc;
  let previous = mine.planner;
  let model = workspace(structuredClone(previous));
  model.focus ??= {};
  model.notes ??= {};
  model.reflections ??= {};
  let historyDays = 14;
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
  function events(d) {
    const y = year(d);
    if (!cache.has(y)) cache.set(y, schedule(y, readYear(calendar, y).plans));
    return [...(cache.get(y).get(day(y, d)) || [])].sort((x, y) =>
      (x.p.time || "").localeCompare(y.p.time || ""),
    );
  }
  function appointments(parent, plans, date) {
    if (!plans.length) return;
    const list = add(parent, "div", null, "appointments");
    for (const { p, tentative } of plans) {
      const line = add(list, "label", null, "appointment");
      const key = date + ":" + p.id;
      const box = add(line, "input");
      box.type = "checkbox";
      box.checked = !!model.completedEvents?.[key];
      box.onchange = () => {
        model.completedEvents ??= {};
        if (box.checked) model.completedEvents[key] = true;
        else delete model.completedEvents[key];
        changed();
      };
      if (p.time)
        add(line, "time", [p.time, p.timeZone].filter(Boolean).join(" "));
      add(line, "span", (tentative ? "≈ " : "") + p.name);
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
  const dialog = add(root, "dialog"),
    header = add(dialog, "header"),
    body = add(dialog, "main");
  dialog.setAttribute("aria-label", t("Ежедневник", "Planner"));
  dialog.tabIndex = -1;
  const status = add(header, "output");
  status.setAttribute("aria-live", "polite");
  if (store.preview)
    add(header, "small", t("Локальный пример", "Local example"), "demo");
  let dirty = false,
    timeout,
    running,
    failed = false;
  const unload = (e) => {
    if (dirty || running || drafts.size) {
      e.preventDefault();
      e.returnValue = true;
    }
  };
  function changed() {
    dirty = true;

    clearTimeout(timeout);
    timeout = setTimeout(flush, 650);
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
            : t("Не сохранено.", "Not saved.");
        button(status, t("Повторить", "Retry"), flush);
        return false;
      } finally {
        running = null;
      }
    })();
    return running;
  }
  async function close() {
    if (
      drafts.size &&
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
    dialog.close();
    observer.disconnect();
    host.remove();
  }
  dialog.oncancel = (e) => {
    if (dialog.classList.contains("writing")) {
      e.preventDefault();
      body.querySelector('.expand[aria-expanded="true"]').click();
      return;
    }
    e.preventDefault();
    if (mode === "stream" && focusedDay) return leaveDay();
    close();
  };
  root.addEventListener("keydown", (e) => e.stopPropagation());
  let selected = localDate(),
    mode = "stream",
    drag;
  const title = add(header, "h1");
  let focusedDay = false;
  let feedOffset = 0;
  function leaveDay() {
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
    } else mode = "";
    selected = d;
    dialog.scrollTop = 0;
    render();
  }
  button(
    header,
    t("Раньше", "Earlier"),
    () => go(shift(selected, -7)),
    t("Предыдущая неделя", "Previous week"),
  );
  button(header, t("Сегодня", "Today"), () => go(localDate()));
  button(
    header,
    t("Позже", "Later"),
    () => go(shift(selected, 7)),
    t("Следующая неделя", "Next week"),
  );
  function readJournal(barParent, reader) {
    reader.className = "reader";
    const bar = add(barParent, "div", null, "readerBar");
    const search = add(bar, "input");
    search.type = "search";
    search.placeholder = t("Найти в дневнике", "Search journal");
    search.setAttribute("aria-label", search.placeholder);
    const filters = add(bar, "nav");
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
        button(
          pager,
          t("Раньше", "Earlier"),
          () => {
            anchor = shift(start, -1);
            draw();
          },
          t("Раньше", "Earlier"),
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
        button(
          pager,
          t("Позже", "Later"),
          () => {
            anchor = shift(end, 1);
            draw();
          },
          t("Позже", "Later"),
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
      if (!count)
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
  function refresh() {
    index = workspaceIndex([], model);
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
      if (schedule) schedule.after(dock);
      else agenda.prepend(dock);
    } else if (kind === "task") {
      agenda.insertBefore(dock, agenda.querySelector(".projectGroup"));
    } else if (kind === "note") card.append(dock);
    else agenda.after(dock);
    dock.dataset.kind = kind || "";
  }
  function parseTime(value) {
    const raw = value.trim();
    if (!raw) return "";
    const match = raw.match(/^(\d{1,2})(?:[:.]?(\d{2}))?$/);
    if (!match) return null;
    const [, hours, minutes = "00"] = match;
    if (Number(hours) > 23 || Number(minutes) > 59) return null;
    return hours.padStart(2, "0") + ":" + minutes;
  }
  function calendarEvent(source, dock, trigger) {
    const card = dock.closest(".dayContent");
    placeEditor(card, dock, "event");
    const draftKey = "event:" + source;
    const bar = dock.querySelector(".dayActions");
    bar.hidden = true;
    const form = add(dock, "form", null, "calendarEvent");
    form.setAttribute("aria-label", t("Событие", "Event"));
    const title = add(form, "input");
    title.placeholder = t("Название события", "Event name");
    title.setAttribute("aria-label", title.placeholder);
    title.required = true;
    title.maxLength = 60;
    const draft = drafts.get(draftKey) || {};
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
    if (!store.preview)
      add(
        form,
        "small",
        t(
          "Событие увидит вся семья",
          "Everyone in your family will see this event",
        ),
      );
    function cancel() {
      if (title.disabled) return;
      form.remove();
      placeEditor(card, dock);
      bar.hidden = false;
      trigger.focus({ preventScroll: true });
    }
    roundAction(actions, "dismiss", t("Отмена", "Cancel"), cancel);
    const save = roundAction(
      actions,
      "confirm",
      store.preview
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
        calendar = await store.addFamilyEvent(y, plan);
      } catch {
        for (const el of form.elements) el.disabled = false;
        error.textContent = t(
          "Не удалось добавить событие. Проверьте календарь.",
          "Could not add event. Check the calendar.",
        );
        return;
      }
      cache.clear();
      drafts.delete(draftKey);
      if (dock.isConnected) showSavedDay(target, "calendar");
      else if (mode === "stream" && !dialog.classList.contains("writing"))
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
  const drafts = new Map();
  function entry(parent, hint, submit, key = "newProject", editing = false) {
    const form = add(parent, "form"),
      input = add(form, "input");
    form.dataset.entry = key;
    input.value = drafts.get(key) || "";
    input.oninput = () => {
      if (input.value.trim() || editing) drafts.set(key, input.value);
      else drafts.delete(key);
    };
    input.placeholder = hint;
    input.setAttribute("aria-label", hint);
    input.autocomplete = "off";
    const submitButton = add(form, "button", "+");
    submitButton.title = t("Добавить", "Add");
    if (editing) {
      form.className = "inlineTask";
      submitButton.textContent = t("Готово", "Done");
      submitButton.title = submitButton.textContent;
      const cancel = button(form, "×", discard, t("Отмена", "Cancel"));
      cancel.setAttribute("aria-label", cancel.title);
      function discard() {
        drafts.delete(key);
        form.previousElementSibling.hidden = false;
        form.previousElementSibling.querySelector(".taskTitle").focus();
        form.remove();
      }
      input.placeholder = t("Название дела", "Task name");
      input.onkeydown = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          discard();
        }
      };
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      if (input.value.trim()) {
        drafts.delete(key);
        submit(input.value.trim());
        if (editing) return;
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
      if (drag) {
        rememberMove(drag, key);
        drag.slot = key;
        drag = null;
        refresh();
      }
    };
  }
  const later = t("На будущее", "Someday"),
    projects = t("Проекты", "Projects");
  const monthKey = (d) => "m" + d.slice(0, 7),
    weekKey = (d) => "w" + monday(d);
  function label(k) {
    if (!k) return t("Без даты", "Unscheduled");
    if (k === "later") return later;
    if (k.startsWith("m"))
      return dateText(k.slice(1) + "-01", { month: "long", year: "numeric" });
    if (k.startsWith("w"))
      return t("Неделя с ", "Week of ") + dateText(k.slice(1));
    return dateText(k);
  }
  const projectFor = (item) => index.related(item.id, "project")[0]?.item;
  const allProjects = () => model.items.filter((i) => i.type === "project");
  const toast = add(dialog, "div", null, "toast");
  let hideUndo;
  function rememberMove(item, slot) {
    const before = item.slot;
    if (before === slot) return;
    clearTimeout(hideUndo);
    toast.textContent = label(slot) + " ";
    if (/^[mw]/.test(slot))
      button(toast, t("Открыть дела", "View tasks"), () => {
        selected = slot.startsWith("m") ? slot.slice(1) + "-01" : slot.slice(1);
        mode = "later";
        toast.replaceChildren();
        render();
      });
    button(toast, t("Отменить", "Undo"), () => {
      toast.replaceChildren();
      if (item.slot === slot && model.items.includes(item)) {
        item.slot = before;
        refresh();
      }
    });
    hideUndo = setTimeout(() => toast.replaceChildren(), 5000);
  }
  function edit(task, anchor) {
    const menu = add(dialog, "dialog", null, "taskMenu");
    menu.setAttribute("aria-label", task.title);
    menu.tabIndex = -1;
    menu.onclose = () => menu.remove();
    const input = add(menu, "input");
    input.setAttribute("aria-label", t("Название дела", "Task name"));
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) apply(task.slot);
    };
    input.value = task.title;
    const select = add(menu, "select");
    add(select, "option", t("Без проекта", "No project")).value = "";
    for (const p of allProjects()) add(select, "option", p.title).value = p.id;
    select.setAttribute("aria-label", t("Проект", "Project"));
    select.value = projectFor(task)?.id || "";
    function apply(slot, repeat = false) {
      if (!input.value.trim()) return input.focus();
      const target = repeat
        ? { ...task, id: crypto.randomUUID(), done: false }
        : task;
      if (repeat) {
        delete target.completed;
        model.items.push(target);
      } else if (task.slot || select.value) rememberMove(task, slot);
      target.title = input.value.trim();
      target.slot = slot;
      model.links = model.links.filter(
        (l) => l.source !== target.id || l.kind !== "partOf",
      );
      if (select.value)
        model = connect(model, target.id, select.value, "partOf");
      else if (!slot) target.slot = "later";
      menu.close();
      refresh();
    }
    function position() {
      const r = anchor.getBoundingClientRect();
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
    function page() {
      menu.replaceChildren();
      menu.focus({ preventScroll: true });
    }
    function back() {
      button(menu, t("Назад", "Back"), quick).className = "separate";
      position();
    }
    function choice(key, name) {
      if (key !== task.slot) button(menu, name, () => apply(key));
    }
    function dates() {
      page();
      add(menu, "small", t("Перенести", "Move to"));
      const pick = add(menu, "input");
      pick.type = "date";
      pick.setAttribute("aria-label", t("Другая дата", "Other date"));
      pick.value = /^\d{4}-/.test(task.slot) ? task.slot : selected;
      button(menu, t("На выбранную дату", "Use date"), () => {
        if (pick.value) apply(pick.value);
      });
      choice(weekKey(selected), label(weekKey(selected)));
      choice(weekKey(shift(selected, 7)), label(weekKey(shift(selected, 7))));
      choice(monthKey(selected), label(monthKey(selected)));
      choice("later", later);
      if (select.value)
        choice("", t("Без даты в проекте", "Unscheduled in project"));
      back();
    }
    function rename() {
      page();
      add(menu, "small", t("Дело", "Task"));
      menu.append(input, select);
      button(menu, t("Сохранить", "Save"), () => apply(task.slot));
      button(menu, t("Отмена", "Cancel"), () => menu.close());
      position();
      input.focus();
      input.select();
    }
    function quick() {
      page();
      const today = localDate(),
        start = monday(today);
      const sat = shift(start, today >= shift(start, 5) ? 12 : 5);
      const mondayDate = shift(start, 7);
      add(menu, "small", t("Перенести", "Move to"));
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
      button(menu, t("Изменить…", "Edit…"), rename).className = "separate";
      button(menu, t("Повторить завтра", "Repeat tomorrow"), () =>
        apply(shift(today, 1), true),
      );
      if (task.slot === "later" && !projectFor(task) && !task.done)
        button(menu, t("Сделать проектом", "Turn into project"), () => {
          if (!input.value.trim()) return input.focus();
          task.type = "project";
          task.title = input.value.trim();
          delete task.slot;
          delete task.done;
          mode = task.id;
          menu.close();
          refresh();
        });
      button(menu, t("Удалить", "Delete"), () => {
        if (confirm(t("Удалить дело?", "Delete task?"))) {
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
  function row(parent, item, inProject = false) {
    const line = add(parent, "div", null, "task");
    line.draggable = true;
    line.ondragstart = (e) => {
      drag = item;
      e.dataTransfer.setData("text/plain", item.id);
    };
    line.ondragend = () => {
      drag = null;
      root.querySelectorAll(".over").forEach((x) => x.classList.remove("over"));
    };
    const check = add(line, "input");
    check.type = "checkbox";
    check.checked = !!item.done;
    check.setAttribute("aria-label", item.title);
    check.onchange = () => {
      item.done = check.checked;
      if (item.done) item.completed = localDate();
      else delete item.completed;
      refresh();
    };
    const name = add(line, "div");
    const editTitle = button(
      name,
      "",
      () => renameInline(true),
      t("Изменить дело", "Edit task"),
    );
    editTitle.className = "taskTitle";
    add(editTitle, item.done ? "s" : "span", item.title);
    if (!inProject && projectFor(item)) line.title = projectFor(item).title;
    if (inProject && item.slot && !item.done)
      button(
        name,
        item.slot === localDate() ? t("Сегодня", "Today") : label(item.slot),
        () => {
          const k = item.slot;
          if (k === "later") {
            mode = "later";
            render();
            return;
          }
          if (/^[mw]/.test(k)) {
            selected = k.startsWith("m") ? k.slice(1) + "-01" : k.slice(1);
            mode = "later";
            render();
          } else go(k);
        },
      );
    button(
      line,
      "⋯",
      (e) => edit(item, e.currentTarget),
      t("Изменить или перенести", "Edit or move"),
    );
    const draftKey = "rename:" + item.id;
    function renameInline(focusInput) {
      const form = entry(
        parent,
        t("Название дела", "Task name"),
        (title) => {
          item.title = title;
          refresh();
        },
        draftKey,
        true,
      );
      line.after(form);
      line.hidden = true;
      const input = form.querySelector("input");
      input.value = drafts.get(draftKey) ?? item.title;
      if (focusInput) input.focus();
    }
    if (drafts.has(draftKey)) renameInline(false);
  }
  function projectLabel(parent, project, title) {
    const link = button(
      parent,
      project.title,
      () => openProject(project),
      title,
    );
    link.className = "projectLink";
    link.dataset.project = project.id;
    if (mode !== "stream") glyph(link, "folder");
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
      if (p) projectLabel(container, p);
      group.sort((a, b) => Number(!!a.done) - Number(!!b.done));
      for (const item of group) row(container, item, !!project);
    }
  }
  function tasks(parent, key, project) {
    if (!project) drop(parent.closest(".currentDay") || parent, key);
    const items = project
      ? index.related(project.id, "task").map((r) => r.item)
      : model.items.filter((i) => i.type === "task" && i.slot === key);
    groupedTasks(parent, items, project);
    if (mode === "stream") return;
    entry(
      parent,
      key === "later"
        ? t("Летом съездить в отпуск…", "Go on holiday this summer…")
        : t("Добавить дело", "Add task"),
      (title) => {
        const id = crypto.randomUUID();
        model.items.push({ id, type: "task", title, slot: key, done: false });
        if (project) model = connect(model, id, project.id, "partOf");
        refresh();
      },
      project?.id || key,
    );
  }
  function focus(parent, key, hint) {
    field(parent, hint, model.focus[key], (value) => {
      model.focus[key] = value;
      if (key === selected) updateStrip(key);
    }).className = "focus";
  }
  function updateStrip(d) {
    const stamp = body.querySelector(`[data-date="${d}"]`);
    stamp?.classList.toggle(
      "marked",
      !!(
        model.focus[d]?.trim() ||
        model.notes[d]?.trim() ||
        events(d).length ||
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
      : t("О себе", "Reflections");
    glyph(dock.querySelector(".selfToggle"), showPersonal ? "book" : "person");
    if (showPersonal) {
      const area = dock.querySelector(".thought");
      area.style.height = "auto";
      area.style.height = area.scrollHeight + "px";
    }
    dock.querySelector(".message").dispatchEvent(new Event("input"));
  }
  function dayTitle(parent, d) {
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
      () => (focusedDay ? leaveDay() : go(d)),
      focusedDay
        ? t("Вся лента", "Show feed")
        : t("Только этот день", "Focus on this day"),
    );
    label.className = "dayName";
    label.setAttribute("aria-pressed", String(focusedDay));
    const date = add(label, "time");
    date.dateTime = d;
    add(date, "span", String(Number(d.slice(-2))), "dateNumber");
    add(
      date,
      "span",
      dateText(d, { month: "short" }).replace(/\.$/, ""),
      "dateMonth",
    );
    if (year(d) !== year(today)) add(date, "span", String(year(d)), "dateYear");
    const weekday = dateText(d, { weekday: "long" });
    const content = add(parent, "div", null, "dayContent");
    const name = button(content, "", () => label.click(), label.title);
    name.className = "dayHeading";
    add(name, "span", weekday[0].toLocaleUpperCase(lang) + weekday.slice(1));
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
    return content;
  }
  function composer(parent, date) {
    const key = "compose:" + date;
    const state = drafts.get(key) || {
      answers: [],
      text: "",
      guided: false,
    };
    const dock = add(parent, "div", null, "dock");
    dock.setAttribute("role", "group");
    dock.dataset.date = date;
    dock.setAttribute(
      "aria-label",
      dateText(date, { weekday: "long", day: "numeric", month: "long" }),
    );
    placeEditor(parent, dock, state.kind);
    if (date === selected) personal(dock, date);
    const actions = add(dock, "div", null, "dayActions");
    function action(icon, label, handler) {
      const control = button(actions, "", handler, label);
      control.setAttribute("aria-label", label);
      glyph(control, icon);
      return control;
    }
    const startNote = action("note", t("Текст", "Text"), () => start("note"));
    if (store.addFamilyEvent)
      action("calendar", t("Событие", "Event"), (e) =>
        calendarEvent(date, dock, e.currentTarget),
      );
    const startTask = action("plus", t("Задача", "Task"), () => start("task"));
    startTask.className = "addTask";
    function start(kind) {
      state.kind = kind;
      placeEditor(parent, dock, kind);
      paint();
      input.focus({ preventScroll: true });
      dock.scrollIntoView({ block: "nearest" });
    }
    function cancel() {
      const trigger = state.kind === "task" ? startTask : startNote;
      drafts.delete(key);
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
    const write = add(dock, "div", null, "compose");
    const thread = add(write, "div", null, "thread");
    thread.setAttribute("aria-live", "polite");
    const input = add(write, "textarea", null, "message");
    input.rows = 1;
    input.value = state.text;
    const tools = add(dock, "div", null, "composerTools");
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
    function addTask() {
      const title = input.value.trim();
      if (!title) return;
      model.items.push({
        id: crypto.randomUUID(),
        type: "task",
        title,
        slot: date,
        done: false,
      });
      finish();
    }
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
    const next = button(tools, t("Дальше", "Next"), advance);
    // Keep the input focused while clicking its tools in WebKit.
    tools.onmousedown = (e) => e.preventDefault();
    function paragraph() {
      return [...state.answers, input.value]
        .map((x) => x.trim())
        .filter(Boolean)
        .join("\n\n");
    }
    function sync() {
      state.text = input.value;
      if (paragraph()) drafts.set(key, state);
      else drafts.delete(key);
      const typing = !!input.value.trim();
      const personalOpen = dock.classList.contains("showSelf");
      const writing = !!state.kind;
      actions.hidden = personalOpen || writing;
      write.hidden = personalOpen || !writing;
      tools.hidden = !personalOpen && !writing;
      dock.classList.toggle("editing", writing);
      const extras = focusedDay && state.kind === "note" && !typing;
      reflect.hidden = !state.guided && !extras;
      self.hidden = !personalOpen && (!extras || state.guided);
      dismiss.hidden = state.guided;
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
        : state.kind === "task"
          ? t("Название задачи", "Task name")
          : t("Напишите текст", "Write a note");
      input.setAttribute("aria-label", input.placeholder);
      reflect.textContent = state.guided
        ? t("Свернуть", "Collapse")
        : t("Обдумать", "Reflect");
      reflect.setAttribute("aria-expanded", String(state.guided));
      if (!state.guided) glyph(reflect, "chat");
      save.title = state.guided
        ? t("В дневник", "Save to journal")
        : state.kind === "task"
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
    function finish() {
      drafts.delete(key);
      changed();
      showSavedDay(date, state.kind === "task" ? "plus" : "note");
    }
    function submit() {
      if (state.kind === "task") return addTask();
      const text = paragraph();
      if (!text) return;
      writeParts(date, [...noteParts(date), text]);
      finish();
    }
    input.addEventListener("fit", sync);
    input.oninput = sync;
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
        return;
      }
      if (e.key !== "Enter" || e.shiftKey) return;
      if (state.kind === "note" && !state.guided && !e.ctrlKey && !e.metaKey)
        return;
      e.preventDefault();
      if (!state.guided || e.ctrlKey || e.metaKey) submit();
      else if (state.answers.length < 2) advance();
    };
    paint();
    folds(dock, false);
  }
  function openProject(p) {
    mode = p.id;
    dialog.scrollTop = 0;
    render();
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

  function notebook(parent, p) {
    const head = add(parent, "div", null, "bookHead");
    add(head, "h2", t("Заметки", "Notes"));
    const findLabel = t("Найти в заметках", "Search notes");
    const find = button(
      head,
      "",
      () => {
        search.hidden = !search.hidden;
        find.setAttribute("aria-expanded", String(!search.hidden));
        if (search.hidden) {
          search.value = "";
          draw();
        } else search.focus();
      },
      findLabel,
    );
    glyph(find, "search");
    find.setAttribute("aria-label", findLabel);
    find.setAttribute("aria-expanded", "false");
    const create = button(head, t("Новая заметка", "New note"), () => {
      search.value = "";
      draw();
      edit({ date: localDate(), text: "" });
    });
    const search = add(parent, "input", null, "projectSearch");
    search.type = "search";
    search.hidden = true;
    search.placeholder = findLabel;
    search.setAttribute("aria-label", search.placeholder);
    const list = add(parent, "div", null, "projectNotes");
    function edit(note, block = add(list, "div")) {
      if (!note.text) list.prepend(block);
      block.replaceChildren();
      for (const control of list.querySelectorAll(".bookHead button"))
        control.disabled = true;
      find.disabled = true;
      create.disabled = true;
      search.disabled = true;
      const actions = add(block, "div", null, "bookHead");
      add(actions, "small", dateText(note.date));
      if (note.text)
        button(actions, t("Удалить", "Delete"), () => {
          if (!confirm(t("Удалить заметку?", "Delete note?"))) return;
          p.entries = p.entries.filter((n) => n !== note);
          changed();
          draw();
        });
      const done = button(actions, t("Готово", "Done"), () => {
        draw();
        create.focus({ preventScroll: true });
      });
      const area = field(
        block,
        t("Мысль, ссылка или конспект…", "Thought, link or lecture notes…"),
        note.text,
        (value) => {
          if (!value.trim()) return;
          note.text = value;
          p.entries ??= [];
          if (!p.entries.includes(note)) p.entries.unshift(note);
        },
      );
      area.className = "noteEditor";
      area.onkeydown = (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") done.click();
      };
      area.focus();
    }
    function draw() {
      find.disabled = false;
      create.disabled = false;
      search.disabled = false;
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
        .sort((a, b) => b.date.localeCompare(a.date));
      find.hidden = !notes.length && !search.value;
      if (find.hidden) search.hidden = true;
      const query = search.value.toLowerCase().trim();
      for (const note of notes) {
        if (!note.text.toLowerCase().includes(query)) continue;
        const block = add(list, "div");
        const actions = add(block, "div", null, "bookHead");
        add(
          actions,
          "small",
          dateText(note.date, {
            day: "numeric",
            month: "long",
            ...(year(note.date) !== year(localDate())
              ? { year: "numeric" }
              : {}),
          }),
        );
        if (note.journal)
          button(actions, t("Из дневника", "Journal"), () => go(note.date));
        else button(actions, t("Изменить", "Edit"), () => edit(note, block));
        const text = add(block, "div", null, "noteBody");
        noteText(text, note.text);
        if (
          !query &&
          (note.text.length > 450 || note.text.split("\n").length > 6)
        ) {
          text.classList.add("preview");
          const more = button(block, t("Читать целиком", "Read more"), () => {
            const clipped = text.classList.toggle("preview");
            more.textContent = clipped
              ? t("Читать целиком", "Read more")
              : t("Свернуть", "Collapse");
            if (clipped) block.scrollIntoView({ block: "nearest" });
          });
        }
      }
      if (query && !list.children.length)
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
      add(
        list,
        "small",
        t("Дни с отметками за 4 недели", "Days with activity over 4 weeks"),
      );
      for (const p of pinned) {
        const line = add(list, "div", null, "direction");
        const about = button(line, p.title, () => openProject(p));
        if (p.focusYears?.includes(year(today)))
          add(about, "span", String(year(today)), "annualTag");
        if (p.why) add(about, "small", p.why);
        const tasks = index
          .related(p.id, "task")
          .map((l) => l.item)
          .filter((i) => i.done && i.completed);
        const dates = new Set(tasks.map((i) => i.completed));
        const chart = add(line, "div", null, "spark");
        chart.setAttribute("role", "img");
        let count = 0;
        for (let n = -27; n <= 0; n++) {
          const date = shift(today, n);
          const marked = dates.has(date) || !!p.marks?.[date];
          if (marked) count++;
          const bar = add(chart, "i", null, marked ? "hit" : "");
          bar.title =
            dateText(date) +
            " · " +
            (marked
              ? t("Есть отметка", "Activity")
              : t("Нет отметки", "No record"));
        }
        chart.setAttribute(
          "aria-label",
          t("Дней с отметками из 28", "Days marked out of 28") + " · " + count,
        );
        const action = button(
          line,
          dates.has(today) || p.marks?.[today] ? "✓" : "＋",
          () => {
            p.marks ??= {};
            if (p.marks[today]) delete p.marks[today];
            else p.marks[today] = true;
            changed();
            draw();
            updateActivity();
          },
          dates.has(today)
            ? t("Сегодня выполнено дело", "Task completed today")
            : p.marks?.[today]
              ? t("Убрать отметку за сегодня", "Remove today's mark")
              : t("Отметить шаг сегодня", "Mark progress today"),
        );
        action.className = "logStep";
        action.disabled = dates.has(today);
        action.setAttribute(
          "aria-pressed",
          String(!!p.marks?.[today] || dates.has(today)),
        );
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
  function updateActivity() {
    for (const el of body.querySelectorAll("[data-activity]")) {
      const d = el.dataset.activity;
      const shown = new Set(
        [
          ...el.parentElement.querySelectorAll(".projectGroup .projectLink"),
        ].map((link) => link.dataset.project),
      );
      const active = allProjects().filter(
        (p) => p.marks?.[d] && !shown.has(p.id),
      );
      el.replaceChildren();
      for (const project of active)
        projectLabel(
          el,
          project,
          t("Отмечен шаг в проекте", "Project activity"),
        );
      el.hidden = !active.length;
    }
  }
  function reflection(parent, d) {
    const link = button(
      parent,
      "",
      () => {
        const dock = parent.closest(".dayContent").querySelector(".dock");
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
          const dock = body.querySelector(".currentDay .dock");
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
  function stream(parent, future) {
    const list = add(parent, "div", null, "timeline");
    const dates = Array.from({ length: future ? 1 : historyDays }, (_, i) =>
      shift(selected, (future ? 1 : -1) * (i + 1)),
    );
    function more() {
      historyDays += 30;
      render();
    }
    for (const d of dates) {
      const items = model.items.filter(
        (i) => i.type === "task" && i.slot === d,
      );
      const plans = events(d);
      if (
        d !== shift(selected, 1) &&
        !items.length &&
        !plans.length &&
        !model.notes[d]?.trim() &&
        !model.reflections[d]?.trim() &&
        !allProjects().some((p) => p.marks?.[d])
      )
        continue;

      const block = add(list, "div", null, "dayEntry");
      drop(block, d);
      const card = dayTitle(block, d);

      const agenda = add(card, "div", null, "dayAgenda");
      appointments(agenda, plans, d);
      groupedTasks(agenda, items);
      add(card, "small", null, "activity").dataset.activity = d;
      const parts = noteParts(d);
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
      reflection(add(card, "div", null, "dayText"), d);
      composer(card, d);
    }
    if (!future)
      button(
        list,
        t("Дни до ", "Before ") +
          dateText(dates.at(-1), {
            day: "numeric",
            month: "long",
            year: "numeric",
          }),
        more,
      ).className = "moreDays";
  }
  function render() {
    body.replaceChildren();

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
    const tabs = add(center, "nav");
    for (const [key, name] of [
      ["stream", t("Лента", "Feed")],
      ["", t("Неделя", "Week")],
      ["projects", projects],
      ["later", t("Дела", "Tasks")],
    ]) {
      const b = button(
        tabs,
        key === "stream" && mode === "stream" && focusedDay
          ? t("Вся лента", "Full feed")
          : name,
        () => {
          if (key === "stream") {
            if (mode === "stream" && focusedDay) return leaveDay();
            selected = localDate();

            historyDays = 14;
          }
          focusedDay = false;
          dialog.scrollTop = 0;
          mode = key;
          render();
        },
      );
      b.classList.toggle(
        "active",
        key === mode || (key === "projects" && !!index.get(mode)),
      );
    }
    button(tabs, t("Дневник", "Journal"), () => {
      dialog.scrollTop = 0;
      focusedDay = false;
      mode = "reader";
      render();
    }).className = mode === "reader" ? "active read" : "read";
    if (
      mode === "stream" ||
      mode === "projects" ||
      index.get(mode)?.type === "project"
    ) {
      ["stream", "calendar", "folder", "check", "book"].forEach((key, i) =>
        glyph(tabs.children[i], key),
      );
    }
    dialog.classList.toggle("reading", mode === "reader");
    const timeline = mode === "stream";
    dialog.classList.toggle("streaming", timeline);
    dialog.classList.toggle("oneDay", timeline && focusedDay);
    const projectPage =
      mode === "projects" || index.get(mode)?.type === "project";
    dialog.classList.toggle("projects", projectPage);
    dialog.classList.toggle("single", timeline || projectPage);
    if (timeline || projectPage) {
      tabs.append(exitButton);
    } else header.append(exitButton);

    if (mode === "reader") {
      left.hidden = true;
      title.textContent = t("Дневник", "Journal");
      readJournal(center, right);
      return;
    }
    if (timeline) {
      if (selected === localDate()) title.textContent = t("Мой день", "My day");
      if (!focusedDay) stream(right, true);
    } else if (mode === "later") {
      for (const key of [weekKey(selected), monthKey(selected), "later"]) {
        const group = add(center, "div", null, "period");
        add(group, "h2", label(key));
        tasks(group, key);
      }
    } else if (mode === "projects") {
      directionPanel(center);
      projectList(center);
    } else if (mode) {
      const p = index.get(mode);
      const heading = add(center, "h2", p.title, "projectTitle");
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
      heading.prepend(progress);
      button(
        heading,
        "⋯",
        () => {
          const title = prompt(
            t("Название проекта", "Project name"),
            p.title,
          )?.trim();
          if (title) {
            p.title = title;
            refresh();
          }
        },
        t("Переименовать", "Rename"),
      );

      field(
        center,
        t("Ради чего?", "What for?"),
        p.why,
        (value) => (p.why = value),
      ).className = "focus";
      const y = year(localDate());
      const pin = button(center, t("В фокусе на ", "Focus for ") + y, () => {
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
        center,
        p.id,
        t("Примерные сроки и планы…", "Rough dates and plans…"),
      );
      center.append(pin);
      add(center, "h2", t("Дела проекта", "Project tasks"), "projectTasks");
      tasks(center, "", p);
      notebook(center, p);
    } else {
      const days = add(center, "div", null, "strip");

      for (let i = 0; i < 7; i++) {
        const d = shift(start, i),
          b = button(days, "", () => go(d));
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
    left.hidden = Boolean(mode);
    if (projectPage) {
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
    appointments(agenda, events(selected), selected);
    tasks(agenda, selected);
    add(group, "small", null, "activity").dataset.activity = selected;
    updateActivity();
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
          folds(group.querySelector(".dock"), true);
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

      const note = model.items.find(
        (i) => i.type === "journal" && i.date === d,
      );
      if (i === parts.length - 1 && allProjects().length) {
        const links = add(journalHeader, "div", null, "linkMenu");
        links.popover = "auto";
        const names = note
          ? index.related(note.id, "project").map((r) => r.item.title)
          : [];
        const hint = t("Проекты дня", "Day projects");
        const link = button(
          editors,
          "",
          () => links.togglePopover(),
          [hint, ...names].join(" · "),
        );
        link.setAttribute("aria-label", hint);
        link.className = names.length ? "linked" : "";
        link.innerHTML =
          '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M10 13a5 5 0 0 0 7 .3l3-3a5 5 0 0 0-7-7L11 5M14 11a5 5 0 0 0-7-.3l-3 3a5 5 0 0 0 7 7l2-1.7"/></svg>';
        links.ontoggle = () => {
          if (links.matches(":popover-open")) {
            const rect = link.getBoundingClientRect();
            links.style.left =
              Math.max(8, rect.right - links.offsetWidth) + "px";
            links.style.top =
              Math.max(
                8,
                Math.min(rect.bottom + 4, innerHeight - links.offsetHeight - 8),
              ) + "px";
          }
        };
        add(links, "small", hint);
        const search = add(links, "input");
        search.placeholder = t("Найти проект", "Find project");
        search.oninput = () => {
          for (const b of links.querySelectorAll("button"))
            b.hidden = !b.textContent
              .toLowerCase()
              .includes(search.value.trim().toLowerCase());
        };
        for (const p of allProjects()) {
          const linked =
            note && index.related(note.id).some((r) => r.item.id === p.id);
          button(links, (linked ? "✓ " : "") + p.title, () => {
            const item = note || {
              id: crypto.randomUUID(),
              type: "journal",
              date: d,
            };
            if (!note) model.items.push(item);
            if (linked)
              model.links = model.links.filter(
                (l) => l.source !== item.id || l.target !== p.id,
              );
            else model = connect(model, item.id, p.id);
            refresh();
          });
        }
      }
    });
    if (timeline) {
      reflection(add(group, "div", null, "dayText"), selected);
      composer(group, selected);
      if (!focusedDay) stream(right, false);
      updateActivity();
    }
  }
  let width;
  const observer = new ResizeObserver(([entry]) =>
    requestAnimationFrame(() => {
      if (width !== entry.contentRect.width) {
        width = entry.contentRect.width;
        for (const area of body.querySelectorAll("textarea:not([hidden])"))
          area.dispatchEvent(new Event("fit"));
      }
    }),
  );
  observer.observe(body);
  document.body.append(host);
  dialog.showModal();
  dialog.focus();
  render();
  window.addEventListener("beforeunload", unload);
}
const icons = {
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
  confirm: "M5 12l5 5L19 7",
  dismiss: "M6 6l12 12M6 18L18 6",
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
*{box-sizing:border-box;min-width:0}
[hidden]{display:none!important}
dialog{--paper:light-dark(#fcfcf9,#202321);--ink:light-dark(#242825,#f4f5f7);--muted:light-dark(#6c726f,#a9aeba);--accent:light-dark(#236cba,#83baff);--line:light-dark(#e8e9ee,#383a41);--hover:light-dark(#eff0ed,#303238);--ui:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--ink);background:var(--paper);border:none;padding:0 4vw;width:100vw;height:100dvh;max-width:none;max-height:none;font:15px/1.45 var(--ui);overflow-wrap:anywhere}
.toast:not(:empty){position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:var(--hover);padding:6px 14px;border-radius:10px;box-shadow:0 3px 15px #0001;width:max-content;max-width:94vw}
header,nav,.task,form{display:flex;align-items:center;gap:6px}
header{padding:18px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}
output{order:1;margin-left:auto;font-size:12px}
header button:last-child{order:2;font-size:21px}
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
.taskMenu button:focus-visible{outline:1px solid var(--accent)}
.single>header{display:none}
.single>header:has(output:not(:empty)){display:block;min-height:0}
.single>header>*:not(output){display:none}
.single nav button:last-child{margin-left:auto;font-size:20px}

dialog dialog button{display:block;width:100%}
dialog dialog::backdrop{background:transparent}

header{max-width:1160px;margin:auto;gap:10px}
header h1{margin-right:12px;font-size:27px}
header button{padding:5px 10px}
header button:not(:last-child){border:1px solid var(--line)}
header button:last-child{font-size:20px;line-height:20px}
.demo{order:1;font-size:12px;color:var(--accent)}
aside>div+div,article>div:first-child,article>div:last-child{border-radius:0}
aside>div+div{padding-top:6px}
.currentDay{margin-bottom:20px}
article>details{margin:8px 0 16px}
.task{gap:10px;padding:4px 0;min-height:38px}
:is(.task,.appointment) input{appearance:none;flex:none;border-radius:5px;margin:0;border:1.5px solid light-dark(#afb6c0,#797e88);display:grid;place-items:center;padding:0}
:is(.task,.appointment) input:checked{background:var(--accent);border:0}
:is(.task,.appointment) input:checked:after{content:"";width:8px;height:4px;border:solid var(--paper);border-width:0 0 2px 2px;transform:translateY(-1px) rotate(-45deg)}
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
dialog dialog input,dialog dialog select{border-bottom:1px solid var(--line);margin-bottom:6px}
dialog dialog small{padding:8px 6px 4px}

dialog:focus{outline:0}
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
dialog.writing:not(.streaming) article>div,.streaming.writing .timeline,.streaming.writing .stamp,.streaming.writing .dayContent>:not(.expanded),.streaming.writing .dayText>:not(.journalSheet){display:none}
dialog.writing .rail,dialog.writing header{opacity:.65}
dialog.writing header button:last-child{pointer-events:auto}
dialog.writing article{grid-column:2}

dialog.writing .journal{height:calc(100dvh - 185px)!important;max-height:none;font-size:18px;line-height:1.75}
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

:host>dialog{scrollbar-gutter:stable both-edges}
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
.directionHead button,.moreDays,.saveQuote{font:14px system-ui}
.direction{margin:12px 0}
.direction>button:first-child{flex:1;padding:4px 0;color:var(--ink);font-weight:500}
.direction small{font-weight:400;margin-top:3px}
.spark{display:flex;align-items:end;gap:2px;width:35%;height:25px}
.spark i{height:4px;flex:1;background:var(--line);border-radius:3px}
.spark .hit{height:21px;background:var(--accent)}
.logStep{width:30px;height:30px;border:1px solid var(--line);border-radius:50%;padding:0;text-align:center}
.logStep[aria-pressed=true]{background:var(--hover)}
.personal{border-top:1px solid var(--line);margin-top:24px;padding:8px 0}
.thought{font:500 16px/1.5 var(--ui);color:var(--ink)}
.personal button{display:block;padding:8px 0;color:var(--ink);white-space:pre-wrap}
.personal button span,.excerpt span{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.personal small{margin-bottom:4px;color:var(--accent)}
.dayEntry{padding:16px 0}
.excerpt{font:16px/1.55 var(--ui);color:var(--ink);white-space:pre-wrap;padding:0;margin-top:8px}
.activity{color:var(--accent);padding:7px 0}
.moreDays{opacity:.85;padding:5px 0}
.timeline:last-child{padding-bottom:80px!important}
.streaming .currentDay{padding-bottom:12px}
@media(max-width:850px){
.single .rail section{position:static;max-height:none;overflow:visible}
.streaming nav button{padding-inline:4px;font-size:13px}
.single .rail section{display:contents}
.streaming nav{order:-2}
.streaming .directionHead{order:0}

header{min-height:54px}
header h1{font-size:18px}
header button:last-child{margin-left:auto}
header output:empty{display:none}
nav{gap:2px}
nav button{padding:7px 6px}
.readerBar{padding-top:0}
.readerBar nav{margin:4px 0}
dialog.writing .rail{display:none}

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
@media(max-width:520px){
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
.streaming:not(.writing) .dayAgenda{margin-top:8px}
.streaming:not(.writing) .dayText{margin-top:10px;padding-inline:14px}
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
.single .rail nav button,.projectLink,.composerTools button,.composerTools small{display:flex;align-items:center;gap:7px;font-weight:500;color:var(--muted)}
.single .rail nav button{padding:7px 11px;white-space:nowrap}
.single .rail nav .active{color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent)}
.single .rail nav button:last-child{font:20px/1 var(--ui);padding:6px 10px}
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
.streaming .dayContent .projectGroup{background:none;margin:10px 0 0;padding:0}
.streaming .dayContent .projectGroup:first-child{margin-top:3px}

.streaming .dayContent .projectLink{color:var(--muted);background:none;padding:3px 0;font:600 15px/1.4 var(--ui);margin:0;text-align:left}
.streaming .dayContent .projectLink:hover{color:var(--accent)}
.streaming .dayContent .projectGroup .projectLink{margin-left:25px}
.appointment{display:flex;align-items:center;gap:8px;min-height:34px;cursor:pointer}
.appointment time{color:var(--muted);max-width:34%;flex:none;font-variant-numeric:tabular-nums}
.appointment input:checked~*{opacity:.6;text-decoration:line-through}


.task,.appointment{position:relative;isolation:isolate;gap:8px;transition:background-color .14s}
.task:before,.appointment:before{content:"";position:absolute;inset:1px -10px;border-radius:8px;z-index:-1;pointer-events:none}
:is(.task,.appointment) input[type=checkbox]{width:17px;height:17px}
.streaming .task{min-height:34px;padding:0}
.streaming .task>button{padding:3px 6px}
.task div .taskTitle{display:block;width:100%;font:inherit;color:inherit;opacity:1;padding:3px 0}
.task>button{width:32px;text-align:center;color:var(--muted);flex:none}
.inlineTask{display:flex;gap:4px;margin:4px 0;padding:4px 6px 4px 12px;border-radius:10px;background:var(--hover)}
.inlineTask:focus-within{box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 22%,transparent)}
.inlineTask button{order:1;padding:6px 8px;font-size:14px;font-weight:500}
.inlineTask button:last-child{font-size:20px;line-height:1;color:var(--muted)}
.inlineTask input{font-size:16px;outline:none}
.streaming .moreDays{padding:6px 0;color:var(--muted)}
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
.dayActions button{display:grid;place-items:center;width:32px;height:32px;padding:0;color:var(--ink);border-radius:50%}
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
.composerTools button{font-size:14px;padding:7px 10px;border-radius:16px}
.composerTools small{margin-right:auto;padding:0 6px;font-size:13px}

.compose .message{padding-inline:4px}
.dock.showSelf .composerTools{justify-content:flex-end}
.dock.showSelf .selfToggle{display:flex!important}
.dock.guided .composerTools button{white-space:nowrap}
.dock.showSelf .composerTools button:not(.selfToggle){display:none}
.dock .personal{max-height:38dvh;overflow:auto;border:0;margin:0;padding:0 6px}
.dock .personal h2{margin-top:4px;font-size:18px}
.streaming .toast{position:fixed;z-index:6;bottom:max(16px,env(safe-area-inset-bottom))}
@media(max-width:700px){
.single main{padding-inline:8px}
.streaming{--inset:12px}
.single .rail nav{gap:0;justify-content:space-between;margin:0 -8px}
.streaming:not(.writing) :is(.currentDay,.dayEntry){grid-template-columns:44px minmax(0,1fr);gap:10px;padding:14px 14px 14px 8px;border-radius:15px;margin-bottom:12px}
.stamp .dateNumber{font-size:24px}
.dayHeading{font-size:18px}
.dayHeading .relativeDay{font-size:13px}
@media(max-width:370px){.dayHeading{gap:3px;font-size:17px}}
.streaming:not(.writing) .dayText{padding-inline:10px}
.single .rail nav .glyph,.composerTools .glyph{display:none}
.single .rail nav button{font-size:13px;padding:8px 5px}
.single .rail nav button:last-child{margin-left:0;padding:5px}


.streaming .task,.streaming .appointment{min-height:37px}
.dock.editing,.dock.showSelf{padding-inline:6px}
.composerTools{gap:6px;justify-content:space-between;flex-wrap:wrap}
.composerTools button,.composerTools .record{font-size:14px;padding:8px}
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
.projects .task>div button:not(.taskTitle){font-size:13px;color:var(--muted)}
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
.noteEditor{min-height:120px}
.noteBody a{color:var(--accent);text-underline-offset:3px}
.noteBody.preview{display:-webkit-box;-webkit-line-clamp:6;-webkit-box-orient:vertical;overflow:hidden}
.projectList button{display:flex;align-items:center;gap:10px;width:100%;color:var(--ink);padding:8px 0}
.direction>button:first-child{font-size:16px;font-weight:600}
.direction small{font-size:14px}
@media(max-width:700px){
.single .rail nav button{font-weight:450}
.single .rail nav .active{font-weight:600}
.composerTools{gap:2px}
.composerTools button{padding:8px 5px}
@media(max-width:450px){
}
}

@media(max-width:510px){



.oneDay.single .rail nav button{padding-inline:3px}
}
.projectGroup{margin:10px 0;padding:8px var(--inset,12px);border-radius:12px;background:var(--hover)}
.projectGroup .task:before{inset:1px -6px}
.projectGroup .task:is(:hover,:focus-within):before,.projectGroup .inlineTask{background:var(--paper)}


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
@media(max-width:360px){.eventActions{gap:6px}.eventClock{padding-inline:6px}}
.dock .roundAction{display:grid;place-items:center;flex:none;width:32px;height:32px;padding:0;border-radius:50%;color:var(--muted)}
.dock .roundAction:hover{background:var(--hover)}
.dock .roundAction.confirm{color:var(--sheet);background:var(--ink)}
.dock .roundAction.confirm:disabled{background:var(--line);color:var(--muted);cursor:default;opacity:1}
.dock .roundAction .glyph{display:block;width:19px;height:19px;stroke-width:2}
.dock .roundAction{order:1}
.calendarEvent [role=alert]:empty{display:none}
@media(max-width:540px){

}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}

`;
