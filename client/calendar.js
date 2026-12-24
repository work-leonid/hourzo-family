import { schedule, freeWindows } from "../shared/planning.js";
import { forPeople } from "../shared/events.js";
import { state, mobileKey } from "./state.js";
import {
  clamp,
  $,
  form,
  tip,
  board,
  scope,
  action,
  el,
  months,
  D,
  iso,
  date,
  place,
  year,
  now,
  segments,
  eventColors,
  assignTones,
  fmt,
  icon,
  period,
  displayName,
  countText,
  mobile,
  dayLabel,
  weekday,
  describe,
} from "./common.js";
import { endPreview, planHeight } from "./drag.js";
import { drawCalendarDate, refreshPinnedDate, mark, closeAgenda, calendarDays, showAgenda, agendaTasks, taskCaption, openPlannerDay } from "./agenda.js";
import { refreshOptions, visible, selected } from "./filters.js";
import { historyStack } from "./storage.js";
import { topic, schoolPeriod } from "../shared/events.js";
import { openEdit } from "./editor.js";
function transition() {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const surface =
      mobile.matches && state.focus && state.count === 1
        ? $("#mobileDays")
        : board;
    surface.animate(
      [
        { opacity: 0.75 },
        { opacity: 1 },
      ],
      { duration: 170, easing: "ease-out" },
    );
  }
}
function jump(m, n = 1) {
  state.focus = true;
  state.count = n;
  state.start = clamp(m, 0, 12 - n);
  if (mobile.matches) window.scrollTo(0, 0);
  render();
  transition();
  $("#scroll").scrollLeft = 0;
}
document.querySelectorAll("header nav button:not(#wishes,#planner)").forEach(
  (b, i) =>
    (b.onclick = () => {
      state.view = i;
      state.focus = false;
      state.start = 5;
      state.count = 3;
      render();
      transition();
      $("#scroll").scrollLeft = 0;
    }),
);
const seasonOf = month => ["winter", "spring", "summer", "autumn"][Math.floor(((month + 1) % 12) / 3)];
const seasonIcons = { winter: "❄️", spring: "🌱", summer: "☀️", autumn: "🍂" };

const seasons = [
  [0, 2, "Зима"],
  [2, 5, "Весна"],
  [5, 8, "Лето"],
  [8, 11, "Осень"],
  [11, 12, "Зима"],
];

