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
  let previous = mine.planner;
  let model = workspace(structuredClone(previous));
  model.focus ??= {};
  model.notes ??= {};
  let index = workspaceIndex([], model);
  const ru = lang === "ru",
    t = (r, e) => (ru ? r : e);
  const dateText = (d, opts = { day: "numeric", month: "long" }) =>
    new Date(d + "T12:00").toLocaleDateString(lang, opts);
  const cache = new Map();
  function events(d) {
    const y = year(d);
    if (!cache.has(y)) cache.set(y, schedule(y, readYear(doc, y).plans));
    return (cache.get(y).get(day(y, d)) || []).map(({ p, tentative }) =>
      [tentative ? "≈" : "", p.time, p.timeZone, p.name]
        .filter(Boolean)
        .join(" "),
    );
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
    if (title) b.title = title;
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
        return;
      }
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    };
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
    if (dirty || running) {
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
    clearInterval(clock);
    window.removeEventListener("beforeunload", unload);
    dialog.close();
    host.remove();
  }
  dialog.oncancel = (e) => {
    if (dialog.classList.contains("writing")) {
      e.preventDefault();
      body.querySelector(".expand").click();
      return;
    }
    e.preventDefault();
    close();
  };
  root.addEventListener("keydown", (e) => e.stopPropagation());
  let selected = localDate(),
    mode = "",
    drag,
    evening;
  const title = add(header, "h1");
  function go(d) {
    selected = d;
    mode = "";
    render();
  }
  button(
    header,
    "‹",
    () => go(shift(selected, -7)),
    t("Предыдущая неделя", "Previous week"),
  );
  button(header, t("Сегодня", "Today"), () => go(localDate()));
  button(
    header,
    "›",
    () => go(shift(selected, 7)),
    t("Следующая неделя", "Next week"),
  );
  button(header, t("Читать дневник", "Read journal"), () =>
    readJournal(),
  ).className = "read";
  let resumeReader;
  function readJournal(position) {
    const reader = add(dialog, "dialog", null, "reader");
    reader.setAttribute("aria-label", t("Дневник", "Journal"));
    reader.onclose = () => reader.remove();
    const bar = add(reader, "div", null, "readerBar");
    button(bar, t("‹ К планам", "‹ Planner"), () => reader.close());
    add(bar, "h1", t("Дневник", "Journal"));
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
    let range = position?.range || "all",
      anchor = position?.anchor || selected;
    search.value = position?.query || "";
    const buttons = ranges.map(([id, name]) =>
      button(filters, name, () => {
        range = id;
        draw();
      }),
    );
    const pager = add(bar, "div", null, "pager");
    const feed = add(reader, "div", null, "feed");
    const entries = Object.keys(model.notes)
      .filter((d) => model.notes[d]?.trim())
      .sort()
      .reverse();
    function draw() {
      reader.scrollTop = 0;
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
          "‹",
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
          "›",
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
            resumeReader = {
              range,
              anchor,
              query: search.value,
              scroll: reader.scrollTop,
            };
            reader.close();
            go(d);
            body.querySelector(".expand").click();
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
    reader.showModal();
    bar.querySelector("button").focus();
    reader.scrollTop = position?.scroll || 0;
  }
  button(header, "×", close, t("Закрыть", "Close"));
  function refresh() {
    index = workspaceIndex([], model);
    changed();
    render();
  }
  const drafts = new Map();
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
    add(form, "button", "+").title = t("Добавить", "Add");
    form.onsubmit = (e) => {
      e.preventDefault();
      if (input.value.trim()) {
        drafts.delete(key);
        submit(input.value.trim());
        const next = [...body.querySelectorAll("form")].find(
          (f) => f.dataset.entry === key,
        );
        if (next) next.querySelector("input").focus();
        else if (key === "newProject")
          body.querySelector("section form input")?.focus();
      } else input.focus();
    };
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
    const menu = add(dialog, "dialog");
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
      if (repeat) model.items.push(target);
      else if (task.slot || select.value) rememberMove(task, slot);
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
    button(menu, t("Готово", "Save"), () => apply(task.slot));
    const today = localDate(),
      start = monday(today);
    const slots = new Set();
    function choice(k, name) {
      if (slots.has(k) || k === task.slot) return;
      slots.add(k);
      button(menu, name, () => apply(k));
    }
    add(menu, "small", t("Перенести", "Move to"));
    choice(today, t("Сегодня", "Today"));
    choice(shift(today, 1), t("Завтра", "Tomorrow"));
    const sat = shift(start, today >= shift(start, 5) ? 12 : 5);
    choice(sat, t("Суббота · ", "Saturday · ") + dateText(sat));
    choice(
      shift(start, 7),
      t("Понедельник · ", "Monday · ") + dateText(shift(start, 7)),
    );
    choice(weekKey(selected), label(weekKey(selected)));
    choice(weekKey(shift(selected, 7)), label(weekKey(shift(selected, 7))));
    choice(monthKey(selected), label(monthKey(selected)));
    choice("later", later);
    if (select.value)
      choice("", t("Оставить в проекте без даты", "Unscheduled in project"));
    const pick = add(menu, "input");
    pick.type = "date";
    pick.setAttribute("aria-label", t("Другая дата", "Other date"));
    pick.onchange = () => {
      if (pick.value) apply(pick.value);
    };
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
    button(menu, t("Отмена", "Cancel"), () => menu.close());
    menu.showModal();
    const r = anchor.getBoundingClientRect();
    menu.style.left =
      Math.max(
        8,
        Math.min(innerWidth - menu.offsetWidth - 8, r.right - menu.offsetWidth),
      ) + "px";
    menu.style.top =
      Math.max(8, Math.min(innerHeight - menu.offsetHeight - 8, r.bottom)) +
      "px";
    menu.onclick = (e) => {
      if (e.target === menu && !menu.matches(":hover")) menu.close();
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
      refresh();
    };
    const name = add(line, "div");
    add(name, item.done ? "s" : "span", item.title);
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
      "→",
      (e) => edit(item, e.currentTarget),
      t("Изменить или перенести", "Edit or move"),
    );
  }
  function tasks(parent, key, project) {
    if (!project) drop(parent, key);
    const items = project
      ? index.related(project.id, "task").map((r) => r.item)
      : model.items.filter((i) => i.type === "task" && i.slot === key);
    const groups = new Map([[undefined, []]]);
    for (const item of items.filter((i) => !i.done)) {
      const p = project ? null : projectFor(item);
      if (!groups.has(p)) groups.set(p, []);
      groups.get(p).push(item);
    }
    for (const [p, group] of groups) {
      if (p)
        button(parent, p.title, () => {
          mode = p.id;
          render();
        }).className = "projectLink";
      for (const item of group) row(parent, item, !!project);
    }
    for (const item of items.filter((i) => i.done))
      row(parent, item, !!project);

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
      if (key === selected || key === shift(selected, 1)) updateStrip(key);
    }).className = "focus";
  }
  function updateStrip(d) {
    const text = body.querySelector(`[data-summary="${d}"]`);
    if (text) {
      text.textContent = model.focus[d] || "";
      text.closest("button").hidden =
        !text.textContent.trim() && !text.nextElementSibling;
    }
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
      ["", t("Неделя", "Week")],
      ["projects", projects],
      ["later", t("Дела", "Tasks")],
    ]) {
      const b = button(tabs, name, () => {
        mode = key;
        render();
      });
      b.classList.toggle(
        "active",
        key === mode || (key === "projects" && !!index.get(mode)),
      );
    }
    button(tabs, t("Дневник", "Journal"), () => readJournal()).className =
      "mobileRead";
    if (mode === "later") {
      for (const key of [weekKey(selected), monthKey(selected), "later"]) {
        const group = add(center, "div", null, "period");
        add(group, "h2", label(key));
        tasks(group, key);
      }
    } else if (mode === "projects") {
      const search = add(center, "input");
      search.placeholder = t("Найти проект", "Find project");
      const list = add(center, "div");
      function filter() {
        list.replaceChildren();
        for (const p of allProjects().filter((p) =>
          p.title.toLowerCase().includes(search.value.toLowerCase()),
        ))
          button(list, p.title, () => {
            mode = p.id;
            render();
          });
      }
      search.oninput = filter;
      filter();
      entry(center, t("Новый проект", "New project"), (title) => {
        mode = crypto.randomUUID();
        model.items.push({ id: mode, type: "project", title });
        refresh();
      });
    } else if (mode) {
      const p = index.get(mode);
      const heading = add(center, "h2", p.title);
      button(
        heading,
        "✎",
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

      focus(center, p.id, t("Заметка", "Note"));
      tasks(center, "", p);
      for (const { item } of index
        .related(p.id, "journal")
        .sort((a, b) => b.item.date.localeCompare(a.item.date))) {
        button(
          center,
          dateText(item.date) +
            " · " +
            (model.notes[item.date] || "").slice(0, 110),
          () => go(item.date),
        );
      }
    } else {
      const days = add(center, "div", null, "strip");
      const agenda = add(center, "div", null, "agenda");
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
        const pending = model.items.filter(
          (i) => i.type === "task" && i.slot === d && !i.done,
        );
        const plans = events(d);
        const hasText = !!model.focus[d]?.trim();
        b.classList.toggle(
          "marked",
          !!(
            plans.length ||
            pending.length ||
            hasText ||
            model.notes[d]?.trim()
          ),
        );
        if (d === selected) continue;
        const line = button(agenda, "", () => go(d));
        drop(line, d);
        add(line, "strong", dateText(d, { weekday: "short", day: "numeric" }));
        const summary = add(line, "div");
        line.hidden = !(plans.length || pending.length || hasText);
        add(summary, "span", model.focus[d] || "").dataset.summary = d;
        for (const text of plans) add(summary, "small", text);
        for (const item of pending.slice(0, 2))
          add(summary, "small", "○ " + item.title);
        if (pending.length > 2)
          add(summary, "small", "+" + (pending.length - 2));
      }
    }
    if (mode) left.hidden = true;
    const group = add(right, "div");
    add(
      group,
      "h2",
      dateText(selected, { weekday: "long", day: "numeric", month: "long" }),
    );
    focus(group, selected, t("Главное на день", "Main focus"));
    for (const text of events(selected)) add(group, "p", text);
    tasks(group, selected);
    const journalHeader = add(
      right,
      "h2",
      t("Дневник", "Journal"),
      "journalTitle",
    );
    const d = selected;
    const editors = add(journalHeader, "span", null, "editors");
    const journal = field(
      right,
      t("Что хочется запомнить?", "What would you like to remember?"),
      model.notes[d],
      (value) => {
        model.notes[d] = value;
        updateStrip(d);
      },
    );
    journal.className = "journal";
    if (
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
    let pageOffset = 0;
    const expand = button(editors, "", () => {
      const fraction =
        journal.scrollTop /
        Math.max(1, journal.scrollHeight - journal.clientHeight);
      if (!dialog.classList.contains("writing")) pageOffset = dialog.scrollTop;
      const wide = dialog.classList.toggle("writing");
      updateSize();
      journal.focus({ preventScroll: true });
      dialog.scrollTop = wide ? 0 : pageOffset;
      if (!wide && resumeReader) {
        const state = resumeReader;
        resumeReader = null;
        readJournal(state);
      }
      journal.scrollTop =
        fraction * (journal.scrollHeight - journal.clientHeight);
    });
    function updateSize() {
      const wide = dialog.classList.contains("writing");
      expand.className = "expand";
      expand.textContent = wide ? "↙" : "↗";
      expand.title = wide
        ? resumeReader
          ? t("К дневнику", "Back to journal")
          : t("Вернуться к неделе", "Back to week")
        : t("Развернуть дневник", "Expand journal");
      expand.setAttribute("aria-label", expand.title);
      journalHeader.firstChild.textContent = wide
        ? dateText(d, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })
        : t("Дневник", "Journal");
    }
    updateSize();

    const note = model.items.find((i) => i.type === "journal" && i.date === d);
    if (allProjects().length) {
      const links = add(journalHeader, "div", null, "linkMenu");
      links.popover = "auto";
      const names = note
        ? index.related(note.id, "project").map((r) => r.item.title)
        : [];
      const hint = t("Проекты записи", "Journal projects");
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
          links.style.left = Math.max(8, rect.right - links.offsetWidth) + "px";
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
    evening = add(right, "div");
    evening.hidden = d !== localDate() || new Date().getHours() < 18;
    add(evening, "h2", t("Завтра", "Tomorrow"));
    focus(evening, shift(d, 1), t("С чего начну?", "Where to start?"));
  }
  const clock = setInterval(() => {
    const hidden = selected !== localDate() || new Date().getHours() < 18;
    if (hidden !== evening.hidden) {
      evening.hidden = hidden;
      const el = evening.querySelector("textarea");
      el.style.height = el.scrollHeight + "px";
    }
  }, 30000);
  document.body.append(host);
  dialog.showModal();
  dialog.focus();
  render();
  window.addEventListener("beforeunload", unload);
}
const styles = `
*{box-sizing:border-box;min-width:0}
[hidden]{display:none!important}
dialog{--ink:light-dark(#24342e,#e4ede6);--green:light-dark(#24755c,#9fdbbf);--line:light-dark(#e2e5dd,#414641);--hover:light-dark(#e6efe8,#2f463b);color:var(--ink);background:light-dark(#fcfcf9,#202321);border:none;padding:0 4vw;width:100vw;height:100dvh;max-width:none;max-height:none;font:15px/1.45 -apple-system,BlinkMacSystemFont,Arial,sans-serif;overflow-wrap:anywhere}
.toast:not(:empty){position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:var(--hover);padding:6px 14px;border-radius:10px;box-shadow:0 3px 15px #0001;width:max-content;max-width:94vw}
header,nav,.task,form{display:flex;align-items:center;gap:6px}
header{padding:18px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}
output{order:1;margin-left:auto;font-size:12px}
header button:last-child{order:2;font-size:21px}
h1,h2{font:normal 23px Georgia,serif;margin:0}
h2:first-letter{ text-transform:uppercase }
h2{font-size:21px;margin:12px 0}
main{display:grid;grid-template-columns:42% 58%;max-width:1160px;margin:auto}
aside,section,article{padding:20px 2vw}
aside{padding-left:0}article{padding-right:0}
aside>div,article>div{padding-bottom:18px;border-radius:10px}
section{border-inline:1px solid var(--line)}
button,input,textarea,select{border:0;background:none;color:inherit;font:inherit;text-align:left;padding:6px}
button,summary{cursor:pointer;color:var(--green);border-radius:9px;overflow-wrap:anywhere}
button:hover,.active,.over{background:var(--hover)}
nav{flex-wrap:wrap;margin:4px 0 12px}
nav button,small,summary,.task div button{font-size:14px}
input:not([type=checkbox]),textarea,select{width:100%}
textarea{resize:none;display:block;min-height:40px;padding:4px 0;line-height:1.5;field-sizing:content}
.focus{font:italic 17px/1.5 Georgia;color:var(--green);margin-bottom:10px}
.journal{margin-bottom:20px;min-height:135px;max-height:36dvh;overflow:auto;font:17px/1.6 Georgia}
.task{min-height:35px;cursor:grab}
.task div,form input{flex:1}
.task div button,small{display:block;padding:0;opacity:.8}
.task>button,form button{font-size:18px}
input[type=checkbox]{width:16px;height:16px;accent-color:var(--green);flex:none;cursor:pointer}
s{opacity:.6}
p{padding-left:10px;border-left:2px solid #dc9c65}
strong{font-weight:500;color:var(--green);flex:none}
section>div>button,section>button{display:block}
dialog dialog{position:fixed;margin:0;width:min(310px,94vw);height:auto;max-height:90dvh;border:1px solid var(--line);border-radius:14px;box-shadow:0 6px 32px #0002;padding:14px}
dialog dialog button{display:block;width:100%}
dialog dialog::backdrop{background:transparent}

header{max-width:1160px;margin:auto;gap:10px}
header h1{margin-right:12px;font-size:27px}
header button{padding:5px 10px}
header button:not(:last-child){border:1px solid var(--line)}
header button[title]{font-size:20px;line-height:20px}
.demo{order:1;font-size:12px;color:var(--green)}
aside>div+div,article>div:first-child,article>div:last-child{border-radius:0}
aside>div+div,article>div:last-child{border-top:1px solid var(--line);padding-top:9px}
article>div:first-child{border-bottom:1px solid var(--line);margin-bottom:20px}
article>details{margin:8px 0 16px}
.task{gap:10px;padding:4px 0;min-height:38px}
.task input{appearance:none;flex:none;border-radius:50%;margin:0;border:1.4px solid #94a59a;display:grid;place-items:center;padding:0}
.task input:checked{background:var(--green);border:0}
.task input:checked:after{content:"✓";font-size:12px;color:light-dark(white,#183928)}
.task>button{opacity:.7}
.task>button:hover{opacity:1}
form button{order:-1;padding:4px 2px}
form input{padding-left:0}
form:focus-within{box-shadow:0 1px var(--green)}
textarea:focus,form input:focus{outline:none}
textarea:focus{box-shadow:0 1px var(--green)}
.past{margin-top:8px;opacity:.8}
summary{padding:4px 0}
p{margin:9px 0}p:nth-of-type(even){border-color:#75ab97}
nav{gap:4px}nav button{font-size:14px;padding:7px 8px}
dialog dialog input,dialog dialog select{border-bottom:1px solid var(--line);margin-bottom:6px}
dialog dialog small{padding:8px 6px 4px}

dialog:focus{outline:0}
output:empty{height:0}
.journalTitle{display:flex;align-items:center;justify-content:space-between}
.journalTitle button{display:flex;color:var(--ink);opacity:.55}
.journalTitle button.linked{color:var(--green);opacity:1}
.linkMenu{position:fixed;inset:auto;margin:0;max-height:min(320px,65vh);width:min(265px,90vw);padding:12px;border:1px solid var(--line);border-radius:12px;background:light-dark(#fcfcf9,#202321);color:var(--ink);box-shadow:0 8px 32px #0002;font:15px/1.45 -apple-system,Arial,sans-serif}
.linkMenu button:not([hidden]){width:100%;opacity:1}
.linkMenu button[hidden]{display:none}

.quick:hover{background:var(--line);opacity:1}
.projectLink{display:block;font-size:14px;padding:6px 0 2px;margin-top:8px}
.period{margin:22px 0}
.period h2:first-letter{text-transform:uppercase}
.editors{display:flex;align-items:center}
.editors .expand{font:21px/1 Arial;opacity:.75}
dialog.writing>header,dialog.writing .rail,dialog.writing article>div{display:none}
dialog.writing main{display:block;max-width:720px}
dialog.writing article{padding:18px 0}
dialog.writing .journal{height:calc(100dvh - 116px)!important;max-height:none;font-size:18px;line-height:1.75}
.journal{field-sizing:fixed;scroll-padding:14px;padding-right:6px}


.rail{border-right:1px solid var(--line);padding:22px 3vw 24px 0}
.rail section,.rail aside{padding:0;border:0}
.rail aside{margin-top:22px}
.rail aside>div{border-top:1px solid var(--line);padding:6px 0;border-radius:0}
article{padding-left:4vw}
.strip,.agenda button,.readerBar,.pager{display:flex;align-items:center;gap:6px}
.strip button{flex:1;text-align:center;padding:8px 0;color:var(--ink)}
.strip strong{display:block;font:21px Georgia;color:inherit}
.strip small{font:14px system-ui;margin-bottom:4px}
.strip button.active{color:var(--green)}
.strip button:after{content:"";display:block;width:4px;height:4px;border-radius:50%;margin:4px auto 0}
.strip .marked:after{background:var(--green)}
.agenda button{align-items:baseline;width:100%;color:var(--ink);padding:9px 6px}
.agenda strong{flex:none;width:60px}
.agenda small{margin:3px 0}
header .read{border:none!important}.mobileRead{display:none}
dialog.reader{inset:0;margin:0 auto;padding:0 max(5vw,(100vw - 720px)/2) 80px;width:100%;max-width:100%;height:100dvh;max-height:100dvh;border:0;border-radius:0}
.readerBar{position:sticky;top:0;background:inherit;padding:16px 0 10px;flex-wrap:wrap;border-bottom:1px solid var(--line)}
.readerBar h1{margin:auto;font-size:26px}
.readerBar input{width:40%!important;background:var(--hover);border-radius:8px;padding:10px;border:0;margin:0}
.readerBar nav{margin:8px auto 0 0}
.reader button{display:inline-block;width:auto}
.reader [aria-pressed=true]{background:var(--hover)}
.pager button{font-size:22px;padding:2px 10px}
.page{padding:26px 0;border-bottom:1px solid var(--line)}
.page button{font-size:16px;padding:4px 0;margin-bottom:10px}
.page button:first-letter{text-transform:uppercase}
.prose{white-space:pre-wrap;font:18px/1.75 Georgia,serif}
mark{background:#ffe7a3;color:#23362e}
.empty{padding:42px 0;text-align:center}
@media(max-width:850px){
.rail{padding:0;border:none;display:contents}
.rail aside{order:2}
.rail section{order:-1}
.agenda{display:none}
.readerBar input{width:100%!important}
.readerBar{padding:8px 0}
.readerBar nav{margin:0}
header .read{display:none}.mobileRead{display:block;margin-left:auto}header output:empty{display:none}header button:last-child{margin-left:auto}header h1{font-size:17px}


header h1{font-size:18px;margin-right:auto}
header button{padding:4px 6px}
header .demo{display:none}
header output{font-size:11px}

main{display:flex;flex-direction:column}
header{gap:3px;padding:6px 0}h1{font-size:18px}output{order:3;width:100%}
section{order:-1;border:0}article{order:0}aside{order:1}
aside,section,article{padding:6px 0}
input,select{font-size:16px}}
`;
