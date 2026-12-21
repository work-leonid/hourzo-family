import { schedule, conflicts } from "../shared/planning.js";
import { flexBounds } from "../shared/dates.js";
import { state } from "./state.js";
import {
  clamp,
  board,
  form,
  tip,
  segments,
  displayName,
  eventColors,
  year,
  fmt,
  el,
  place,
  dayLabel,
  float,
  D,
  weekday,
  period,
} from "./common.js";
import {
  mark,
  closeAgenda,
  point,
  calendarDays,
  showAgenda,
} from "./agenda.js";
import { filters } from "./filters.js";
import { schoolPeriod } from "../shared/events.js";
export function planHeight(wide) {
  return state.big ? (wide ? 42 : state.view ? 36 : 32) : wide ? 34 : 23;
}
import { commit } from "./storage.js";
import { openEdit } from "./editor.js";
function at(e) {
  let best,
    dist = Infinity;
  for (const r of state.rows) {
    const box = r.track.getBoundingClientRect(),
      delta = Math.max(box.top - e.clientY, e.clientY - box.bottom, 0);
    if (delta < dist) {
      dist = delta;
      best = clamp(
        r.a + Math.floor(((e.clientX - box.left) * r.n) / box.width),
        r.a,
        r.b,
      );
    }
  }
  return best;
}
board.onpointerover = (e) => {
  if (form.hidden && !state.drag && !state.pinned)
    mark(e.target.closest(".bar")?.dataset.id);
};
board.onpointerleave = () => {
  if (state.pinned) return;
  closeAgenda();
  if (!state.drag) tip.hidden = true;
  if (form.hidden && !state.drag) mark(null);
};
// Freeze the calendar layout during a gesture. Only the temporary bars move.
function startPreview() {
  const { id } = state.drag;
  state.drag.sources = board.querySelectorAll('.bar[data-id="' + id + '"]');
  const source = state.drag.sources[0];
  state.drag.layer = {
    nodes: [],
    line: source?.classList.contains("back"),
    bottom: source?.style.bottom,
    top: source?.style.top,
  };
  state.drag.sources.forEach((node) => node.classList.add("drag-source"));
  // Resolve conflicts once, including weekly exceptions and school breaks.
  const p = state.drag.next[id];
  state.drag.busy = schedule(year, state.plans, {
    people: p.people?.length ? p.people : state.who,
    variant: state.variant,
    exclude: state.plans[id]?.id,
  });
  tip.classList.add("dragging");
  tip.style.left = tip.style.top = "";
}
function previewBars() {
  const { id, layer } = state.drag;
  const p = state.drag.next[id];
  const [paint, ink, accent] = eventColors(p);
  let used = 0;
  for (const r of state.rows) {
    if (p.a > r.b || p.b < r.a) continue;
    const start = Math.max(r.a, p.a),
      end = Math.min(r.b, p.b);
    const ranges = schoolPeriod(p)
      ? segments(p, start, end, state.drag.next)
      : [[start, end]];
    for (const [a, b] of ranges) {
      let node = layer.nodes[used];
      if (!node) {
        node = el(
          r.track,
          layer.line ? "drag-preview line" : "drag-preview",
          layer.line ? "" : displayName(p),
        );
        node.style.color = ink;
        node.style.background = layer.line ? accent : paint;
        layer.nodes.push(node);
      }
      if (node.parentNode !== r.track) r.track.append(node);
      if (layer.line) node.style.bottom = layer.bottom || "0px";
      else {
        const middle =
          r.wide && state.count === 1 ? 13 : r.wide || state.view ? 27 : 0;
        node.style.top = r.wide
          ? layer.top ||
            Math.max(
              30,
              state.drag.y -
                r.track.getBoundingClientRect().top -
                planHeight(true) / 2,
            ) + "px"
          : "calc(50% + " + (middle - planHeight(r.wide) / 2) + "px)";
        node.style.height = planHeight(r.wide) + "px";
      }
      place(node, a - r.a, r.n, b - a + 1);
      node.hidden = false;
      used++;
    }
  }
  for (let i = used; i < layer.nodes.length; i++) layer.nodes[i].hidden = true;
}
function endPreview() {
  if (!state.drag) return;
  cancelAnimationFrame(state.drag.frame);
  state.drag.layer?.nodes.forEach((node) => node.remove());
  state.drag.sources?.forEach((node) => node.classList.remove("drag-source"));
  tip.classList.remove("dragging");
  tip.style.transform = "";
  tip.hidden = true;
  state.drag = null;
}
board.onpointerdown = (e) => {
  if (state.drag || !e.isPrimary) return;
  point(null);
  if (
    e.button ||
    !e.target.closest(".track") ||
    e.target.closest("button,.axis,.void")
  )
    return;
  let d = at(e),
    bar = e.target.closest(".bar"),
    id = bar ? +bar.dataset.id : state.plans.length;
  if (bar) d = clamp(d, +bar.dataset.start, +bar.dataset.end);
  if (globalThis.planimo?.viewer) return showAgenda(d, e, true);
  state.drag = {
    id,
    d,
    pointer: e.pointerId,
    edge: e.target.dataset.edge,
    x: e.clientX,
    y: e.clientY,
    next: structuredClone(state.plans),
  };
  if (bar && e.altKey && !state.plans[id].weekdays?.length) {
    state.drag.copy = true;
    state.drag.source = state.plans[id];
    state.drag.id = state.plans.length;
    state.drag.edge = null;
    state.drag.next.push({
      ...structuredClone(state.plans[id]),
      id: crypto.randomUUID(),
      annual: false,
      birthYear: null,
      trip: false,
    });
  }
  if (!bar)
    state.drag.next.push({
      a: d,
      b: d,
      name: "",
      kind: 0,
      c: [4, 1, 3, 0][state.plans.length % 4],
    });
  board.setPointerCapture(e.pointerId);
};
board.onpointermove = (e) => {
  if (state.pinned) return;
  if (!state.drag) {
    const bar = e.target.closest(".bar"),
      cell = e.target.closest("[data-day]");
    if (
      e.pointerType === "touch" ||
      !form.hidden ||
      !filters.hidden ||
      (!cell && !bar)
    ) {
      closeAgenda();
      tip.hidden = true;
      return;
    }
    const p = bar ? state.plans[bar.dataset.id] : null;
    const day = p
      ? clamp(at(e), +bar.dataset.start, +bar.dataset.end)
      : +cell.dataset.day;
    if (calendarDays.has(day)) {
      point(day);
      tip.hidden = true;
      showAgenda(day, e, false);
      return;
    }
    closeAgenda();
    point(day);
    tip.textContent = dayLabel(day) + " · ＋ Добавить";
    float(tip, e);
    tip.style.top =
      (e.clientY > tip.offsetHeight + 12
        ? e.clientY - tip.offsetHeight - 10
        : e.clientY + 16) + "px";
    return;
  }
  if (e.pointerId !== state.drag.pointer) return;
  state.drag.latest = e;
  if (!state.drag.frame)
    state.drag.frame = requestAnimationFrame(() => {
      if (!state.drag) return;
      state.drag.frame = 0;
      updateDrag(state.drag.latest);
    });
};
function updateDrag(e) {
  let { id, d, edge, next, x, y } = state.drag;
  if (state.plans[id]?.weekdays?.length) return;
  if (!state.drag.moved && Math.hypot(x - e.clientX, y - e.clientY) < 4) return;
  if (!state.drag.moved) startPreview();
  state.drag.moved = true;
  const now = at(e),
    p = next[id],
    old = state.plans[id];
  if (now !== state.drag.lastDay) {
    state.drag.lastDay = now;
    if (p.flexMonth) {
      const source = state.drag.source || old;
      const [first, last] = flexBounds(year, p.flexMonth);
      const delta = clamp(now - d, first - source.a, last - source.b);
      p.a = source.a + delta;
      p.b = source.b + delta;
    } else if (state.drag.copy) {
      const delta = clamp(
        now - d,
        -state.drag.source.a,
        D(12) - 1 - state.drag.source.b,
      );
      p.a = state.drag.source.a + delta;
      p.b = state.drag.source.b + delta;
    } else if (!old) {
      p.a = Math.min(now, d);
      p.b = Math.max(now, d);
      p.kind = p.b - p.a >= 6 ? 1 : 0;
    } else if (edge && !p.annual) {
      p[edge] = edge === "a" ? Math.min(now, p.b) : Math.max(now, p.a);
    } else {
      const delta = clamp(
        now - d,
        Math.min(0, old.a) - old.a,
        Math.max(D(12) - 1, old.b) - old.b,
      );
      p.a = old.a + delta;
      p.b = old.b + delta;
    }
    previewBars();
    tip.textContent = selectionSummary(p);
    tip.hidden = false;
    state.drag.width = tip.offsetWidth;
    state.drag.height = tip.offsetHeight;
  }
  const left = clamp(e.clientX + 12, 5, innerWidth - state.drag.width - 8);
  const top = clamp(e.clientY + 18, 5, innerHeight - state.drag.height - 8);
  tip.style.transform = "translate3d(" + left + "px," + top + "px,0)";
}
board.onpointerup = (e) => {
  if (!state.drag || e.pointerId !== state.drag.pointer) return;
  // A release may arrive before the scheduled animation frame.
  if (state.drag.latest || state.drag.moved) updateDrag(e);
  const { next, id, moved, d, copy } = state.drag;
  endPreview();
  if (!moved && calendarDays.has(d)) {
    mark(null);
    point(d);
    showAgenda(d, e, true);
    return;
  }
  if (moved && (state.plans[id] || copy)) {
    const p = next[id];
    if (segments(p, p.a, p.b, next).length) commit(next);
  } else {
    openEdit(next, id, e);
  }
};
board.onpointercancel = board.onlostpointercapture = (e) => {
  if (state.drag?.pointer === e.pointerId) endPreview();
};
function selectionSummary(p) {
  const n = p.b - p.a + 1;
  let weekdays = Math.floor(n / 7) * 5;
  for (let d = p.a; d < p.a + (n % 7); d++) if (weekday(d) <= 5) weekdays++;
  const { hits, holidays, school } = conflicts(state.drag.busy, p.a, p.b);
  const names = Array.from(new Set(hits.map(displayName)));
  const next =
    school === null
      ? ""
      : (school === p.b + 1
          ? "На следующий день в школу"
          : "До школы останется " + (school - p.b - 1) + " дн.") +
        " (" +
        fmt(school) +
        ")";
  return [
    period(p),
    p.flexMonth ? "Гибкие даты · " + n + " дн." : "Будних дней · " + weekdays,
    holidays.length ? holidays.map(displayName).slice(0, 2).join(", ") : "",
    names.length
      ? "Совпадает с " +
        names.slice(0, 3).join(", ") +
        (names.length > 3 ? " +" + (names.length - 3) : "")
      : "",
    next,
    p.a < 0 || p.b >= D(12) ? "Совпадения проверены за " + year + " год" : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export { endPreview };