function render() {
  endPreview();
  closeAgenda();
  refreshOptions();
  form.hidden = tip.hidden = true;
  board.replaceChildren();
  scope.replaceChildren();
  state.rows = [];
  $("#undo").disabled = !historyStack.length;
  document
    .querySelectorAll("header nav button:not(#wishes,#planner)")
    .forEach((b, i) => b.classList.toggle("on", i === state.view));
  const wide = state.focus;
  if (mobile.matches && !state.printing && (!wide || state.count === 1)) {
    try {
      localStorage.setItem(
        mobileKey(year),
        JSON.stringify({
          month: state.start,
          overview: wide ? null : state.view,
        }),
      );
      const url = new URL(location.href);
      if (url.searchParams.has("month") || (globalThis.planimo && wide)) {
        if (wide) url.searchParams.set("month", state.start);
        else url.searchParams.delete("month");
        if (url.href !== location.href)
          history.replaceState(history.state, "", url);
      }
    } catch {}
  }
  board.classList.toggle("zoomed", wide);
  $("nav").hidden = wide;
  if (wide) {
    const prev = action(scope, "‹", () => jump(state.start - 1, state.count));
    prev.disabled = state.start === 0;
    prev.setAttribute("aria-label", "Назад");
    const picker = el(scope, "", "", "select");
    picker.setAttribute("aria-label", "Выбрать месяц");
    if (state.count > 1)
      picker.add(
        new Option(
          months[state.start] +
            " — " +
            months[state.start + state.count - 1].toLowerCase(),
          "",
          true,
          true,
        ),
      );
    months.forEach((name, i) =>
      picker.add(
        new Option(name, i, false, state.count === 1 && i === state.start),
      ),
    );
    picker.onchange = () => {
      if (picker.value !== "") jump(Number(picker.value));
    };
    const forward = action(scope, "›", () =>
      jump(state.start + 1, state.count),
    );
    forward.disabled = state.start + state.count === 12;
    forward.setAttribute("aria-label", "Вперёд");
    const close = action(scope, "×", () => {
      state.focus = false;
      render();
      transition();
    });
    close.title = "Вернуться к обзору";
    close.setAttribute("aria-label", close.title);
  }
  function row(m, end, label, axis = false) {
    const a = D(m),
      b = D(end) - 1,
      n = !state.view && !wide ? 31 : b - a + 1;
    const root = el(board, "row" + (axis ? " axis" : ""));
    if (!axis) root.dataset.season = seasonOf(m);
    if (axis || wide) el(root, "");
    else {
      const heading = action(root, label, () => jump(m, end - m));
      heading.className = "label";
      if (state.view) {
        const symbol = el(heading, "season-icon", seasonIcons[root.dataset.season], "span");
        symbol.setAttribute("aria-hidden", "true");
        heading.prepend(symbol);
      }
    }
    const track = el(root, "track");
    if (wide) {
      root.style.gridTemplateColumns = "0 1fr";
      // A shifted range can cross a season boundary within the same track.
      for (let j = m + 1; j < end; j++) {
        if (seasonOf(j) === root.dataset.season) continue;
        const band = place(el(track, "seasonBand"), D(j) - a, n, D(j + 1) - D(j));
        band.dataset.season = seasonOf(j);
      }
    }
    if (!axis) state.rows.push({ a, b, n, track, root, wide });
    for (let i = 0; i < n; i++) {
      let d = a + i,
        day = date(d),
        num = day.getDate();
      let cell = place(
        el(
          track,
          "day" +
            (axis
              ? ""
              : d > b
                ? " void"
                : day.getDay() % 6 === 0
                  ? " off"
                  : ""),
          axis
            ? i + 1
            : (wide || state.view) &&
                ((wide && state.count === 1) ||
                  (num % 5 === 0 && num < 30) ||
                  num === 1)
              ? num
              : "",
        ),
        i,
        n,
      );
      if (state.view || wide) {
        cell.style.top = wide && state.count === 1 ? "0" : "32px";
        if (num === 1) cell.style.borderColor = "#e6e7e2";
      }
      if (!axis && d <= b) {
        cell.dataset.day = d;
        cell.dataset.date = iso(d);
        if (wide) cell.dataset.season = seasonOf(day.getMonth());
        if (
          year === now.getFullYear() &&
          d === D(now.getMonth(), now.getDate())
        )
          cell.classList.add("today");
      }
    }
    if ((state.view || wide) && !(wide && state.count === 1))
      for (let j = m; j < end; j++) {
        const title = place(
          action(track, months[j], () => jump(j)),
          D(j) - a,
          n,
          D(j + 1) - D(j),
        );
        title.className = "month";
        title.dataset.season = seasonOf(j);
      }
  }
  if (!state.view && !wide) {
    row(0, 1, "", true);
    months.forEach((name, i) => row(i, i + 1, name));
  } else if (wide) row(state.start, state.start + state.count, "");
  else
    seasons.forEach((args) => row(...args));
  paint(state.plans);
}
function marker(p) {
  if (topic(p) === 6) return "cake";
  if (topic(p) === 7 && p.a === p.b) return "health";
  if (topic(p) === 5) return "weight";
  if (topic(p) === 2 && /встреч|meeting/i.test(p.name))
    return /онлайн|online/i.test(p.name) ? "video" : "people";
}
function asLine(p, list) {
  if (state.focus || state.big || p.weekdays?.length || topic(p) === 3)
    return false;
  const duration = p.b - p.a + 1;
  return (
    duration > 28 ||
    (duration > 21 &&
      list.filter(
        (q) =>
          q !== p &&
          visible(q) &&
          !q.weekdays?.length &&
          q.a <= p.b &&
          q.b >= p.a,
      ).length >= 2)
  );
}
// Keep the grid and unaffected rows when the order of events is stable.
let lastFilters;
function refreshPlans(before) {
  endPreview();
  closeAgenda();
  mark(null);
  refreshOptions();
  form.hidden = tip.hidden = true;
  $("#undo").disabled = !historyStack.length;
  const dirty = [];
  for (let i = 0; i < Math.max(before.length, state.plans.length); i++) {
    const old = before[i],
      next = state.plans[i];
    if (old === next || JSON.stringify(old) === JSON.stringify(next)) continue;
    if (old) dirty.push(old);
    if (next) dirty.push(next);
  }
  paint(state.plans, dirty);
}
const plural = new Intl.PluralRules("ru");
const today = () => D(now.getMonth(), now.getDate());
const past = (d) =>
  year < now.getFullYear() || (year === now.getFullYear() && d < today());
