import { validRange, validFlex } from "../shared/dates.js";
import {
  $,
  form,
  clamp,
  indexOfDate,
  month,
  date,
  fmt,
  period,
  months,
  year,
  el,
  weekday,
  D,
  action,
  iso,
  dayLabel,
  segments,
  input,
  float,
} from "./common.js";
import { state } from "./state.js";
import { mark, viewingCity, clockLabel } from "./common.js";
import {
  cityOptions,
  eventClock,
  deviceCity,
  convertTime,
} from "../shared/clock.js";
import { topic } from "../shared/events.js";
import { selected, visible, familyButtons, updateFilters } from "./filters.js";
import { commit } from "./storage.js";
let edit;
const weekly = $("#weekly"),
  from = $("#from"),
  until = $("#until"),
  days = $("#days");
const labels = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const sunday = globalThis.planimo?.prefs.firstDay === 0;
const orderedLabels = sunday ? [labels[6], ...labels.slice(0, 6)] : labels;
const chosen = () =>
  [...days.querySelectorAll(".on")].map((x) => Number(x.value));
const cal = $("#calendarPicker"),
  clock = $("#clockPicker"),
  timeInput = $("#time"),
  annual = $("#annual");
let pickMonth,
  waitingEnd = false;
function fitEditor() {
  if (form.hidden) return;
  form.style.top =
    clamp(form.offsetTop, 5, innerHeight - form.offsetHeight - 6) + "px";
}
function closePickers() {
  cal.hidden = clock.hidden = true;
  $("#dateButton").setAttribute("aria-expanded", false);
  waitingEnd = false;
}
const flexible = $("#flexible"),
  flexMonth = $("#flexMonth"),
  duration = $("#flexLength");
