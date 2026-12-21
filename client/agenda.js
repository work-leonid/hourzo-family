import {
  $,
  el,
  dayLabel,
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

const agenda = $("#agenda");
let previewDay = null;
const calendarDays = new Map();
let hoverTimer;
function closeAgenda() {
  clearTimeout(hoverTimer);
  if (!state.drag) tip.hidden = true;
  state.pinned = false;
  previewDay = null;
  agenda.hidden = true;
  point(null);
}
// Anchor previews to the date, even when the pointer crosses a bar or its handles.
function previewDate(d, e) {
  if (board.querySelector(".day.pointed")?.dataset.day === String(d)) return;
  closeAgenda();
  point(d);
  const { clientX, clientY } = e;
  hoverTimer = setTimeout(() => {
    const cell = board.querySelector(".day.pointed");
    if (!cell || state.drag || state.pinned) return;
    const rect = cell.getBoundingClientRect();
    const anchor = rect.height > innerHeight / 2
      ? {left: clientX, right: clientX, top: clientY - 6, bottom: clientY + 6}
      : rect;
    if (calendarDays.has(d)) {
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
function showAgenda(d, e, lock, rect) {
  const items = calendarDays.get(d) || [];
  const anchor = { clientX: e.clientX, clientY: e.clientY };
  if (lock || previewDay !== d) {
    previewDay = d;
    state.pinned = lock;
    agenda.replaceChildren();
    agenda.classList.toggle("preview", !lock);
    const head = el(agenda, "agendaHead");
    el(head, "", dayLabel(d), "strong");
    el(
      head,
      "",
      countText(items.length) +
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
    if (lock) {
      action(agenda, "＋ Добавить событие", () =>
        editDay(state.plans.length),
      ).className = "add";
    } else
      el(
        agenda,
        "agendaFoot",
        (items.length > 4 ? "Ещё " + (items.length - 4) + " · " : "") +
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
  agenda.style.top = clamp(e.clientY - 20, 4, innerHeight - h - 6) + "px";
  if (lock) agenda.querySelector(".entries").scrollTop = 0;
}
function point(day) {
  const old = board.querySelector(".pointed");
  if (old && old.dataset.day === String(day)) return;
  old?.classList.remove("pointed");
  if (day != null)
    board.querySelector('.day[data-day="' + day + '"]')?.classList.add("pointed");
}

export { previewDate, closeAgenda, calendarDays, showAgenda, mark, point, agenda };
