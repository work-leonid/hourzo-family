import {
  year,
  currentYear,
  refreshClock,
  mobile,
  $,
  now,
  icon,
  tip,
  form,
  input,
} from "./common.js";
import { startApp, switchYear, waiting, pending, failed } from "./storage.js";
import { setupPlanning } from "./planning.js";
import { state } from "./state.js";
import { agenda, closeAgenda, mark } from "./agenda.js";
import {
  familyButtons,
  onFilterChange,
  filters,
  filterButton,
  toggleFilters,
} from "./filters.js";
import { cal, clock, closePickers, selects, backToDay } from "./editor.js";
import { endPreview } from "./drag.js";
import { render, paint, refreshPlans, jump } from "./calendar.js";
document.title = (globalThis.planimo ? "Hourzo · " : "Наш год · ") + year;
if (year < currentYear || year > currentYear + 2) {
  const archived = new Option(year, year, true, true);
  archived.hidden = true;
  $("#year").add(archived);
}
for (let y = currentYear; y <= currentYear + 2; y++)
  $("#year").add(new Option(y, y, false, y === year));
function go(y, m) {
  if (!waiting && !failed) {
    const params = new URLSearchParams({year: String(y)});
    if (document.body.classList.contains("wishes-view")) params.set("view","wishes");
    else {
      if (m != null) params.set("month", String(m));
      if (document.body.classList.contains("planner-split")) params.set("view","planner");
    }
    if (!params.has("view") && switchYear?.(Number(y), params))
      return;
    location.search = params.toString();
  } else
    pending.then(() => {
      if (!failed) go(y, m);
    });
}
$("#year").addEventListener("choose-month", ({ detail }) => {
  if (detail.year === year) jump(detail.month);
  else go(detail.year, detail.month);
});
$("#year").onchange = (e) =>
  go(e.target.value, state.focus && state.count === 1 ? state.start : null);
$("#today").onclick = () => {
  if (year !== now.getFullYear()) return go(now.getFullYear(), now.getMonth());
  $("#options").hidden = true;
  state.mobileDay=undefined;
  jump(now.getMonth());
  if(!mobile.matches)$("#board .today")?.scrollIntoView({block:"center",inline:"center"});
};
icon($("#undo"), "undo", "Отменить изменение");
icon($("#del"), "trash", "Удалить");

document.addEventListener(
  "pointerdown",
  (e) => {
    if (e.target?.hasAttribute?.("data-wishes-root")) return;
    if (agenda.contains(e.target)) return;
    closeAgenda();
    tip.hidden = true;
    if (!$("#options").contains(e.target) && !$("#more").contains(e.target))
      $("#options").hidden = true;
    if (!filters.contains(e.target) && !filterButton.contains(e.target))
      toggleFilters(false);
    if (!form.contains(e.target)) {
      form.hidden = true;
      mark(null);
    }
  },
  true,
);
window.onkeydown = (e) => {
  if ($("#panel").open || document.body.matches(".wishes-view") ||
      (document.body.matches(".planner-view") && !form.slot)) return;
  if (
    (e.metaKey || e.ctrlKey) &&
    e.key.toLowerCase() === "k" &&
    form.hidden &&
    !state.drag &&
    !failed
  ) {
    e.preventDefault();
    $("#search").click();
    return;
  }
  if (e.key === "Escape") {
    if (!form.hidden && !$("#choicePanel").hidden) {
      e.preventDefault();
      selects.close(true);
      return;
    }
    if (!form.hidden && (!cal.hidden || !clock.hidden)) {
      closePickers();
      input.focus();
      return;
    }
    if (form.slot) return backToDay();
    $("#options").hidden = true;
    toggleFilters(false);
    endPreview();
    render();
  }
  if (!failed && form.hidden && (e.metaKey || e.ctrlKey) && e.key === "z") {
    e.preventDefault();
    $("#undo").click();
  }
};
$("#scroll").onscroll = () => {
  if (!state.pinned && !state.drag) {
    closeAgenda();
    tip.hidden = true;
  }
};
window.onresize = () => {
  closeAgenda();
  if (!state.drag && (form.hidden || form.slot)) paint(state.plans);
};
window.addEventListener("hourzo-layout", () => {
  closeAgenda();
  if (state.rows.length && !state.drag) paint(state.plans);
});
let printView;
window.onbeforeprint = () => {
  if (state.printing) return;
  state.printing = true;
  printView = { view: state.view, focus: state.focus };
  state.view = 0;
  state.focus = false;
  render();
};
window.onafterprint = () => {
  if (!state.printing) return;
  state.printing = false;
  state.view = printView.view;
  state.focus = printView.focus;
  render();
};
$("#print").onclick = () => {
  $("#options").hidden = true;
  window.print();
};

function resumeClock() {
  if (
    document.hidden ||
    !form.hidden ||
    state.drag ||
    $("#panel").open ||
    document.querySelector("header").inert
  )
    return;
  if (refreshClock()) render();
}
window.addEventListener("focus", resumeClock);
document.addEventListener("visibilitychange", resumeClock);
setInterval(resumeClock, 60000);
setupPlanning();
onFilterChange((full) => (full ? render() : paint(state.plans)));
startApp({ render, refreshPlans, familyButtons });