months.forEach((m, i) => flexMonth.add(new Option(m, i)));
function configureFlex() {
  const available = !annual.checked && !weekly.checked;
  $("#flexRow").hidden = !available;
  if (!available) flexible.checked = false;
  $("#flexFields").hidden = $("#flexHelp").hidden = !flexible.checked;
  if (flexible.checked) {
    const m = +flexMonth.value,
      days = D(m + 1) - D(m);
    const count = clamp(+duration.value || 1, 1, days);
    duration.replaceChildren();
    for (let n = 1; n <= days; n++) {
      const label =
        n % 7 === 0
          ? [null, "Неделя", "2 недели", "3 недели", "4 недели"][n / 7]
          : n + " дн.";
      duration.add(new Option(label, n, false, n === count));
    }
    const d = indexOfDate(from.value);
    const first = clamp(month(d) === m ? d : D(m), D(m), D(m + 1) - count);
    from.value = iso(first);
    until.value = iso(first + count - 1);
    dateLabel();
  }
  fitEditor();
}
function initialFlex() {
  const a = indexOfDate(from.value),
    b = indexOfDate(until.value);
  flexMonth.value = month(a);
  duration.replaceChildren(new Option("", Math.min(31, b - a + 1)));
  configureFlex();
}
flexible.onchange = () => {
  if (flexible.checked) form.querySelectorAll(".certainty button")[1].click();
  initialFlex();
};
flexMonth.onchange = duration.onchange = configureFlex;
function dateLabel() {
  const a = indexOfDate(from.value),
    b = indexOfDate(until.value);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return;
  const label =
    a >= 0 && b < D(12) && month(a) === month(b)
      ? (a === b ? "" : date(a).getDate() + "–") +
        date(b).toLocaleDateString("ru", { day: "numeric", month: "long" })
      : fmt(a) + " – " + fmt(b);
  $("#dateButton span").textContent = label;
  updateClock();
  $("#dateButton").title = period({ a, b, category: 4 });
}
function drawMonth() {
  const grid = $("#gridDays");
  grid.replaceChildren();
  const shown = date(D(pickMonth));
  $("#monthTitle").textContent =
    months[shown.getMonth()] + " " + shown.getFullYear();
  const singleYear = annual.checked || weekly.checked || flexible.checked;
  $("#prev").disabled = pickMonth <= (singleYear || year === 2000 ? 0 : -12);
  $("#next").disabled = pickMonth >= (singleYear || year === 2099 ? 11 : 23);
  const a = indexOfDate(from.value),
    b = indexOfDate(until.value);
  $("#pickHint").textContent = flexible.checked
    ? "Выбери начало периода"
    : annual.checked
      ? "Выбери дату"
      : waitingEnd
        ? "Выбери конец или оставь один день"
        : "Выбери день или начало периода";
  for (const label of orderedLabels) el(grid, "", label, "span");
  for (let i = 0; i < (weekday(D(pickMonth)) + (sunday ? 0 : 6)) % 7; i++)
    el(grid, "");
  for (let day = D(pickMonth); day < D(pickMonth + 1); day++) {
    const btn = action(grid, date(day).getDate(), () => {
      if (flexible.checked) {
        flexMonth.value = month(day);
        from.value = iso(day);
        configureFlex();
        closePickers();
      } else if (annual.checked && !weekly.checked) {
        from.value = until.value = iso(day);
        closePickers();
      } else if (!waitingEnd) {
        from.value = until.value = iso(day);
        waitingEnd = true;
      } else {
        from.value = iso(Math.min(a, day));
        until.value = iso(Math.max(a, day));
        closePickers();
      }
      dateLabel();
      weeklyPreview();
      if (!cal.hidden) drawMonth();
    });
    btn.type = "button";
    btn.setAttribute("aria-label", dayLabel(day));
    btn.dataset.index = day;
    if (waitingEnd)
      btn.onpointerenter = () => {
        for (const cell of grid.querySelectorAll("button")) {
          const d = Number(cell.dataset.index);
          cell.classList.toggle(
            "anticipate",
            d > Math.min(day, a) && d < Math.max(day, a),
          );
          cell.classList.toggle("endpoint", d === day && d !== a);
        }
        $("#pickHint").textContent = period({
          a: Math.min(a, day),
          b: Math.max(a, day),
          category: 4,
        });
      };
    btn.className =
      day === a || day === b
        ? "chosen"
        : day > a && day < b
          ? "between"
          : weekday(day) > 5
            ? "rest"
            : "";
    btn.setAttribute("aria-pressed", day >= a && day <= b);
  }
  fitEditor();
}
$("#gridDays").onpointerleave = () => {
  if (!waitingEnd) return;
  $("#gridDays")
    .querySelectorAll("button")
    .forEach((b) => b.classList.remove("anticipate", "endpoint"));
  $("#pickHint").textContent = "Выбери конец или оставь один день";
};
$("#dateButton").onclick = () => {
  const open = cal.hidden;
  closePickers();
  if (!open) return;
  const first = date(indexOfDate(from.value));
  pickMonth = first.getMonth() + 12 * (first.getFullYear() - year);
  if (annual.checked || weekly.checked) pickMonth = clamp(pickMonth, 0, 11);
  cal.hidden = false;
  $("#dateButton").setAttribute("aria-expanded", true);
  drawMonth();
};
$("#dateDone").onclick = closePickers;
$("#prev").onclick = () => {
  pickMonth--;
  drawMonth();
};
$("#next").onclick = () => {
  pickMonth++;
  drawMonth();
};
const zoneSelect = $("#eventZone");
const en = document.documentElement.lang === "en";
$("#cityLabel").textContent = en ? "Event time in" : "Время события";
function updateClock() {
  timeInput.setCustomValidity("");
  const value = timeInput.value;
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  $("#eventCity").hidden = !valid;
  if (!valid || !from.value) return;
  const source = zoneSelect.value;
  const target = viewingCity();
  const day = edit?.occurrence ?? from.value;
  $("#localTime").textContent = !source
    ? en
      ? "Same clock time everywhere"
      : "Одинаковое время в любом городе"
    : eventClock(day, value, source, target, "ru");
  fitEditor();
}
zoneSelect.onchange = updateClock;
function normalizeTime() {
  const value = timeInput.value.trim();
  timeInput.setCustomValidity("");
  if (!value) {
    timeInput.value = "";
    updateClock();
    return true;
  }
  const match = value.match(/^(\d{1,2})(?:[:. ]?(\d{2}))?$/);
  if (!match || +match[1] > 23 || +match[2] > 59) {
    timeInput.setCustomValidity("Введи время от 00:00 до 23:59");
    return false;
  }
  timeInput.value = match[1].padStart(2, "0") + ":" + (match[2] || "00");
  updateClock();
  return true;
}
function showTimes() {
  closePickers();
  clock.hidden = false;
  for (const b of $("#quickTimes").children)
    b.classList.toggle("chosen", b.textContent === timeInput.value);
  fitEditor();
}
function setTime(value) {
  timeInput.value = value;
  normalizeTime();
  timeInput.blur();
  closePickers();
}
for (let h = 7; h <= 21; h++) {
  const value = String(h).padStart(2, "0") + ":00";
  const b = action($("#quickTimes"), value, () => setTime(value));
  b.type = "button";
}
$("#clearTime").onclick = () => setTime("");
timeInput.onfocus = () => {
  showTimes();
  timeInput.select();
};
timeInput.onclick = () => {
  if (clock.hidden) showTimes();
};
timeInput.oninput = () => timeInput.setCustomValidity("");
timeInput.onblur = () => normalizeTime();
timeInput.onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (normalizeTime()) setTime(timeInput.value);
    else timeInput.reportValidity();
  }
};
form.addEventListener("click", (e) => {
  // Expanding the time choices on focus can move the input before click.
  if (e.target === form && document.activeElement === timeInput) return;
  if (
    !e
      .composedPath()
      .some((node) =>
        node.matches?.("#calendarPicker,#dateButton,#clockPicker,.timeBox"),
      )
  )
    closePickers();
});
const favorite = $("#favorite");
function setFavorite(active) {
  favorite.setAttribute("aria-pressed", active);
  favorite.title = active ? "Убрать из важных" : "Отметить как важное";
}
favorite.onclick = () =>
  setFavorite(favorite.getAttribute("aria-pressed") !== "true");
