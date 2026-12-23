import { familyAvatars } from "../shared/avatars.js";
import {
  $,
  icon,
  order,
  categories,
  action,
  el,
  kinds,
  palette,
  family,
} from "./common.js";
import { inVariant, forPeople, topic, schoolPeriod } from "../shared/events.js";
import { state } from "./state.js";
let redraw;
export function onFilterChange(fn) {
  redraw = fn;
}
import { commit } from "./storage.js";
const filterButton = $("#filter"),
  filters = $("#filters");
icon(filterButton, "filter", "Фильтр событий");
const selected = [-1, -1];
order.forEach((i) => $("#category").add(new Option(categories[i], i)));
function inScenario(p) {
  return inVariant(p, state.variant);
}
function matchesFamily(p) {
  return forPeople(p, state.who);
}
function visible(p) {
  return (
    inScenario(p) &&
    matchesFamily(p) &&
    (!state.onlyImportant || p.important) &&
    (!state.hideRepeats || !p.weekdays?.length) &&
    (!state.big ||
      p.important ||
      (!p.weekdays?.length &&
        ([0, 3, 6, 9].includes(topic(p)) || schoolPeriod(p)))) &&
    (selected[0] < 0 || selected[0] === topic(p)) &&
    (selected[1] < 0 || selected[1] === p.kind % 2)
  );
}
function updateFilters() {
  filters.replaceChildren();
  filterButton.classList.toggle(
    "on",
    state.onlyImportant || state.hideRepeats || selected.some((x) => x !== -1),
  );
  const starred = action(filters, "★ Только важные", () => {
    state.onlyImportant = !state.onlyImportant;
    updateFilters();
    redraw();
  });
  starred.setAttribute("aria-pressed", state.onlyImportant);
  el(filters, "", "", "hr");
  [
    ["Все события", ...order.map((id) => categories[id])],
    ["Все отметки", ...kinds],
  ].forEach((names, group) => {
    if (group) el(filters, "", "", "hr");
    names.forEach((label, i) => {
      const value = group || !i ? i - 1 : order[i - 1];
      const b = action(filters, label, () => {
        selected[group] = value;
        updateFilters();
        redraw();
      });
      if (!group && i) {
        b.dataset.type = value;
        b.style.setProperty("--accent", palette[value][2]);
      }
      b.setAttribute("aria-pressed", selected[group] === value);
    });
  });
  const repeat = action(filters, "Скрыть регулярные", () => {
    state.hideRepeats = !state.hideRepeats;
    updateFilters();
    redraw();
  });
  repeat.setAttribute("aria-pressed", state.hideRepeats);
  if (
    state.onlyImportant ||
    state.hideRepeats ||
    selected.some((x) => x !== -1)
  ) {
    el(filters, "", "", "hr");
    action(filters, "Сбросить фильтры", () => {
      state.onlyImportant = state.hideRepeats = false;
      selected.fill(-1);
      updateFilters();
      redraw();
      toggleFilters(false);
    });
  }
}
function toggleFilters(open) {
  filters.hidden = !open;
  filterButton.setAttribute("aria-expanded", open);
}
filterButton.onclick = () => toggleFilters(filters.hidden);
updateFilters();
const avatar = familyAvatars(family);
function familyButtons(root, values, filter = false) {
  root.replaceChildren();
  const names = ["Все", ...family];
  function update() {
    names.forEach((name, i) => {
      root.children[i].setAttribute("aria-pressed", i ? values.includes(name) : !values.length);
    });
  }
  names.forEach((person, index) => {
    const b = action(root, index ? "" : person, () => {
      if (!index) values.length = 0;
      else if (values.includes(person)) values.splice(values.indexOf(person), 1);
      else values.push(person);
      update();
      if (filter) redraw();
    });
    b.type = "button";
    b.title = person;
    b.setAttribute("aria-label", person);
    if (index) b.append(avatar(person));
    else b.className = "wholeFamily";
  });
  update();
}
$("#overview").onclick = () => {
  $("#options").hidden = true;
  state.big = !state.big;
  $("#overview").setAttribute("aria-pressed", state.big);
  redraw();
};
function refreshOptions() {
  const items = [
    ...new Set(state.plans.filter((p) => p.variant).map((p) => p.variant)),
  ];
  if (state.variant && !items.includes(state.variant)) state.variant = "";
  if (
    state.compare === state.variant ||
    (state.compare && !items.includes(state.compare))
  )
    state.compare = null;
  $("#compare").hidden = !items.length;
  const root = $("#alternatives");
  root.replaceChildren();
  for (const v of ["", ...items]) {
    const b = action(root, v || "Основной", () => {
      state.variant = v;
      state.compare = null;
      $("#options").hidden = true;
      redraw(true);
    });
    b.setAttribute("aria-pressed", v === state.variant);
  }
  $("#choose").hidden = $("#discard").hidden = !state.variant;
  $("#draft").hidden = !state.variant;
  $("#draft").textContent = "Вариант поездок · " + state.variant;
  $("#duplicate").disabled = !state.plans.some(
    (p) => topic(p) === 3 && inScenario(p),
  );
}
$("#more").onclick = () => {
  $("#options").hidden = !$("#options").hidden;
  toggleFilters(false);
};
$("#duplicate").onclick = () => {
  const name = prompt("Название варианта поездок")?.trim();
  if (!name) return;
  if (
    name.length > 60 ||
    name === "Основной" ||
    state.plans.some((p) => p.variant === name)
  )
    return alert("Выбери другое название до 60 символов.");
  const copies = state.plans
    .filter((p) => topic(p) === 3 && inScenario(p))
    .map((p) => ({
      ...structuredClone(p),
      id: crypto.randomUUID(),
      variant: name,
      annual: false,
    }));
  state.variant = name;
  state.compare = null;
  $("#options").hidden = true;
  commit([...state.plans, ...copies]);
};
$("#choose").onclick = () => {
  const chosen = state.variant;
  $("#options").hidden = true;
  let previous = "Предыдущий основной",
    i = 1;
  while (state.plans.some((p) => p.variant === previous))
    previous = "Предыдущий основной " + ++i;
  state.variant = "";
  state.compare = null;
  commit(
    state.plans.map((p) =>
      topic(p) !== 3
        ? p
        : {
            ...p,
            variant:
              p.variant === chosen ? "" : !p.variant ? previous : p.variant,
          },
    ),
  );
};
$("#discard").onclick = () => {
  if (
    !confirm("Удалить вариант «" + state.variant + "» со всеми его поездками?")
  )
    return;
  const next = state.plans.filter((p) => p.variant !== state.variant);
  state.variant = "";
  state.compare = null;
  commit(next);
};

export function clearFilters() {
  selected.fill(-1);
  state.who = [];
  state.big = state.hideRepeats = state.onlyImportant = false;
  $("#overview").setAttribute("aria-pressed", false);
  familyButtons($("#people"), state.who, true);
  updateFilters();
}
export {
  refreshOptions,
  visible,
  selected,
  inScenario,
  matchesFamily,
  filters,
  familyButtons,
  updateFilters,
  filterButton,
  toggleFilters,
};
