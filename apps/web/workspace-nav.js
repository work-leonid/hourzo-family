import { calendarDay } from "./calendar-day.js";
import { workspaceChoices } from "./workspace-choices.js";
// One navigation owner for the calendar, personal planner and wishes.
export async function workspaceNav({
  store,
  initialPlanner,
  startOnDay,
  uid,
  members,
  viewer,
  lang,
}) {
  const t = (en, ru) => (lang === "ru" ? ru : en);
  const nav = document.querySelector("body > header nav");
  const options = document.querySelector("#options");
  const attachChoice = workspaceChoices(document.body, "yearChoices", t);
  const year = document.querySelector("#year");
  attachChoice(year);
  const period = document.createElement("div");
  period.id = "periodPicker";
  period.popover = "auto";
  period.setAttribute("role", "group");
  period.setAttribute("aria-label", t("Month and year", "Месяц и год"));
  document.body.append(period);
  function monthPicker(select) {
    const trigger = document.createElement("button");
    trigger.id = "scopeMonthButton";
    trigger.className = "workspaceChoice";
    trigger.popoverTargetElement = period;
    const label = document.createElement("span");
    label.textContent = select.selectedOptions[0].textContent + " " + year.value;
    trigger.append(label);
    select.before(trigger);
    select.hidden = true;
    trigger.onclick = () => {
      if (period.matches(":popover-open")) return;
      let chosen = Number(year.value);
      const years = document.createElement("div");
      const months = document.createElement("div");
      period.replaceChildren(years, months);
      function option(row, text, pick) {
        const button = document.createElement("button");
        button.textContent = text;
        button.onclick = pick;
        row.append(button);
        return button;
      }
      function highlight() {
        for (const button of years.children)
          button.setAttribute("aria-pressed", String(Number(button.textContent) === chosen));
        for (const button of months.children)
          button.setAttribute("aria-pressed", String(chosen === Number(year.value) && button.dataset.month === select.value));
      }
      for (const item of year.options) {
        if (item.hidden && !item.selected) continue;
        option(years, item.textContent, () => {
          chosen = Number(item.value);
          highlight();
        });
      }
      for (const item of select.options) {
        if (item.value === "") continue;
        const month = Number(item.value);
        const button = option(months, item.textContent.slice(0, 3), () => {
          period.hidePopover();
          year.dispatchEvent(new CustomEvent("choose-month", {detail: {year: chosen, month}}));
          queueMicrotask(() => document.querySelector("#scopeMonthButton")?.focus({preventScroll:true}));
        });
        button.dataset.month = item.value;
        button.setAttribute("aria-label", item.textContent);
      }
      highlight();
      const rect = trigger.getBoundingClientRect();
      period.style.left = Math.max(8, Math.min(rect.left, innerWidth - 272)) + "px";
      period.style.top = rect.bottom + 4 + "px";
    };
  }
  // The calendar rebuilds the focused month controls on each render.
  const scope = document.querySelector("#scope");
  function styleScope() {
    const select = scope.querySelector("select:not([hidden])");
    if (period.matches(":popover-open")) period.hidePopover();
    if (!select) return;
    const [back, next, overview] = scope.querySelectorAll("button");
    select.id = "scopeMonth";
    monthPicker(select);
    const icon = (button, path) => {
      button.title = button.getAttribute("aria-label");
      button.innerHTML = `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
    };
    icon(back, "M15 5l-7 7 7 7");
    icon(next, "M9 5l7 7-7 7");
    icon(overview, "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z");
  }
  new MutationObserver(styleScope).observe(scope, { childList: true });
  styleScope();
  const calendarTabs = [...nav.querySelectorAll("button")];
  const board = import("./wishes.js");
  let plannerLoaded = false;
  function updateTasks(model) {
    plannerLoaded = true;
    globalThis.planimo.setPlannerTasks?.(model?.items ?? []);
  }
  let active,
    leave,
    switching = false;
  const route = () => new URL(location.href).searchParams.get("view");
  function setRoute(view, push = false) {
    const url = new URL(location.href);
    if (view) url.searchParams.set("view", view);
    else url.searchParams.delete("view");
    if (url.href !== location.href)
      history[push ? "pushState" : "replaceState"](history.state, "", url);
  }
  function tab(id, label) {
    const button = document.createElement("button");
    button.textContent = label;
    button.id = id;
    nav.append(button);
    const shortcut = button.cloneNode(true);
    shortcut.id = id === "wishes" ? "wishShortcut" : "plannerShortcut";
    document.querySelector("#ideas").before(shortcut);
    button.onclick = shortcut.onclick = () => switchTo(id);
    return button;
  }
  const planner = !viewer && tab("planner", t("Today", "Сегодня"));
  const soon = document.querySelector("#soon");
  soon.setAttribute("aria-label", soon.textContent);
  soon.textContent = t("Events", "События");
  const wishes = tab("wishes", t("Wishes", "Желания"));
  const wide = matchMedia("(min-width: 1100px)");
  const besideCalendar = matchMedia("(min-width: 701px)");
  const mobile = matchMedia("(max-width: 700px)");
  const bottom = document.createElement("nav");
  bottom.id = "dayNavigation";
  let planning = false;
  function sectionChanged(section) {
    if (planning !== (section === "planning")) {
      planning = section === "planning";
      if (active === "planner") layout();
    }
    for (const item of bottom.children)
      item.setAttribute("aria-pressed", String(item.dataset.section === section));
  }
  if (planner) {
    for (const [section, name, path] of [
      ["calendar", t("Calendar","Календарь"), "M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h.5M12 14h.5M16 14h.5M8 17.5h.5M12 17.5h.5"],
      ["stream", t("Today","Сегодня"), "M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h3v3H8z"],
      ["planning", t("Plan","План"), "M6 4h12q3 0 3 3v11q0 3-3 3H6q-3 0-3-3V7q0-3 3-3ZM3 9h18M8 2v4m8-4v4M7 13h2m3 0h5M7 17h2m3 0h3"],
      ["projects", t("Projects","Проекты"), "M2 7q0-3 3-3h4l3 3h7q3 0 3 3v7q0 3-3 3H5q-3 0-3-3ZM2 10h20"],
    ]) {
      const item = document.createElement("button");
      item.dataset.section = section;
      item.innerHTML = `<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
      item.append(name);
      item.onclick = async () => {
        if (switching) return;
        if (section === "calendar") return switchTo(null);
        if (active !== "planner") await switchTo("planner");
        if (active === "planner") leave.openSection(section);
      };
      bottom.append(item);
    }
    document.body.append(bottom);
    sectionChanged("calendar");
  }
  let fromCalendar = false;
  let requestedSelection;
  function showSelection({ date, planId }, initialDate) {
    if (date !== initialDate) leave.showDate(date);
    if (planId) globalThis.planimo.openCalendarEvent(planId, date);
  }
  function layout() {
    if (!planner) return;
    const side = !planning && (wide.matches || (fromCalendar && besideCalendar.matches));
    if (wide.matches) {
      planner.title = planner.textContent;
      planner.setAttribute("aria-label", planner.textContent);
      document.querySelector("#more").after(planner);
    } else wishes.before(planner);
    planner.setAttribute("aria-pressed", String(active === "planner"));
    document.body.classList.toggle(
      "planner-split",
      active === "planner" && side,
    );
    document.body.classList.toggle(
      "planner-view",
      active === "planner" && !side,
    );
    window.dispatchEvent(new Event("hourzo-layout"));
  }
  layout();
  wide.addEventListener("change", layout);
  besideCalendar.addEventListener("change", layout);
  async function switchTo(
    view,
    { pop = false, eventId, selection, calendarClick } = {},
  ) {
    options.hidden = true;
    if (switching) {
      if (selection) requestedSelection = selection;
      return;
    }
    if (active === "planner") {
      if (view === "planner") {
        if (selection) {
          fromCalendar = true;
          if (!document.body.classList.contains("planner-split") && besideCalendar.matches)
            layout();
          return showSelection(selection);
        }
        if (pop) return;
        view = null;
      } else if (calendarClick && document.body.classList.contains("planner-split")) {
        calendarClick();
        return;
      }
    } else if (view && view === active) return;
    switching = true;
    try {
      if (leave) {
        await leave();
        if (leave) {
          if (pop) setRoute(active);
          return;
        }
        // Linked wishes are a calendar dialog. Reload must not restore a closed planner.
        if (eventId && route() === "planner") setRoute(null);
      }
      if (!view) {
        if (!pop) setRoute(null, true);
        calendarClick?.();
        return;
      }
      const button = view === "planner" ? planner : wishes;
      const onExit = () => {
        leave = active = undefined;
        sectionChanged("calendar");
        fromCalendar = false;
        layout();
        button.removeAttribute("aria-current");
        if (!switching && route() === view) setRoute(null);
      };
      if (view === "planner") {
        const { openPlanner } = await import("./planner.js");
        await globalThis.planimo.calendarSaved?.();
        await globalThis.planimo.calendarTasksSaved?.();
        // A second click may arrive while the planner is loading.
        const date = (requestedSelection || selection)?.date;
        const initial = startOnDay ? initialPlanner : null;
        initialPlanner = null;
        leave = await openPlanner(store, lang, { onExit, date, updateTasks, sectionChanged, initial, uid, members });
        selection = requestedSelection || selection;
        fromCalendar = !!selection;
        if (selection) showSelection(selection, date);
      } else {
        leave = (await board).openWishes(
          store,
          uid,
          members,
          viewer,
          t,
          Number(document.querySelector("#year").value),
          eventId,
          onExit,
        );
      }
      active = view;
      layout();
      if (!eventId) {
        button.setAttribute("aria-current", "page");
        if (!pop) setRoute(view, true);
      }
    } catch {
      if (!leave) setRoute(null);
      alert(
        view === "planner"
          ? t(
              "Could not open tasks. Check device access.",
              "Не удалось открыть задачи. Проверьте доступ устройства.",
            )
          : t(
              "Could not load wishes. Try again.",
              "Не удалось открыть желания. Попробуйте ещё раз.",
            ),
      );
    } finally {
      requestedSelection = undefined;
      switching = false;
    }
  }
  for (const button of calendarTabs) {
    const click = button.onclick;
    button.onclick = (e) => {
      // Returning from a full-page section should keep the selected month and day.
      const resume = active && !document.body.classList.contains("planner-split") &&
        button.classList.contains("on") && scope.childElementCount > 0;
      return switchTo(null, { calendarClick: resume ? undefined : () => click.call(button, e) });
    };
  }
  globalThis.planimo.openWishes = (eventId) => switchTo("wishes", { eventId });
  if (planner)
    globalThis.planimo.openPlanner = (date, planId) =>
      switchTo("planner", { selection: date ? { date, planId } : null });
  globalThis.planimo.drawCalendarDay = calendarDay({
    store, lang, viewer, updateTasks, t,
  });
  window.dispatchEvent(new Event("hourzo-day-ready"));
  if (planner && initialPlanner && !initialPlanner.locked) updateTasks(initialPlanner.mine.planner);
  // A pending/offline draft has only a planner, not a complete personal
  // workspace. Never use it for device roster synchronization.
  const verified = initialPlanner?.mine?.version === 1 ? initialPlanner : null;
  board.then(async (module) => {
    const initial = await module.prepareWishes(store, verified);
    if (planner && !plannerLoaded && initial && !initial.locked)
      updateTasks(initial.mine.planner);
  });
  function restore() {
    const view = route();
    return switchTo(
      view === "wishes" || (planner && view === "planner") ? view : null,
      { pop: true },
    );
  }
  window.addEventListener("popstate", restore);
  // Keep the calendar's ?open=quick event entry independent of personal tasks.
  async function focusTask() {
    if (switching) return;
    if (active !== "planner") await switchTo("planner");
    if (active === "planner") leave.focusTask();
  }
  if (planner) {
    window.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.isComposing || event.repeat ||
          event.code !== "Enter" || !event.shiftKey || event.altKey ||
          !(event.metaKey || event.ctrlKey) ||
          document.querySelector("dialog[open],:popover-open,body > form:not([hidden])") ||
          event.composedPath().some(node =>
            node.isContentEditable || node.matches?.("textarea,input,select,dialog")
          )) return;
      event.preventDefault();
      void focusTask();
    }, true);
    const url = new URL(location.href);
    const launch = url.searchParams.get("open");
    if (launch === "task" || launch === "inbox") {
      url.searchParams.delete("open");
      url.searchParams.set("view", "planner");
      history.replaceState(history.state, "", url);
      await restore();
      if (active === "planner") {
        if (launch === "inbox") leave.focusInbox();
        else leave.focusTask();
      }
      return;
    }
  }
  // Keep dated calendar links, notifications and other explicit routes intact.
  if (planner && (wide.matches || mobile.matches) && startOnDay)
    await switchTo("planner", { pop: true });
  else await restore();
}