function ghost(p) {
  return (
    state.compare !== null &&
    topic(p) === 3 &&
    (p.variant || "") === state.compare &&
    forPeople(p, state.who)
  );
}
function modes(list) {
  const row = $("#modes");
  row.replaceChildren();
  const free = new Set();
  if (state.free) {
    const days = schedule(year, list, {
      people: state.who,
      variant: state.variant,
      skipRoutine: state.hideRepeats,
    });
    const windows = freeWindows(days, 0, D(12) - 1, state.free);
    for (const w of windows) for (let d = w.a; d <= w.b; d++) free.add(d);
    action(
      row,
      "Свободно от " +
        state.free +
        " дн. · " +
        windows.length +
        " " +
        ({ one: "период", few: "периода", many: "периодов" }[
          plural.select(windows.length)
        ] || "периодов") +
        " ×",
      () => {
        state.free = 0;
        paint(state.plans);
      },
    );
  }
  if (state.compare !== null)
    action(row, "Пунктиром — " + (state.compare || "Основной") + " ×", () => {
      state.compare = null;
      paint(state.plans);
    });
  row.hidden = !row.children.length;
  if (state.free || board.querySelector(".available")) {
    for (const day of board.querySelectorAll("[data-day].day"))
      day.classList.toggle("available", free.has(+day.dataset.day));
  }
  return free;
}
const ruler = document.createElement("canvas").getContext("2d");
// A private read-only projection. Never add tasks to state.plans, exports or print.
let personalTasks = [],
  taskSignature = "[]",
  taskRevision = 0;
if (globalThis.planimo && !globalThis.planimo.viewer) {
  globalThis.planimo.setPlannerTasks = (items) => {
    const next = items
      .filter(
        (item) =>
          item.type === "task" &&
          typeof item.slot === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(item.slot),
      )
      .map(({ id, slot, title, done, time, part, people, cadence }) => ({
        id,
        slot,
        title,
        done,
        time,
        part,
        people,
        cadence,
      }));
    const signature = JSON.stringify(next);
    if (signature === taskSignature) return;
    taskSignature = signature;
    personalTasks = next;
    taskRevision++;
    if (state.rows.length && !state.drag) paint(state.plans);
  };
}
function tasksByDay() {
  const days = agendaTasks;
  days.clear();
  if (state.printing || state.big || state.onlyImportant || selected[0] >= 0)
    return days;
  for (const item of personalTasks) {
    if (!item.slot.startsWith(year + "-")) continue;
    if (!forPeople(item, state.who) || (state.hideRepeats && item.cadence))
      continue;
    if (!days.has(item.slot)) days.set(item.slot, []);
    days.get(item.slot).push(item);
  }
  return days;
}
function taskMarkers(track, a, b, n, days, top, cellWidth) {
  let height = 0;
  for (let d = a; d <= b && days.size; d++) {
    const date = iso(d),
      tasks = days.get(date);
    if (!tasks) continue;
    const pending = tasks.filter((task) => !task.done);
    const first = pending[0] || tasks[0];
    const button = place(
      action(track, "", () => openPlannerDay(d)),
      d - a,
      n,
    );
    button.className = "plannerTasks";
    button.dataset.date = date;
    button.classList.toggle("complete", !pending.length);
    button.style.top = top + "px";
    button.dataset.day = d;
    button.setAttribute(
      "aria-label",
      dayLabel(d) + " · " + tasks.map(taskCaption).join(", "),
    );
    el(
      button,
      "taskCount",
      pending.length ? String(pending.length) : "✓",
      "span",
    );
    if (cellWidth >= 76) el(button, "taskSummary", first.title, "span");
    height = 21;
  }
  return height;
}

