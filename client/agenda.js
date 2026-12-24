import { birthdayLabel, topic } from "../shared/events.js";
import { iso } from "../shared/dates.js";
import {
  $,
  el,
  dayLabel,
  year,
  countText,
  action,
  describe,
  eventColors,
  clamp,
  board,
  tip,
  mark,
} from "./common.js";
import { state } from "./state.js";
import { selected } from "./filters.js";
import { openEdit } from "./editor.js";

// The planner reads its own projected copy, while the board assigns colours
// to the live objects to disambiguate overlapping events.
if (globalThis.planimo)
  globalThis.planimo.eventColor = (plan, y) => {
    const live = y === year && plan.id && state.plans.find(p => p.id === plan.id);
    return eventColors(live || plan)[2];
  };
const agenda = $("#agenda");
let previewDay = null;
const calendarDays = new Map();
export const agendaTasks = new Map();
export function taskCaption(item) {
  const part =
    document.documentElement.lang === "ru"
      ? { morning: "Утром", afternoon: "Днём", evening: "Вечером" }
      : { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };
  return [item.done ? "✓" : "○", item.time || part[item.part], item.title]
    .filter(Boolean)
    .join(" ");
}

let hoverTimer;
export function openPlannerDay(d, eventId) {
  closeAgenda();
  mark(null);
  return globalThis.planimo.openPlanner(iso(year, d), eventId);
}
function closeAgenda() {
  clearTimeout(hoverTimer);
  if (!state.drag) tip.hidden = true;
  state.pinned = false;
  previewDay = null;
  agenda.hidden = true;
  if (agenda.classList.contains("calendarDay")) agenda.replaceChildren();
  point(null);
}
// Anchor previews to the date, even when the pointer crosses a bar or its handles.
function previewDate(d, e) {
  if (board.querySelector(".day.pointed")?.dataset.day === String(d)) return;
  closeAgenda();
  point(d);
  if (document.body.classList.contains("planner-split")) return;
  const { clientX, clientY } = e;
  hoverTimer = setTimeout(() => {
    const cell = board.querySelector(".day.pointed");
    if (!cell || state.drag || state.pinned) return;
    const rect = cell.getBoundingClientRect();
    const anchor = rect.height > innerHeight / 2
      ? {left: clientX, right: clientX, top: clientY - 6, bottom: clientY + 6}
      : rect;
    if (calendarDays.has(d) || agendaTasks.has(iso(year,d))) {
      showAgenda(d, { clientX, clientY }, false, anchor);
    } else {
      const season = cell.closest("[data-season]")?.dataset.season;
      if (season) tip.dataset.season = season;
      else delete tip.dataset.season;
      tip.textContent = dayLabel(d) + " · ＋ Добавить";
      tip.hidden = false;
      positionPreview(tip, anchor);
    }
  }, 120);
}
function positionPreview(element, rect) {
  const w = element.offsetWidth, h = element.offsetHeight;
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  const x = (rect.left + rect.right - w) / 2;
  const y = rect.bottom + h + 14 <= height || rect.top < h + 14
    ? rect.bottom + 7 : rect.top - h - 7;
  element.style.left = Math.round(clamp(x, 6, width - w - 6)) + "px";
  element.style.top = Math.round(clamp(y, 6, height - h - 6)) + "px";
}
// Both the month and a pinned poster date use the same calendar data and editor.
export function drawCalendarDate(root, d, close) {
  const date = iso(year, d);
  function edit(id, e) {
    close?.();
    const next = structuredClone(state.plans);
    if (id === next.length) next.push({name:"", a:d, b:d, kind:0, c:4});
    openEdit(next, id, e, d);
  }
  globalThis.planimo.drawCalendarDay(root, {
    date, day:d, close, tasks:agendaTasks.get(date) || [],
    events:(calendarDays.get(d) || []).map(({id,tentative}) => {
      const plan = state.plans[id];
      return {
        text:topic(plan) === 6
          ? [tentative ? "≈" : "", plan.name].filter(Boolean).join(" ") + " · " +
            [birthdayLabel(plan, year, document.documentElement.lang), plan.time, plan.timeZone, ...plan.people || []].filter(Boolean).join(" · ")
          : describe(plan,tentative,d).filter(Boolean).join(" · "),
        color:eventColors(plan)[2],
        time:plan.time,
        edit:e => edit(id,e),
      };
    }),
    create:e => edit(state.plans.length,e),
  });
}
export function refreshPinnedDate() {
  if (state.pinned && previewDay != null && agenda.classList.contains("calendarDay"))
    drawCalendarDate(agenda, previewDay, closeAgenda);
}
function showAgenda(d, e, lock, rect) {
  const items = calendarDays.get(d) || [];
  const tasks = agendaTasks.get(iso(year,d)) || [];
  const anchor = { clientX: e.clientX, clientY: e.clientY };
  const appDay = lock && globalThis.planimo?.drawCalendarDay &&
    !document.body.classList.contains("planner-split");
  agenda.classList.toggle("calendarDay", !!appDay);
  if (appDay) {
    previewDay = d;
    state.pinned = true;
    agenda.classList.remove("preview");
    drawCalendarDate(agenda,d,closeAgenda);
    agenda.hidden = false;
  } else if (lock || previewDay !== d) {
    previewDay = d;
    state.pinned = lock;
    agenda.replaceChildren();
    agenda.classList.toggle("preview", !lock);
    const head = el(agenda, "agendaHead");
    el(head, "", dayLabel(d), "strong");
    el(
      head,
      "",
      (items.length ? countText(items.length) : "") +
        (selected.some((x) => x !== -1) ? " по фильтру" : ""),
      "span",
    );
    if (lock)
      action(head, "×", closeAgenda).setAttribute("aria-label", "Закрыть");
    const entries = el(agenda, "entries");
    function editDay(id) {
      closeAgenda();
      const next = structuredClone(state.plans);
      if (id === state.plans.length)
        next.push({ name: "", a: d, b: d, kind: 0, c: 4 });
      openEdit(next, id, anchor, d);
    }
    const shown = lock ? items : items.slice(0, 4);
    for (const { id, tentative } of shown) {
      const p = state.plans[id],
        [title, detail] = describe(p, tentative, d);
      const row = el(entries, "entry", "", lock ? "button" : "div");
      row.style.setProperty("--accent", eventColors(p)[2]);
      const content = el(row, "", title, "span");
      if (detail) el(content, "", detail, "em");
      if (lock) row.onclick = () => editDay(id);
    }
    for (const task of lock ? tasks : tasks.slice(0, 4)) {
      const row = el(entries, "entry plannerEntry", "", lock ? "button" : "div");
      el(row, "", taskCaption(task), "span");
      if (lock) row.onclick = () => {
        closeAgenda();
        globalThis.planimo.openPlanner(iso(year, d));
      };
    }
    const remaining = Math.max(0,items.length - 4) + Math.max(0,tasks.length - 4);
    if (lock) {
      action(agenda, "＋ Добавить событие", () =>
        editDay(state.plans.length),
      ).className = "add";
      if (globalThis.planimo?.openPlanner && !document.body.classList.contains("planner-split"))
        action(agenda, document.querySelector("#planner").textContent, () => {
          closeAgenda();
          globalThis.planimo.openPlanner(iso(year,d));
        }).className = "add";
    } else
      el(
        agenda,
        "agendaFoot",
        (remaining ? "Ещё " + remaining + " · " : "") +
          "Нажми, чтобы открыть день",
      );
    agenda.hidden = false;
  }
  if (!lock) return positionPreview(agenda, rect);
  const w = agenda.offsetWidth,
    h = agenda.offsetHeight;
  agenda.style.left =
    clamp(
      e.clientX + w + 18 < innerWidth ? e.clientX + 14 : e.clientX - w - 14,
      4,
      innerWidth - w - 5,
    ) + "px";
  const reserve = appDay ? 56 : 0;
  agenda.style.top = clamp(e.clientY - 20, 4, Math.max(4, innerHeight - h - reserve - 6)) + "px";
  if (lock && !appDay) agenda.querySelector(".entries").scrollTop = 0;
}
function point(day) {
  const old = board.querySelector(".pointed");
  if (old && old.dataset.day === String(day)) return;
  old?.classList.remove("pointed");
  if (day != null)
    board.querySelector('.day[data-day="' + day + '"]')?.classList.add("pointed");
}

export { previewDate, closeAgenda, calendarDays, showAgenda, mark, point, agenda };
