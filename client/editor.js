import { parsePlan } from "../shared/assistant.js";
import { validRange, validFlex } from "../shared/dates.js";
import {
  $,
  form,
  family, categories, now,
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
  place,
  mobile,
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
// Keep the footer reachable as nested details and picker results change height.
new ResizeObserver(fitEditor).observe(form);
function closePickers() {
  cal.hidden = clock.hidden = $("#choicePanel").hidden = true;
  for (const id of ["category","repeat"]) $("#"+id+"Button").setAttribute("aria-expanded","false");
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
          : n === 1
            ? en
              ? "1 day"
              : "1 день"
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
// Draft overlays never join the editable event list or participate in layout.
export function previewDates(range) {
  document.querySelectorAll(".draftRange").forEach((node) => node.remove());
  document
    .querySelectorAll(".draftDay")
    .forEach((node) => node.classList.remove("draftDay"));
  if (!range) return;
  const { a, b } = range;
  const grid = $("#mobileMonth");
  if (grid.offsetWidth) {
    for (const cell of grid.querySelectorAll("[data-day]"))
      if (+cell.dataset.day >= a && +cell.dataset.day <= b)
        cell.classList.add("draftDay");
    return grid.querySelector(".draftDay");
  }
  let anchor;
  for (const row of state.rows) {
    const start = Math.max(a, row.a),
      end = Math.min(b, row.b);
    if (start > end) continue;
    const overlay = place(
      el(row.track, "draftRange"),
      start - row.a,
      row.n,
      end - start + 1,
    );
    anchor ??= overlay;
  }
  return anchor;
}
new MutationObserver(() => {
  if (form.hidden) clearStarPreview();
  if (form.hidden && edit?.preview) {
    edit.preview = false;
    previewDates();
  }
}).observe(form, { attributes: true, attributeFilter: ["hidden"] });

function positionDraft(anchor) {
  if (!anchor) return;
  anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
  const rect = anchor.getBoundingClientRect();
  const w = form.offsetWidth,
    h = form.offsetHeight;
  const below = rect.bottom + 12,
    above = rect.top - h - 12;
  if (mobile.matches) {
    form.style.top = Math.max(5, innerHeight - h - 10) + "px";
    return;
  }
  const x =
    rect.right + w + 20 < innerWidth
      ? rect.right + 12
      : rect.left > w + 20
        ? rect.left - w - 12
        : (innerWidth - w) / 2;
  const y =
    below + h + 8 < innerHeight
      ? below
      : above > 5
        ? above
        : clamp(rect.top, 5, innerHeight - h - 8);
  form.style.left = x + "px";
  form.style.top = y + "px";
}

function dateLabel() {
  const a = indexOfDate(from.value),
    b = indexOfDate(until.value);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return;
  const label =
    a >= 0 && b < D(12) && month(a) === month(b)
      ? (a === b ? "" : date(a).getDate() + "–") +
        date(b).toLocaleDateString("ru", { day: "numeric", month: "long" })
      : fmt(a) + " – " + fmt(b);
  $("#dateButton span").textContent =
    en && a !== b && month(a) === month(b) && a >= 0 && b < D(12)
      ? date(a).toLocaleDateString("en-US", { month: "long", day: "numeric" }) +
        "–" +
        date(b).getDate()
      : label;
  if (edit?.preview && !form.hidden) {
    const anchor = previewDates({ a, b });
    if (anchor && !mobile.matches) {
      anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
      const r = anchor.getBoundingClientRect(),
        f = form.getBoundingClientRect();
      if (
        r.left < f.right &&
        r.right > f.left &&
        r.top < f.bottom &&
        r.bottom > f.top
      )
        positionDraft(anchor);
    }
  }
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
  $("#clearTime").hidden = !value;
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  $("#eventCity").hidden = !valid;
  if (!valid || !from.value) return;
  const source = zoneSelect.value;
  const target = viewingCity();
  const day = edit?.occurrence ?? from.value;
  $("#localTime").hidden = !!source && source === target && !!convertTime(day,value,source,target);
  $("#localTime").textContent = !source
    ? en
      ? "Same clock time everywhere"
      : "Одинаковое время в любом городе"
    : eventClock(day, value, source, target, "ru");
  fitEditor();
}
zoneSelect.onchange = updateClock;
function normalizedTime(value) {
  const match = value.match(/^(\d{1,2})(?:[:. ]?(\d{2}))?$/);
  if (!match || +match[1]>23 || +match[2]>59) return "";
  return match[1].padStart(2,"0")+":"+(match[2]||"00");
}
function normalizeTime() {
  const value = timeInput.value.trim();
  timeInput.setCustomValidity("");
  if (!value) {
    timeInput.value = "";
    updateClock();
    return true;
  }
  const result = normalizedTime(value);
  if (!result) {
    timeInput.setCustomValidity("Введи время от 00:00 до 23:59");
    return false;
  }
  timeInput.value = result;
  updateClock();
  return true;
}
function showTimes() {
  closePickers();
  clock.hidden = false;
  renderTimes();
}
function renderTimes() {
  const raw = timeInput.value.trim();
  $("#clearTime").hidden = !raw;
  const list = $("#quickTimes");
  list.replaceChildren();
  const value = normalizedTime(raw);
  if (raw && !value) {
    list.textContent = en ? "Enter a time from 00:00 to 23:59" : "Введите время от 00:00 до 23:59";
    fitEditor();
    return;
  }
  const minutes = +value.slice(0,2)*60 + Number(value.slice(3));
  const before = clamp(2, 4-Math.floor((1439-minutes)/15), Math.floor(minutes/15));
  const choices = value ? Array.from({length:5},(_,i)=>minutes+(i-before)*15)
    : [8,9,10,11,12,14,16,17,18,20].map(h=>h*60);
  for (const n of choices) {
    const t = String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
    const b = action(list,t,()=>setTime(t));
    b.type = "button";
    b.classList.toggle("chosen",t===value);
    b.setAttribute("aria-pressed",String(t===value));
  }
  fitEditor();
}
function setTime(value) {
  timeInput.value = value;
  normalizeTime();
  timeInput.blur();
  closePickers();
}
$("#clearTime").onclick = () => setTime("");
$(".timeBox").onclick = e => {
  if (!e.target.closest("button") && e.target!==timeInput) timeInput.focus();
};
$("#quickTimes").onpointerdown = e => { if(e.target.closest("button")) e.preventDefault(); };
timeInput.onfocus = () => {
  showTimes();
  timeInput.select();
};
timeInput.onclick = () => {
  if (clock.hidden) showTimes();
};
timeInput.oninput = () => { timeInput.setCustomValidity(""); showTimes(); };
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
        node.matches?.("#calendarPicker,#dateButton,#clockPicker,.timeBox,#choicePanel,.choices,#flexRow"),
      )
  )
    closePickers();
});
const favorite = $("#favorite");
// Keep the preview on the existing DOM nodes only. Saving renders fresh bars.
const previewStars = new Map();
function clearStarPreview() {
  for (const [bar, original] of previewStars)
    bar.classList.toggle("important", original);
  previewStars.clear();
}
function setFavorite(active) {
  favorite.setAttribute("aria-pressed", active);
  favorite.title = active ? "Убрать из важных" : "Отметить как важное";
}
favorite.onclick = () => {
  const active = favorite.getAttribute("aria-pressed") !== "true";
  setFavorite(active);
  for (const bar of document.querySelectorAll(
    '#board .bar[data-id="' + edit.id + '"]',
  )) {
    if (!previewStars.has(bar))
      previewStars.set(bar, bar.classList.contains("important"));
    bar.classList.toggle("important", active);
  }
};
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
function openEdit(next, id, e, chosenDay = next[id].a, preview = false) {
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
  clearStarPreview();
  edit = { next, id, preview };
  mark(id);

  $("#category").value =
    state.plans[id] || next[id].category != null
      ? topic(next[id])
      : selected[0] >= 0
        ? selected[0]
        : state.variant
          ? 3
          : 4;
  if (!state.plans[id] && selected[1] >= 0) next[id].kind = selected[1];
  let p = next[id];
  input.value = p.name;
  $("#phrase").hidden = true;
  form.querySelector("button[type=submit]").textContent = state.plans[id]
    ? (en ? "Save" : "Сохранить") : (en ? "Add event" : "Добавить");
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
  if (globalThis.planimo?.openWishes) {
    let wishes = form.querySelector("#eventWishes");
    if (!wishes) {
      wishes = document.createElement("button");
      wishes.type = "button";
      wishes.id = "eventWishes";
      wishes.textContent = en ? "Wishes" : "Желания";
      form.querySelector(".actions").before(wishes);
    }
    wishes.hidden = !state.plans[id]?.id;
    wishes.onclick = () => globalThis.planimo.openWishes(state.plans[id].id);
  }
  $("#del").onclick = () => {
    if ((p.annual || p.weekdays?.length) && !confirm("Удалить всю серию?"))
      return;
    commit(state.plans.filter((_, i) => i !== id));
  };
  refresh();
  dateLabel();
  float(form, e);
  if (preview) positionDraft(previewDates(next[id]));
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
  const app = globalThis.planimo;
  $("#team").hidden = !app?.ideas;
  $("#team").open = !!p.proposedBy;
  if (app?.ideas) {
    $("#proposal").checked = !!p.proposedBy;
    $("#proposal").disabled = !!p.proposedBy && p.proposedBy !== app.uid;
    const log = $("#discussion");
    log.replaceChildren();
    if (p.proposedBy) {
      el(log, "hint", p.proposer + (en ? " · Proposed" : " · Предложено"));
      if (p.proposedBy !== app.uid) {
        const yes = action(log, en ? "Accept plan" : "Принять план", () => {
          $("#proposal").checked = false;
          form.querySelector(".certainty button").click();
          yes.textContent = en
            ? "Save to confirm"
            : "Сохрани для подтверждения";
          yes.disabled = true;
        });
        yes.type = "button";
      }
    }
    for (const item of p.comments || [])
      el(log, "hint", item.by + " · " + item.text);
    $("#team summary").textContent =
      (en ? "Family proposal" : "Предложить семье") +
      (p.comments?.length ? " · " + p.comments.length : "") +

      (p.proposedBy ? " ?" : "");
    $("#comment").value = "";
  }
  $("#note").value = p.note || "";
  $("#url").value = p.url || "";
  $("#notes").open = !!(p.note || p.url || p.proposedBy || p.comments?.length);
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
  updateChoices();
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
  const app = globalThis.planimo;
  if (app?.ideas) {

    if ($("#proposal").checked) {
      p.proposedBy ||= app.uid;
      p.proposer ||= app.actor;
      p.kind = 1;
    } else {
      delete p.proposedBy;
      delete p.proposer;
    }
    const text = $("#comment").value.trim();
    if (text)
      p.comments = [
        ...(state.plans[edit.id]?.comments || []),
        { by: app.actor, text, at: new Date().toISOString() },
      ];
  }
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

// The native selects remain the source of truth for birthday and series rules.
function updateChoices() {
  for (const id of ["category","repeat"]) {
    const label = $("#"+id).selectedOptions[0]?.textContent || "";
    const button = $("#"+id+"Button");
    button.textContent = label;
    button.setAttribute("aria-label", $("#"+id).getAttribute("aria-label")+" · "+label);
  }
}
function listChoices(id) {
  const select = $("#"+id);
  const list = $("#choiceList");
  const query = $("#categorySearch").value.trim().toLowerCase();
  list.replaceChildren();
  for (const option of select.options) {
    if (!option.text.toLowerCase().includes(query)) continue;
    const button = action(list,option.text,()=>{
      select.value = option.value;
      closePickers();
      select.dispatchEvent(new Event("change",{bubbles:true}));
      $("#"+id+"Button").focus({preventScroll:true});
      fitEditor();
    });
    button.type = "button";
    button.setAttribute("aria-pressed",String(option.selected));
  }
  if (!list.childElementCount) list.textContent = en ? "No matches" : "Нет совпадений";
  fitEditor();
}
const searchCategory = $("#categorySearch");
searchCategory.placeholder = en ? "Find category" : "Найти категорию";
searchCategory.setAttribute("aria-label",searchCategory.placeholder);
searchCategory.oninput = ()=>listChoices("category");
searchCategory.onkeydown = e=>{
  if(e.key==="Enter" && !e.isComposing){
    e.preventDefault();
    $("#choiceList button")?.click();
  }
};
for (const id of ["category","repeat"]) {
  const button = $("#"+id+"Button");
  button.onclick = () => {
    const open = button.getAttribute("aria-expanded")==="true";
    closePickers();
    if(open)return;
    button.setAttribute("aria-expanded","true");
    searchCategory.value = "";
    searchCategory.hidden = id!=="category";
    $("#choicePanel").hidden = false;
    listChoices(id);
    if(!mobile.matches && id==="category") searchCategory.focus({preventScroll:true});
  };
}

// Interpret only on device. A suggestion never writes the event by itself.
const phrase = $("#phrase");
const weekdaysRu = "понедельникам вторникам средам четвергам пятницам субботам воскресеньям".split(" ");
const weekdaysEn = "monday tuesday wednesday thursday friday saturday sunday".split(" ");
function suggestPhrase() {
  phrase.replaceChildren();
  delete phrase.dataset.undo;
  phrase.hidden = true;
  const text = input.value.trim();
  if (!text || !edit) return;
  const base = indexOfDate(from.value);
  const info = {};
  let day = 0;
  const source = text.replace(/(?:^|\s)(по|every)\s+(\p{L}+)(?=$|[\s,])/iu,(match,word,d)=>{
    day = (word.toLowerCase()==="every"?weekdaysEn:weekdaysRu).indexOf(d.toLowerCase())+1;
    return day ? " " : match;
  });
  const relative = /(?:^|\s)(сегодня|завтра|послезавтра|today|tomorrow|tmr|через|in \d+ days?)(?:\s|$)/iu.test(source);
  const anchor = relative && now.getFullYear()===year ? D(now.getMonth(),now.getDate()) : base;
  const plan = parsePlan(source,year,anchor,family,info);
  if (!plan || !validRange(plan,year)) return;
  const range = info.dated || plan.b>plan.a;
  if (!range && !day && !plan.time && !plan.people.length && !plan.kind) return;
  const category = plan.category!==4 && plan.category!==Number($("#category").value);
  const summary = [
    range && (plan.a===plan.b ? fmt(plan.a) : fmt(plan.a)+" – "+fmt(plan.b)),
    day && (en ? "Weekly" : "Еженедельно")+" · "+labels[day-1],
    plan.time,
    ...plan.people,
    category && categories[plan.category],
    plan.kind && (en?"Tentative":"Примерно")
  ].filter(Boolean);
  const apply = action(phrase,summary.join(" · "),()=>{

    const p = edit.next[edit.id];
    const previous = {
      title:input.value, a:from.value,b:until.value, time:timeInput.value,
      people:p.people.slice(), category:$("#category").value, kind:p.kind,
      repeat:$("#repeat").value, days:chosen(), flex:flexible.checked
    };
    input.value=plan.name;
    if (range) {
      from.value=iso(plan.a);
      until.value=iso(plan.b);
      flexible.checked=!!plan.flexMonth;
    }
    if(plan.people.length) {
      p.people=plan.people.slice();
      familyButtons($("#owners"),p.people);
    }
    if(plan.time) timeInput.value=plan.time;
    if(category) {
      $("#category").value=String(plan.category);
      $("#category").onchange();
    }
    if(plan.kind)form.querySelectorAll(".certainty button")[1].click();
    if(day){
      flexible.checked=false;
      $("#repeat").value="weekly";
      $("#repeat").onchange();
      for(const b of days.children) if(b.classList.contains("on")!==(Number(b.value)===day)) b.click();
    }
    if(annual.checked)until.value=from.value;
    if(flexible.checked)initialFlex();
    yearlyControls();
    dateLabel();
    if(weekly.checked)weeklyPreview();
    phrase.replaceChildren();
    phrase.dataset.undo="true";
    const undo = action(phrase,en?"Undo autofill":"Отменить заполнение",()=>{
      input.value=previous.title;
      from.value=previous.a;
      until.value=previous.b;
      timeInput.value=previous.time;
      p.people=previous.people;
      familyButtons($("#owners"),p.people);
      $("#category").value=previous.category;
      weekly.checked=previous.repeat==="weekly";
      annual.checked=previous.repeat==="annual";
      weekly.onchange();
      for(const b of days.children) if(b.classList.contains("on")!==previous.days.includes(+b.value))b.click();
      form.querySelectorAll(".certainty button")[previous.kind%2].click();
      flexible.checked=previous.flex;
      initialFlex();
      dateLabel();
      phrase.hidden=true;
    });
    undo.type="button";
    phrase.hidden=false;
    fitEditor();
  });
  apply.type="button";
  el(apply,"",en?"Apply":"Применить","strong");
  phrase.hidden=false;
  fitEditor();
}
input.addEventListener("input",suggestPhrase);
// An undo only applies to the just-filled fields, never to later manual edits.
function invalidateUndo(e) {
  if (!phrase.dataset.undo || phrase.hidden || phrase.contains(e.target)) return;
  if(e.type==="click" && !e.target.closest("#owners,#days,.certainty,#choiceList,#gridDays,#quickTimes,#clearTime"))return;
  phrase.hidden = true;
}
form.addEventListener("input",invalidateUndo,true);
form.addEventListener("click",invalidateUndo,true);