function paint(list, dirty) {
  board.classList.toggle("big", state.big);
  $("#mobileDays").classList.toggle("big", state.big);
  if (assignTones(list)) dirty = null;
  const free = modes(list);
  const tasks = tasksByDay();
  const filterKey = JSON.stringify([
    taskRevision,
    state.compare,
    state.big,
    state.who,
    state.variant,
    state.onlyImportant,
    state.hideRepeats,
    selected,
  ]);
  if (
    state.compare !== null ||
    lastFilters !== filterKey ||
    dirty?.some((p) => topic(p) === 0) ||
    list.some((p) => p.b - p.a >= 21 && p.b - p.a < 28 && topic(p) !== 3)
  )
    dirty = null;
  lastFilters = filterKey;
  if (!dirty) calendarDays.clear();
  ruler.font =
    (state.big ? "600 15px " : "500 12px ") +
    getComputedStyle(board).fontFamily;
  if (!state.pinned) closeAgenda();

  const available =
    (state.printing ? 1040 : innerHeight) -
    board.getBoundingClientRect().top -
    (state.focus || state.view ? 1 : 31);
  const height = state.focus
    ? Math.max(350, available)
    : Math.max(state.view ? 110 : 42, available / state.rows.length);
  const layouts = [];
  const width = state.rows[0]?.track.clientWidth;
  const ordered = list.map((p, id) => ({ p, id }));
  if (state.compare !== null)
    ordered.sort((x, y) => Number(ghost(x.p)) - Number(ghost(y.p)));
  const starts = new Set(
    list.filter((p) => visible(p) && !asLine(p, list)).map((p) => p.a),
  );
  function nextToEvent(h, a, n, edge) {
    for (let d = h + 1; d < a + n && ((d - a) * width) / n < edge; d++)
      if (starts.has(d)) return true;
    return false;
  }
  for (const r of state.rows) {
    const { a, b, n, track, wide } = r;
    if (dirty && r.layout && !dirty.some((p) => p.a <= b && p.b >= a)) {
      layouts.push(r.layout);
      continue;
    }
    if (dirty) for (let d = a; d <= b; d++) calendarDays.delete(d);
    track.style.setProperty("--plan-height", planHeight(wide) + "px");
    track.querySelectorAll(".bar,.extra,.plannerTasks").forEach((x) => x.remove());
    const overflow = new Map(),
      limit =
        (wide ? 8 : state.view ? 3 : 2) + (state.compare !== null ? 3 : 0);
    let series = 0,
      lanes = [],
      bg = 0;
    ordered.forEach(({ p, id }) => {
      const reference = ghost(p);
      if (
        p.a > b ||
        p.b < a ||
        (!reference && !visible(p) && id !== state.drag?.id)
      )
        return;
      const back = asLine(p, list) || (!wide && schoolPeriod(p));
      const pieces = segments(p, Math.max(p.a, a), Math.min(b, p.b), list);
      const repeating = !!p.weekdays?.length;
      const bottom = back && pieces.length && !repeating ? bg++ * 19 : 0;
      const seriesIndex = repeating && pieces.length ? series++ : 0;
      for (const [l, h, tentative] of pieces) {
        if (!reference)
          for (let d = l; d <= h; d++) {
            if (!calendarDays.has(d)) calendarDays.set(d, []);
            calendarDays.get(d).push({ id, tentative });
          }
        if (seriesIndex >= limit || bottom >= limit * 19) {
          if (reference) continue;
          for (let d = l; d <= h; d++)
            overflow.set(d, (overflow.get(d) || 0) + 1);
          continue;
        }
        const bar = place(
          el(
            track,
            "bar " +
              (back ? "back" : p.kind % 2 === 1 ? "loose" : "") +
              (state.drag?.id === id ? " active" : ""),
          ),
          l - a,
          n,
          h - l + 1,
        );
        bar.dataset.id = id;
        if (reference) bar.classList.add("reference");
        if (past(h)) bar.classList.add("past");
        bar.dataset.start = l;
        bar.dataset.end = h;
        if (repeating) {
          bar.classList.add("occurrence");
          bar.classList.remove("loose");
          if (p.kind % 2) bar.classList.add("uncertain");
          if (p.important) bar.classList.add("important");
          bar.style.setProperty("--ink", eventColors(p)[1]);
          bar.style.top = seriesIndex * 18 + "px";
          bar.setAttribute("aria-label", p.name + " · " + fmt(l));
          if (marker(p)) icon(bar, marker(p), p.name);
          else bar.textContent = p.name.slice(0, 1);
          bar.removeAttribute("title");
          continue;
        }
        if (p.important) bar.classList.add("important");
        if (!back) {
          bar.style.left = "calc(" + bar.style.left + " + 1px)";
          bar.style.width = "calc(" + bar.style.width + " - 2px)";
        }
        if (!back && p.a < a) bar.classList.add("continued");
        if (!back && p.b > b) bar.classList.add("more");
        const [paint, ink, accent] = eventColors(p);
        bar.style.setProperty("--accent", accent);
        bar.style.setProperty("--paint", paint);
        bar.style.setProperty("--ink", ink);
        if (back) bar.style.bottom = bottom + "px";
        bar.setAttribute("aria-label", p.name + " · " + period(p));
        const w = (width * (h - l + 1)) / n;
        let len = p.b - p.a + 1;
        let caption = displayName(p);
        if (
          !back &&
          (!state.big || topic(p) === 3) &&
          p.kind % 2 === 1 &&
          w > 155 &&
          (p.a >= a || p.b <= b)
        )
          caption +=
            " · " +
            (len === 21
              ? "3 недели"
              : len >= 28 &&
                  len <= 31 &&
                  date(p.b + 1).getDate() === date(p.a).getDate()
                ? "месяц"
                : len + " дн.");
        if (back && p.b !== h) caption = schoolPeriod(p) ? "" : p.name;
        else if (back)
          caption +=
            " до " +
            date(p.b).toLocaleDateString("ru", {
              day: "numeric",
              month: "long",
            });
        if (back && w < 145 && ((h - a + 1) * width) / n < 140) {
          bar.style.setProperty("--label", "auto");
          bar.style.setProperty("--outside", "0");
        }
        if (tentative && caption && !caption.endsWith("?"))
          caption = "≈ " + caption;
        if (tentative && back && !caption) bar.classList.add("uncertain");
        const glyph = !back && marker(p);
        if (glyph) {
          const badge = el(bar, "badge");
          icon(badge, glyph, p.name);
          badge.removeAttribute("title");
          if (!state.big && glyph !== "cake" && glyph !== "health") {
            caption = "";
            bar.classList.add("icon-only");
          }
        }
        if (!back) {
          const left = ((l - a) * width) / n,
            right = left + w;
          const size = Math.min(
            state.big ? 240 : 156,
            Math.ceil(
              ruler.measureText((p.important ? "★ " : "") + caption).width,
            ) + 11,
          );
          let options = [[left, right, ""]];
          if (w < size || (glyph && caption)) {
            options = [];
            if (right + size <= width)
              options.push([left, right + size, "short"]);
            if (left >= size) options.push([left - size, right, "short end"]);
            if (options.length === 2 && nextToEvent(h, a, n, right + size))
              options.reverse();
            if (!options.length) options.push([left, right, ""]);
          }
          let lane = 0,
            slot;
          while (
            lane < limit &&
            !(slot = options.find(
              ([x, y]) =>
                !lanes[lane]?.some(([s, e]) => s < y - 0.1 && e > x + 0.1),
            ))
          )
            lane++;
          if (!slot) {
            bar.remove();
            if (reference) continue;
            for (let d = l; d <= h; d++)
              overflow.set(d, (overflow.get(d) || 0) + 1);
            continue;
          }
          (lanes[lane] ??= []).push(slot);
          if (slot[2]) bar.className += " " + slot[2];
          bar.dataset.lane = lane;
        }
        if (!reference && !p.flexMonth && !p.annual && p.a === l && w > 16)
          el(bar, "", "", "b").dataset.edge = "a";
        el(bar, "", caption, "span");
        if (!reference && !p.flexMonth && !p.annual && p.b === h && w > 16)
          el(bar, "", "", "b").dataset.edge = "b";
      }
    });
    series = Math.min(series, limit);
    bg = Math.min(bg, limit);
    const header = wide && state.count === 1 ? 26 : wide || state.view ? 55 : 1;
    const top = header + taskMarkers(track, a, b, n, tasks, header, width / n);
    const step = state.big ? planHeight(wide) + 4 : wide ? 40 : 25;
    const bottom = bg
      ? (bg - 1) * 19 +
        (track.querySelector(".back span:not(:empty)")
          ? state.big
            ? 24
            : 18
          : state.big
            ? 8
            : 5)
      : 0;
    track
      .querySelectorAll(".occurrence")
      .forEach((x) => (x.style.top = parseFloat(x.style.top) + top + "px"));
    for (const [day, num] of overflow) {
      const badge = place(el(track, "extra", "+" + num), day - a, n);
      badge.dataset.day = day;
      if (width / n < (String(num).length + 1) * 8) badge.textContent = "+";
      badge.setAttribute("aria-label", "Ещё " + countText(num));
      badge.style.bottom = bottom + 1 + "px";
    }
    const min =
      top +
      series * 18 +
      Math.min(lanes.length, limit) * step +
      bottom +
      2 +
      (overflow.size ? 19 : 0);
    r.root.style.minHeight = min + "px";
    layouts.push(
      (r.layout = {
        root: r.root,
        track,
        min,
        start: top + series * 18,
        step,
      }),
    );
  }
  // Give crowded months their minimum height, then share the rest evenly.
  let remaining = available;
  if (state.big && !state.focus) layouts.sort((a, b) => b.min - a.min);
  for (const [i, { root, track, min, start, step }] of layouts.entries()) {
    const rowHeight =
      state.big && !state.focus
        ? Math.max(min, state.view ? 100 : 36, remaining / (layouts.length - i))
        : Math.max(min, height);
    remaining -= rowHeight;
    root.style.height = rowHeight + "px";
    const offset =
      start +
      (state.focus
        ? Math.min(18, (rowHeight - min) / 2)
        : (rowHeight - min) / 2);
    track
      .querySelectorAll("[data-lane]")
      .forEach(
        (x) => (x.style.top = offset + Number(x.dataset.lane) * step + "px"),
      );
  }
  refreshPinnedDate();
  renderMobile(free, tasks);
  if (list === state.plans) window.dispatchEvent(new Event("hourzo-painted"));
}
window.addEventListener("hourzo-day-ready", () => {
  if (state.rows.length && mobile.matches) renderMobile(new Set(), agendaTasks);
});
// On a phone a quarter has too many columns to select individual days.
// Keep the seasonal overview and open the full month for date selection.
function seasonMonths(root, tasks) {
  root.classList.add("seasonOverview");
  const sunday = globalThis.planimo.prefs.firstDay === 0;
  for (const [from, to, label] of seasons) {
    const group = el(root, "seasonMonths");
    group.dataset.season = seasonOf(from);
    el(group, "", label, "h2");
    for (let m = from; m < to; m++) {
      const month = action(group, months[m], () => jump(m));
      const strip = el(month, "monthMap", "", "span");
      strip.setAttribute("aria-hidden", "true");
      const names = new Set();
      for (let d = D(m); d < D(m + 1); d++) {
        const dot = el(strip, "", "", "i");
        if (d === D(m)) dot.style.gridColumnStart = ((weekday(d) - (sunday ? 0 : 1)) % 7) + 1;
        const events = calendarDays.get(d) || [];
        const items = tasks.get(iso(d)) || [];
        for (const {id} of events) names.add(state.plans[id].name);
        for (const item of items) names.add(item.title);
        if (events.length || items.length) dot.classList.add("busy");
        if (year === now.getFullYear() && d === today()) dot.classList.add("now");
      }
      if (names.size) {
        month.title = [...names].join(" · ");
        month.setAttribute("aria-description", month.title);
      }
    }
  }
}
function renderMobile(free, tasks) {
  const root = $("#mobileDays");
  const grid = $("#mobileMonth"),
    add = $("#quickAdd");
  const editing = root.querySelector(".dayInput:focus");
  root.replaceChildren();
  grid.replaceChildren();
  root.classList.remove("seasonOverview","calendarDay");
  // Avoid attaching the legacy create-on-tap handler while the trusted
  // workspace is restoring a draft. hourzo-day-ready redraws the grid.
  if (globalThis.planimo?.needsWorkspace && !globalThis.planimo.drawCalendarDay) return;
  if (mobile.matches && !state.printing && state.view && !state.focus &&
      globalThis.planimo?.drawCalendarDay && !state.free && state.compare === null && !state.big)
    return seasonMonths(root, tasks);
  if (!mobile.matches || state.printing || !state.focus || state.count !== 1)
    return;
  grid.dataset.season = seasonOf(state.start);
  const first = D(state.start),
    end = D(state.start + 1);
  const sunday = globalThis.planimo?.prefs.firstDay === 0;
  const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  for (let i = 0; i < 7; i++)
    el(grid, "dow", weekdays[(i + (sunday ? 6 : 0)) % 7], "span");
  const viewer = globalThis.planimo?.viewer;
  function create(d, e) {
    if (!viewer)
      openEdit(
        [
          ...structuredClone(state.plans),
          { a: d, b: d, name: "", kind: 0, c: 4 },
        ],
        state.plans.length,
        e,
      );
  }
  const drawDay = globalThis.planimo?.drawCalendarDay;
  function select(d) {
    grid
      .querySelector('[aria-pressed="true"]')
      ?.setAttribute("aria-pressed", "false");
    grid
      .querySelector('[data-day="' + d + '"]')
      .setAttribute("aria-pressed", "true");
    state.mobileDay = d;
    if (drawDay) return drawCalendarDate(root,d);
    add.textContent = "＋ " + fmt(d);
    add.setAttribute("aria-label", "＋ Добавить событие" + " · " + dayLabel(d));
    add.onclick = (e) => create(d, e);
  }
  for (let d = first; d < end; d++) {
    const items = calendarDays.get(d) || [];
    const daily = tasks.get(iso(d));
    const open = (e) => {
      select(d);
      if (drawDay) {
        root.querySelector(".dateActions")?.scrollIntoView({block:"nearest"});
        return;
      }
      if (daily && (e.target.closest(".mobileTask") || (!items.length && !e.target.closest(".plus"))))
        return globalThis.planimo.openPlanner(iso(d));
      if (items.length && !e.target.closest(".plus")) showAgenda(d, e, true);
      else create(d, e);
    };
    const cell = action(grid, "", open);
    cell.dataset.day = d;
    cell.setAttribute("aria-pressed", "false");
    cell.setAttribute(
      "aria-label",
      dayLabel(d) + " · " + countText(items.length) +
        (daily?.length ? " · " + daily.map(taskCaption).join(", ") : ""),
    );
    if (d === first)
      cell.style.gridColumnStart = ((weekday(d) - (sunday ? 0 : 1)) % 7) + 1;
    if (weekday(d) > 5) cell.classList.add("weekend");
    if (year === now.getFullYear() && d === today())
      cell.setAttribute("aria-current", "date");
    el(cell, "", date(d).getDate(), "span");
    const marks = el(cell, "marks");
    if (daily) el(marks,"taskDot","","i");
    items.slice(0, 3).forEach(({ id }) => {
      el(marks, "", "", "i").style.background = eventColors(state.plans[id])[2];
    });
    if (drawDay) continue;
    const row = action(root, "", open);
    row.dataset.day = d;
    if (free.has(d)) row.classList.add("available");
    if (past(d)) row.classList.add("past");
    const isToday = year === now.getFullYear() && d === today();
    el(
      row,
      "",
      isToday ? "Сегодня" : weekdays[weekday(d) - 1] + " " + date(d).getDate(),
      "strong",
    );
    if (weekday(d) > 5) row.classList.add("weekend");
    const list = el(row, "list");
    items.slice(0, 3).forEach(({ id, tentative }) => {
      const p = state.plans[id];
      const x = el(
        list,
        "",
        (tentative ? "≈ " : "") + describe(p, tentative, d)[0],
        "span",
      );
      x.style.color = eventColors(p)[1];
    });
    if (items.length > 3) el(list, "", "Ещё " + (items.length - 3));
    if (state.compare !== null)
      for (const p of state.plans.filter(ghost)) {
        if (p.a <= d && p.b >= d && segments(p, d, d, state.plans).length)
          el(list, "mobileReference", "↔ " + displayName(p), "span");
      }
    for (const task of daily || []) el(list, "mobileTask", taskCaption(task), "span");
    if (!list.childElementCount && !free.has(d) && !isToday)
      row.classList.add("empty");
    el(row, "plus", "+");
    if (year === now.getFullYear() && d === D(now.getMonth(), now.getDate()))
      row.classList.add("today");
  }
  if (drawDay) {
    if (state.mobileDay >= first && state.mobileDay < end) select(state.mobileDay);
    else if (year === now.getFullYear() && state.start === now.getMonth()) select(today());
    else drawDay(root, null);
    if (editing) {
      const input = root.querySelector(".dayInput");
      input?.focus({preventScroll:true});
      input?.setSelectionRange(editing.selectionStart, editing.selectionEnd);
    }
    return;
  }
  const toggle = action(root, "", () => {
    state.allDays = !state.allDays;
    try {
      localStorage.setItem(mobileKey(year) + ".empty", String(state.allDays));
    } catch {}
    update();
  });
  toggle.className = "showDays";
  function update() {
    root.classList.toggle("allDays", !!state.allDays);
    toggle.textContent = state.allDays
      ? "Скрыть пустые дни"
      : "Показать все дни";
    toggle.setAttribute("aria-expanded", String(!!state.allDays));
  }
  toggle.hidden = !root.querySelector(".empty");
  update();
  if (!root.querySelector("button:not(.empty):not(.showDays)")) {
    const message = el(root, "emptyMonth", "В этом месяце событий нет");
    root.insertBefore(message, toggle);
  }
  const selected =
    state.mobileDay ?? (year === now.getFullYear() ? today() : first);
  select(selected >= first && selected < end ? selected : first);
}

export { jump, refreshPlans, paint, render, planHeight };
