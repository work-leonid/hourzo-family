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
  mark,
} from "./common.js";
import { state } from "./state.js";
import { selected } from "./filters.js";
import { openEdit } from "./editor.js";

const agenda = $("#agenda");
let previewDay = null;
const calendarDays = new Map();
function closeAgenda() {
  state.pinned = false;
  previewDay = null;
  agenda.hidden = true;
  point(null);
}
function showAgenda(d, e, lock) {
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
    board.querySelector('[data-day="' + day + '"]')?.classList.add("pointed");
}

export { closeAgenda, calendarDays, showAgenda, mark, point, agenda };