$("#repeat").onchange = () => {
  weekly.checked = $("#repeat").value === "weekly";
  annual.checked = $("#repeat").value === "annual";
  if (annual.checked) until.value = from.value;
  weekly.onchange(true);
  configureFlex();
  dateLabel();
};
function weeklyPreview() {
  const a = indexOfDate(from.value),
    b = indexOfDate(until.value),
    weekdays = chosen();
  const valid =
    Number.isInteger(a) &&
    Number.isInteger(b) &&
    a >= 0 &&
    b <= D(12) - 1 &&
    b >= a &&
    weekdays.length;
  const n = valid
    ? segments(
        {
          weekdays,
          skip: edit.next[edit.id].skip,
          noHolidays: $("#breaks").checked,
        },
        a,
        b,
        state.plans,
      ).length
    : 0;
  $("#summary").textContent = n
    ? "Повторений: " + n + " · Изменения для всей серии"
    : "Выбери дни недели и период с повторениями";
  return n;
}
function setupWeekly(p) {
  weekly.checked = !!p.weekdays?.length;
  from.value = iso(p.a);
  until.value = iso(p.b);

  days.replaceChildren();
  orderedLabels.forEach((label) => {
    const i = labels.indexOf(label);
    const btn = action(days, label, () => {
      btn.classList.toggle("on");
      btn.setAttribute("aria-pressed", btn.classList.contains("on"));
      weeklyPreview();
    });
    btn.type = "button";
    btn.value = i + 1;
    btn.classList.toggle(
      "on",
      (p.weekdays || []).length
        ? p.weekdays.includes(i + 1)
        : weekday(p.a) === i + 1,
    );
    btn.setAttribute("aria-pressed", btn.classList.contains("on"));
  });
  weekly.onchange = (event) => {
    yearlyControls();
    $("#schedule").hidden = !weekly.checked;
    if (
      event &&
      weekly.checked &&
      from.value === until.value &&
      from.validity.valid &&
      from.value
    ) {
      const a = indexOfDate(from.value);
      until.value = iso(D(month(a) + 1) - 1);
      for (const btn of days.children) {
        const active = +btn.value === weekday(a);
        btn.classList.toggle("on", active);
        btn.setAttribute("aria-pressed", active);
      }
    }
    dateLabel();
    weeklyPreview();
    if (!form.hidden)
      form.style.top =
        clamp(form.offsetTop, 4, innerHeight - form.offsetHeight - 6) + "px";
  };
  weekly.onchange();
}
function openEdit(next, id, e, chosenDay = next[id].a) {
  if (globalThis.planimo?.viewer) {
    const p = next[id];
    if (p.name)
      alert(
        [p.name, clockLabel(p, chosenDay), p.note, p.url]
          .filter(Boolean)
          .join("\n"),
      );
    return;
  }
  closePickers();
  timeInput.setCustomValidity("");
  edit = { next, id };
  mark(id);

  $("#category").value = state.plans[id]
    ? topic(next[id])
    : selected[0] >= 0
      ? selected[0]
      : state.variant
        ? 3
        : 4;
  if (!state.plans[id] && selected[1] >= 0) next[id].kind = selected[1];
  let p = next[id];
  input.value = p.name;
  setupDetails(p, chosenDay, !!state.plans[id]);
  setupWeekly(p);
  if (!state.plans[id] && $("#category").value === "6")
    $("#category").onchange();
  flexible.checked = !!p.flexMonth;
  initialFlex();
  function refresh() {
    configureFlex();
    form
      .querySelectorAll(".certainty button")
      .forEach((b, i) => b.classList.toggle("on", i === p.kind % 2));
    form.querySelectorAll(".certainty button").forEach((b, i) => {
      if (i < 2) b.setAttribute("aria-pressed", i === p.kind % 2);
    });
  }
  [...form.querySelectorAll(".certainty button")].slice(0, 2).forEach(
    (btn, i) =>
      (btn.onclick = () => {
        p.kind = i;
        if (!i) flexible.checked = false;
        refresh();
      }),
  );
  $("#del").hidden = !state.plans[id];
  $("#del").onclick = () => {
    if ((p.annual || p.weekdays?.length) && !confirm("Удалить всю серию?"))
      return;
    commit(state.plans.filter((_, i) => i !== id));
  };
  refresh();
  dateLabel();
  float(form, e);
  form.scrollTop = 0;
  input.focus();
  input.select();
}
form.onsubmit = (e) => {
  e.preventDefault();
  if (!normalizeTime()) {
    timeInput.reportValidity();
    return;
  }
  if (!input.value.trim()) return;
  if (
    !weekly.checked &&
    zoneSelect.value &&
    timeInput.value &&
    !convertTime(
      from.value,
      timeInput.value,
      zoneSelect.value,
      zoneSelect.value,
    )
  ) {
    timeInput.setCustomValidity(
      en
        ? "Clocks move forward at this time. Choose another time."
        : "В этот час переводят часы вперёд. Выберите другое время.",
    );
    timeInput.reportValidity();
    return;
  }
  let { next, id } = edit;
  const p = next[id];
  const a = indexOfDate(from.value),
    b = indexOfDate(until.value);
  if (weekly.checked) {
    if (a < 0 || b >= D(12))
      return alert("Выбери дни повторения внутри выбранного года.");
    if (!weeklyPreview()) return;
    p.weekdays = chosen();
    p.a = indexOfDate(from.value);
    p.b = indexOfDate(until.value);
    p.kind %= 2;
  } else {
    p.weekdays = [];
    p.a = a;
    p.b = b;
  }
  next[id].name = input.value.trim();
  next[id].category = Number($("#category").value);
  if (!readDetails(p)) return;
  if (flexible.checked) p.flexMonth = from.value.slice(0, 7);
  else delete p.flexMonth;
  if (!validRange(p, year) || !validFlex(p, year)) {
    alert(
      weekly.checked || p.annual
        ? "Для повторения выбери даты внутри выбранного года."
        : "Период должен включать хотя бы один день выбранного года и может пересекать одну границу года.",
    );
    return;
  }
  if (
    !weekly.checked &&
    !segments(next[id], next[id].a, next[id].b, next).length
  ) {
    alert("В этом периоде нет учебных дней. Выбери другие даты.");
    return;
  }
  if (!visible(next[id])) {
    selected.fill(-1);
    state.who = [];
    familyButtons($("#people"), state.who, true);
    state.onlyImportant = state.hideRepeats = state.big = false;
    $("#overview").setAttribute("aria-pressed", false);
    updateFilters();
  }
  commit(next);
};
function setupDetails(p, d, existing) {
  p.people = [...(p.people || (!existing ? state.who : []))];
  familyButtons($("#owners"), p.people);
  $("#note").value = p.note || "";
  $("#url").value = p.url || "";
  $("#notes").open = !!(p.note || p.url);
  $("#notes").ontoggle = () => {
    if (!form.hidden)
      form.style.top =
        clamp(form.offsetTop, 4, innerHeight - form.offsetHeight - 6) + "px";
  };
  $("#time").value = p.time || "";
  if (!zoneSelect.options.length) {
    zoneSelect.add(new Option(en ? "No city" : "Без привязки", ""));
    for (const [id, label] of Object.entries(cityOptions("ru", p.timeZone)))
      zoneSelect.add(new Option(label, id));
  }
  const source = p.time ? p.timeZone || "" : deviceCity();
  zoneSelect.value = source;
  if (source && !zoneSelect.value)
    zoneSelect.add(new Option(source, source, true, true));
  if (p.weekdays?.length && Number.isInteger(d)) edit.occurrence = iso(d);
  setFavorite(!!p.important || (!existing && state.onlyImportant));
  $("#annual").checked = !!p.annual;
  $("#birth").value = p.birthYear || "";
  $("#breaks").checked = !!p.noHolidays;
  $("#breaks").onchange = weeklyPreview;
  const link = () => {
    const url = $("#url").value;
    $("#visit").hidden = !/^https?:\/\//i.test(url) || !URL.canParse(url);
    $("#visit").href = $("#visit").hidden ? "#" : url;
  };
  $("#url").oninput = link;
  link();
  $("#category").onchange = () => {
    const birthday = $("#category").value === "6";
    $("#annual").checked = birthday;
    if (birthday) {
      weekly.checked = false;
      weekly.onchange();
      until.value = from.value;
    }
    yearlyControls();
    configureFlex();
    dateLabel();
  };
  $("#skip").hidden = !existing || !p.weekdays?.length;
  $("#skip").textContent = "Пропустить " + fmt(d);
  $("#skip").onclick = () => {
    const next = structuredClone(state.plans);
    const item = next[edit.id];
    item.skip = [...new Set([...(item.skip || []), iso(d)])];
    commit(next);
  };
  const exceptions = $("#exceptions");
  exceptions.replaceChildren();
  for (const s of p.skip || []) {
    const b = action(exceptions, "Вернуть " + fmt(indexOfDate(s)), () => {
      p.skip = p.skip.filter((x) => x !== s);
      b.remove();
      weeklyPreview();
    });
    b.type = "button";
  }
}
function yearlyControls() {
  $("#repeat").value = weekly.checked
    ? "weekly"
    : annual.checked
      ? "annual"
      : "none";
  $("#birth").hidden = $("#birth").disabled =
    $("#category").value !== "6" || !$("#annual").checked || weekly.checked;
  $("#birthRow").hidden = $("#birth").hidden;
  until.disabled = $("#annual").checked && !weekly.checked;
}
function readDetails(p) {
  p.important = favorite.getAttribute("aria-pressed") === "true";
  if (p.time && p.name === p.time && $("#time").value)
    p.name = $("#time").value;
  p.time = $("#time").value;
  if (p.time && zoneSelect.value) p.timeZone = zoneSelect.value;
  else delete p.timeZone;
  p.note = $("#note").value.trim();
  p.url = $("#url").value.trim();
  p.noHolidays = weekly.checked && $("#breaks").checked;
  p.annual = !weekly.checked && $("#annual").checked;
  if (!weekly.checked) p.skip = [];
  if (p.annual) {
    p.b = p.a;
  }
  p.birthYear =
    $("#birth").disabled || !$("#birth").value
      ? null
      : Number($("#birth").value);
  if (p.category !== 3) {
    p.variant = "";
    p.trip = false;
  } else if (!p.annual) p.variant = state.variant;
  if (p.annual && state.variant && p.category === 3) {
    alert("Ежегодную поездку можно добавить в основной вариант.");
    return false;
  }
  return true;
}

export { openEdit, cal, clock, closePickers };
