import { icons, suggest } from "./wish-layout.js";
import { loadImage, searchIcons } from "./wish-icons.js";
import { autosave } from "./wish-autosave.js";
import { memoryPhoto, memoryDate, dateKey } from "./wish-memory.js";
import { arrange } from "./wish-board.js";
import { bindDialog } from "../../shared/dialog.js";
import { tintArtwork } from "./wish-colors.js";
import { layout, dividers } from "./wish-layout.js";
import styles from "./wishes.css" with { type: "text" };
import { day, iso, validRange } from "../../shared/dates.js";
import { project } from "../../shared/history.js";

function node(parent, tag, text = "", cls = "") {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  parent.append(el);
  return el;
}
function button(parent, label, fn, cls = "") {
  const b = node(parent, "button", label, cls);
  b.type = "button";
  b.onclick = fn;
  return b;
}
const glyphs = {
  support: '<path d="M12 21 3 12C-2 5 7 0 12 7 17 0 26 5 21 12Z"/>',
  join: '<path d="M3 20v-2a6 6 0 0 1 12 0v2m2-11h6m-3-3v6"/><circle cx="9" cy="6" r="4"/>',
  help: '<path d="M2 12h4l3-3h4l2 2-2 2h-3m4-1 5-3q4-1 2 3l-8 7H8l-3-2H2Z"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-9 3v5m-2.5-2.5h5"/>',
  chain: '<path d="M10 13a5 5 0 0 0 7 .1l3-3A5 5 0 0 0 13 3l-1.5 1.5M14 11a5 5 0 0 0-7-.1l-3 3A5 5 0 0 0 11 21l1.5-1.5"/>',
  complete: '<path d="M10 3Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 3ZM19 2v6m-3-3h6"/>',
  restore: '<path d="M4 11a8 8 0 1 1 2 7M4 4v7h7"/>',
  private: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  family: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 5 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m1 3q4 1 4 6"/>',
};
function glyph(target, key, size = 20) {
  target.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[key]}</svg>`;
}
function actionIcon(target, key, label, caption) {
  glyph(target, key);
  target.title = label;
  target.setAttribute("aria-label", label);
  if (caption) node(target, "span", caption);
}
// Reuse only this signed-in session's verified snapshot. Never persist it.
const snapshots = new WeakMap();
const syncing = new WeakMap();
function sync(store, initial) {
  const current = syncing.get(store);
  if (current) return current;
  const promise = store.syncDevices(initial).then(value => {
    snapshots.set(store, value);
    return value;
  }).finally(() => syncing.delete(store));
  syncing.set(store, promise);
  return promise;
}
export function prepareWishes(store, state) {
  return sync(store, state).catch(() => null);
}
function sparks(parent, count = 8, seed = 0) {
  const layer = node(parent, "span", "", "sparks");
  layer.setAttribute("aria-hidden", "true");
  for (let i = 0; i < count; i++) {
    const dot = node(layer, "i");
    const angle = i * 2.4 + seed * .83;
    const radius = 39 + ((i + seed) * 7 % 12);
    dot.style.left = (50 + Math.cos(angle) * radius) + "%";
    dot.style.top = (50 + Math.sin(angle) * radius) + "%";
    dot.style.animationDelay = (-i * .79 - seed * .21) + "s";
  }
}
function celebrate(target, count = 20) {
  if (!target || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const burst = node(target, "span", "", "burst");
  burst.setAttribute("aria-hidden", "true");
  for (let i = 0; i < count; i++) {
    const dot = node(burst, "i");
    const angle = Math.PI * 2 * i / count;
    const radius = 42 + i * 13 % 45;
    dot.style.setProperty("--dx", Math.cos(angle) * radius + "px");
    dot.style.setProperty("--dy", Math.sin(angle) * radius + "px");
    dot.style.animationDelay = (i % 4) * 35 + "ms";
  }
  setTimeout(() => burst.remove(), 1050);
}
export function openWishes(
  store,
  uid,
  members,
  viewer,
  t,
  year,
  eventId,
  onExit,
) {
  function image(parent, name) {
    const img = node(parent, "img");
    img.alt = "";
    img.draggable = false;
    loadImage(img, name);
    return img;
  }
  const contextual = !!eventId;
  const host = node(document.body, "div");
  host.dataset.wishesRoot = "";
  const root = host.attachShadow({ mode: "open" });
  node(root, "style", styles);
  const dialog = node(root, contextual ? "dialog" : "section", "", "board");
  const appHeader = document.querySelector("body > header");
  const measure = () => host.style.setProperty("--toolbar", appHeader.getBoundingClientRect().height + "px");
  const topObserver = new ResizeObserver(measure);
  if (!contextual) {
    document.body.classList.add("wishes-view");
    measure();
    topObserver.observe(appHeader);
    dialog.tabIndex = -1;
  }
  const title = t("Wishes", "Желания");
  dialog.setAttribute("aria-label", title);
  if (contextual) {
    const header = node(dialog, "header");
    node(header, "h2", title);
    node(header, "span", year);
    const close = button(header, "×", leave, "close");
    glyph(close, "close");
    close.setAttribute("aria-label", t("Close", "Закрыть"));
  }
  const tabs = node(dialog, "nav");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", t("Filter wishes", "Фильтр желаний"));
  tabs.hidden = viewer;
  const alert = node(dialog, "div", "", "notice");
  alert.setAttribute("role", "status");
  const board = node(dialog, "div", "", "canvas");
  board.addEventListener("selectstart", event => event.preventDefault());
  const footer = node(dialog, "footer");
  footer.className = "toolbar";
  const editor = node(dialog, "dialog", "", "editor");
  const name = (id) =>
    members.find((m) => m.userId === id)?.name ||
    t("Family member", "Член семьи");
  let state,
    tab = viewer ? "family" : "all",
    busy = false,
    dragging = false,
    version = 0,
    revealWish = null,
    fulfilledNow = false,
    page = 0;
  let active = [],
    resetCuts, swapCards,
    nodes = new Map();
  // Keep the draft and focus intact through board reflows and background sync.
  const quick = document.createElement("form");
  quick.className = "quick-wish";
  const draft = node(quick, "input");
  draft.placeholder = t("I want to…", "Я хочу…");
  draft.setAttribute("aria-label", t("New wish", "Новое желание"));
  draft.maxLength = 100;
  draft.autocomplete = "off";
  draft.enterKeyHint = "done";
  // Mobile keyboards can resize only the visual viewport. Ignore pinch zoom.
  const viewport = window.visualViewport;
  function fitKeyboard() {
    const inset = viewport?.scale === 1
      ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
    host.style.setProperty("--keyboard", inset + "px");
  }
  draft.addEventListener("focus", fitKeyboard);
  viewport?.addEventListener("resize", fitKeyboard);
  viewport?.addEventListener("scroll", fitKeyboard);
  function audienceMenu(parent, value) {
    const audience = node(parent, "label", "", "audience");
    const symbol = node(audience, "span");
    const menu = node(audience, "select");
    menu.setAttribute("aria-label", t("Visible to", "Кому видно"));
    menu.add(new Option(t("Only me", "Только я"), "private"));
    menu.add(new Option(t("Family", "Семья"), "family"));
    menu.value = value;
    function paint() {
      glyph(symbol, menu.value, 17);
      audience.title = menu.value === "family"
        ? t("Visible to your family", "Видно семье")
        : t("Only you can see this wish", "Это желание видно только вам");
    }
    menu.onchange = paint;
    paint();
    return menu;
  }
  const scope = audienceMenu(quick, "private");
  let previousTab;
  function syncAudience() {
    // A browsing filter must never share an existing draft.
    if (draft.value.length) return;
    scope.value = tab === "family" ? "family" : "private";
    scope.onchange();
  }
  draft.addEventListener("input", syncAudience);
  scope.addEventListener("change", () => {
    if (tab === "private" || tab === "family") {
      tab = scope.value;
      page = 0;
      render();
    }
  });
  const add = node(quick, "button", "", "primary");
  add.setAttribute("aria-label", t("Add wish", "Добавить желание"));
  node(add, "span", "+").setAttribute("aria-hidden", "true");
  node(add, "span", t("Add wish", "Добавить"));
  add.type = "submit";
  quick.onsubmit = event => {
    event.preventDefault();
    if (busy || viewer || !state || state.locked || editor.open) return;
    const title = draft.value.trim();
    if (!title) return edit(undefined, undefined, scope.value);
    const now = Date.now();
    const visibility = scope.value;
    commit(async () => {
      await store.change(undefined, {
        id: crypto.randomUUID(), type: "wish", year, owner: uid, size: 3,
        title, icon: suggest(title), visibility,
        doneAt: null, createdAt: now, updatedAt: now,
      });
      draft.value = "";
      if (tab !== visibility) tab = "all";
      syncAudience();
      page = 0;
    });
  };
  const cleanup = () => {
    resetCuts = swapCards = null;
    nodes.clear();
  };
  let resizedWhileEditing = false;
  const observer = new ResizeObserver(() => {
    if (editor.open) resizedWhileEditing = true;
    if (!dialog.inert && !dragging && !editor.open && state) render();
  });
  observer.observe(board);
  const failure = (e) =>
    e.status === 413 ? t("Not enough space. Remove a photo and retry.","Не хватает места. Уберите фото и повторите.") : e.status === 409
      ? t(
          "This wish changed elsewhere. Reopen it to review the latest version.",
          "Желание изменилось на другом устройстве. Откройте его заново.",
        )
      : t(
          "Could not sync. Check your connection and try again.",
          "Не удалось синхронизировать. Проверьте подключение и повторите.",
        );
  const composing = () => editor.open && (!editor.classList.contains("first") ||
    editor.querySelector("textarea")?.value || editor.querySelector(".picking") ||
    editor.querySelector(".privacy button:last-child[aria-pressed=true]"));
  async function refresh(force = false) {
    if (!host.isConnected || busy || dragging || composing()) return;
    const token = ++version;
    try {
      const next = force && !state ? await sync(store) : await store.load();
      if (token !== version || !host.isConnected || busy || dragging || composing())
        return;
      if (
        !force &&
        state &&
        state.packet?.revision === next.packet?.revision &&
        state.doc.revision === next.doc.revision &&
        !alert.textContent
      )
        return;
      snapshots.set(store, next);
      state = next;
      alert.textContent = "";
      if (editor.open) {
        if (!next.locked && ![...next.personal, ...next.shared].some(w => w.year === year)) return;
        editor.classList.remove("first");
        editor.close();
      }
      render();
      if (eventId) {
        const event = state.index.get(eventId);
        eventId = null;
        if (event?.type === "event") fromEvent(event);
      }
    } catch (e) {
      if (token === version) alert.textContent = failure(e);
    }
  }
  async function commit(fn) {
    if (busy) return;
    busy = true;
    version++;
    const error = editor.open ? editor.querySelector("[role=alert]") : alert;
    error.textContent = "";
    dialog.inert = editor.inert = true;
    try {
      await fn();
      snapshots.delete(store);
      editor.classList.remove("first");
      if (editor.open) editor.close();
      busy = false;
      await refresh(true);
      if (fulfilledNow) {
        fulfilledNow = false;
        if (state && !alert.textContent) {
          const toast = node(dialog,"div",t("Wish fulfilled!","Желание сбылось!"),"celebration");
          toast.setAttribute("role","status");
          celebrate(toast,32);
          setTimeout(()=>toast.remove(),1600);
        }
      }
    } catch (e) {
      if (!editor.open) render();
      error.textContent = failure(e);
    } finally {
      dialog.inert = editor.inert = busy = false;
    }
  }
  let panelLife, exitEdit;
  function clearPanel() {
    panelLife?.abort();
    exitEdit = undefined;
  }
  function popup(label, overlay = false) {
    clearPanel();
    panelLife = new AbortController();
    editor.className = "editor";
    editor.replaceChildren();
    const row = node(editor, "header");
    node(row, "h3", label);
    const exit = button(row, "×", () => editor.close(), "close");
    glyph(exit, "close");
    exit.setAttribute("aria-label", t("Close", "Закрыть"));
    node(editor, "div", "", "notice").setAttribute("role", "alert");
    editor.setAttribute("aria-label", label);
    if (!editor.open) {
      if (overlay) editor.showModal();
      else editor.show();
    }
    editor.scrollTop = 0;
  }
  function recovery() {
    popup(t("Personal wishes", "Личные желания"));
    if (state.locked) {
      node(
        editor,
        "p",
        t(
          "Open Hourzo on a previously connected device, then refresh here. Or choose your recovery file here. Older wishes may require the original wishes file.",
          "Откройте Hourzo на ранее подключённом устройстве и обновите доску. Или выберите файл восстановления. Для старых желаний может понадобиться прежний файл желаний.",
        ),
      );
      const file = node(editor, "input");
      file.type = "file";
      file.accept = ".json";
      file.onchange = () => {
        if (file.files[0])
          commit(async () => store.recover(await file.files[0].text()));
      };
    }
  }
  const eventDates = new Intl.DateTimeFormat(t("en", "ru"), {
    month:"short", day:"numeric", timeZone:"UTC",
  });
  function eventDate({ plan, year: source }) {
    const p = project(plan, source, year);
    const y = p ? year : source;
    const { a, b } = p || plan;
    const range = eventDates.formatRange(Date.UTC(y, 0, a + 1), Date.UTC(y, 0, b + 1));
    return (plan.kind === 1 ? "≈ " : "") + range + (y === year ? "" : " · " + y);
  }
  function showEvent(row, event) {
    const copy = node(row, "span", event.plan.name);
    node(copy, "small", eventDate(event));
  }
  function fromEvent(event) {
    popup(event.plan.name);
    editor.classList.add("eventLinks");
    const connected = state.index.related(event.id, "wish").map((r) => r.item);
    for (const wish of connected)
      button(editor, wish.title, () => edit(wish), "row");
    if (!state.locked)
      button(
        editor,
        t("New wish from event", "Создать желание из события"),
        () => edit(undefined, event),
        "primary",
      );
    const available = [...state.personal, ...state.shared].filter(
      (w) => w.owner === uid && !connected.includes(w),
    );
    if (available.length) {
      node(editor, "p", t("Link an existing wish", "Связать с желанием"));
      for (const w of available)
        button(
          editor,
          w.title + " · " + w.year,
          () => commit(() => store.change(w, w, { eventId: event.id })),
          "row",
        );
    }
  }
  function calendar(item, create = false) {
    const personal = item.visibility === "private";
    const linked = state.index.related(item.id, "event").map(r => r.item);
    const writable = !viewer && item.owner === uid;
    popup(t("Calendar", "Календарь"), !contextual);
    editor.classList.add("planning");
    const header = editor.querySelector("header");
    const back = button(header, "", () => edit(item), "wish-back");
    header.querySelector("h3").replaceWith(back);
    node(back, "span", "←");
    image(back, item.icon);
    node(back, "strong", item.title);
    back.title = t("Back to wish", "К желанию");
    const modes = node(editor, "div", "", "modes");
    const existing = node(editor, "div", "", "events");
    for (const event of linked) {
      const row = node(existing, "div", "", "row linked-event");
      showEvent(row, event);
      if (writable)
        button(row, t("Unlink", "Отвязать"), () =>
          commit(() => store.change(item, item, {eventId:event.id, unlink:true})));
    }
    if (!writable) {
      modes.remove();
      return;
    }
    const form = node(editor, "form");
    const newEvent = button(modes, t("New event", "Новое событие"), () => switchMode(true));
    const pickEvent = button(modes, t("Link existing", "Связать"), () => switchMode(false));
    function switchMode(isNew) {
      existing.hidden = isNew;
      form.hidden = !isNew;
      newEvent.setAttribute("aria-pressed", String(isNew));
      pickEvent.setAttribute("aria-pressed", String(!isNew));
      editor.querySelector("[role=alert]").textContent = "";
      if (!isNew && !results.childElementCount) renderResults();
    }
    const search = node(existing, "input");
    search.type = "text";
    search.placeholder = t("Search events", "Поиск событий");
    search.setAttribute("aria-label", search.placeholder);
    const results = node(existing, "div", "", "results");
    let events;
    const linkedIds = new Set(linked.map(e => e.id));
    function renderResults() {
      results.replaceChildren();
      results.scrollTop = 0;
      const query = search.value.trim().toLowerCase();
      events ??= state.doc.records
        .map(r => state.index.get(r.plan.id))
        .filter(e => !linkedIds.has(e.id) && project(e.plan, e.year, item.year))
        .map(event => ({event, label:event.plan.name.toLowerCase()}));
      const matches = events.filter(({label}) => label.includes(query));
      if (!matches.length) node(results, "p", t("No matching events", "Событий не найдено"));
      function appendPage(offset) {
        for (const {event} of matches.slice(offset, offset + 30)) {
          const row = button(results, "", () =>
            commit(() => store.change(item, item, {eventId:event.id})), "row");
          showEvent(row, event);
          glyph(node(row, "i"), "chain", 18);
          row.title = t("Link event", "Связать с событием");
        }
        if (matches.length > offset + 30) {
          const more = button(results, t("Show more", "Показать ещё"), () => {
            more.remove();
            appendPage(offset + 30);
          });
        }
      }
      appendPage(0);
    }
    search.oninput = renderResults;
    switchMode(create);
    if (personal) {
      node(existing, "small", t("Only you can see the link.", "Связь видна только вам."));
      node(form, "small", t("Family sees the event. Your wish stays private.",
        "Семья увидит событие. Желание останется личным."));
    }
    const title = node(form, "input");
    title.type = "text";
    title.required = true;
    title.maxLength = 60;
    title.autocomplete = "off";
    title.placeholder = t("Event name", "Название события");
    title.value = personal ? "" : item.title.slice(0, 60);
    const range = node(form, "div", "", "event-dates");
    title.setAttribute("aria-label", t("Event", "Событие"));
    const dates = [t("Start", "Начало"), t("End", "Конец")].map((label) => {
      const input = node(node(range, "label", label), "input");
      input.type = "date";
      input.required = true;
      return input;
    });
    const [start, end] = dates;
    start.onchange = () => {
      end.min = start.value;
      if (!end.value || end.value < start.value) end.value = start.value;
    };
    const controls = node(form, "div", "", "event-controls");
    const tentative = node(controls, "label");
    const approx = node(tentative, "input");
    approx.type = "checkbox";
    approx.checked = true;
    node(tentative, "span", t("Tentative", "Предварительно"));
    node(controls, "button", t("Add to family calendar", "В семейный календарь"), "primary").type =
      "submit";
    form.onsubmit = (e) => {
      e.preventDefault();
      const plan = {
        name: title.value.trim(),
        a: day(item.year, start.value),
        b: day(item.year, end.value),
        c: 0,
        kind: approx.checked ? 1 : 0,
        category: 4,
      };
      if (!plan.name || !validRange(plan, item.year)) {
        editor.querySelector("[role=alert]").textContent =
          t("Check the title and dates for ", "Проверьте название и даты за ") +
          item.year;
        return;
      }
      commit(() => store.change(item, item, {plan, familyEvent:true}));
    };
  }
  function responses(item) {
    return (state.family.responses || []).filter(r => r.wish === item.id);
  }
  function familyActions(parent, item) {
    if (item.visibility !== "family") return;
    const own = item.owner === uid;
    const rows = responses(item);
    if ((own || viewer) && !rows.length) return;
    const panel = node(parent,"section","","responses");
    for (const [kind,label] of [
      ["support",t("Support","Поддержать")],
      ["join",t("Me too","Я тоже хочу")],
      ["help",t("Offer help","Помочь")],
    ]) {
      const replies = rows.filter(r=>r.kind===kind);
      const mine = replies.find(r=>r.by===uid);
      if (!own && !viewer && (!item.doneAt || kind==="support" || mine)) {
        const toggle = button(panel,label,()=>{
          if (kind==="help" && !mine) {
            offer.hidden = !offer.hidden;
            if (!offer.hidden) note.focus();
            return;
          }
          commit(()=>store.respond(item.id,kind,!mine));
        });
        toggle.setAttribute("aria-pressed",String(!!mine));
        actionIcon(toggle,kind,label,label);
      }
      const visible = replies.filter(r=>r.by!==uid || r.note);
      if (visible.length) {
        const summary = node(panel,"div","","response-summary");
        const text = kind==="support" ? t("Support","Поддержка") :
          kind==="join" ? t("Me too","Тоже хотят") : t("Offered help","Предложили помощь");
        node(summary,"b",text+" · ");
        node(summary,"span",visible.map(r=>(r.by===uid?t("You","Вы"):name(r.by))+(r.note?" — "+r.note:"")).join(", "));
      }
    }
    const offer = node(panel,"div","","offer");
    offer.hidden = true;
    const note = node(offer,"input");
    note.type = "text";
    note.maxLength = 120;
    note.placeholder = t("How can you help?", "Чем можете помочь?");
    note.setAttribute("aria-label",note.placeholder);
    const send = button(offer,t("Offer to family","Предложить семье"),()=>
      commit(()=>store.respond(item.id,"help",true,note.value)), "primary");
    note.onkeydown = e => {
      if (e.key==="Enter" && !e.isComposing) { e.preventDefault(); send.click(); }
    };
  }
  function showPhoto(scene,photo) {
    if (!photo?.startsWith("data:image/jpeg;base64,")) return;
    scene.replaceChildren();
    const pic = node(scene,"img","","memory-photo");
    pic.alt = t("Memory","Воспоминание");
    pic.draggable = false;
    pic.src = photo;
  }
  function stamp(parent,item) {
    const date = memoryDate(item);
    const text = new Intl.DateTimeFormat(t("en","ru"),{dateStyle:"medium"}).format(new Date(date+"T12:00:00"));
    node(parent,"time",text).dateTime = date;
  }
  function story(items) {
    const slides = items.slice().sort((a,b)=>memoryDate(a).localeCompare(memoryDate(b)));
    const title = t("Year in wishes","Год в желаниях")+" · "+year;
    popup(title,!contextual);
    editor.classList.add("story");
    const stage = node(editor,"div","","story-stage");
    stage.setAttribute("aria-live","polite");
    const controls = node(editor,"footer");
    let current = 0;
    const back = button(controls,"←",()=>display(current-1));
    back.setAttribute("aria-label",t("Previous wish","Предыдущее желание"));
    const count = node(controls,"span");
    const next = button(controls,"→",()=>display(current+1));
    next.setAttribute("aria-label",t("Next wish","Следующее желание"));
    function display(index) {
      if (index<0 || index>=slides.length) return;
      current = index;
      stage.replaceChildren();
      const item = slides[index];
      const face = node(stage,"div","","face");
      const art = node(face,"div","","scene");
      sparks(art,12,index);
      tintFace(face,art,item.icon);
      if (item.photo) showPhoto(art,item.photo);
      stamp(face,item);
      node(face,"strong",item.title);
      if (item.owner!==uid) node(face,"small",name(item.owner));
      back.disabled = index===0;
      next.disabled = index===slides.length-1;
      count.textContent = (index+1)+" / "+slides.length;
    }
    const keys = e => {
      if (e.key==="ArrowLeft") back.click();
      if (e.key==="ArrowRight") next.click();
    };
    editor.addEventListener("keydown",keys);
    editor.addEventListener("close",()=>editor.removeEventListener("keydown",keys),{once:true});
    let start;
    stage.onpointerdown = e=>start=e.clientX;
    stage.onpointerup = e=>{
      if (Math.abs(start-e.clientX)>45) display(current+(start>e.clientX?1:-1));
    };
    display(0);
  }
  function edit(item, source, visibility = tab) {
    const writable = !viewer && (!item || item.owner === uid);
    const heading = item ? (writable ? t("Edit wish", "Изменить желание") : name(item.owner)) : t("New wish", "Новое желание");
    popup(heading, !contextual && (!!item || quick.isConnected));
    editor.classList.add("compose");
    const form = node(editor, "form");
    const preview = node(form, "div", "", "preview face");
    const picture = button(preview, "", togglePicker, "picture");
    picture.disabled = !writable;
    picture.setAttribute("aria-label", t("Change icon", "Изменить иконку"));
    const art = node(picture, "span", "", "scene");
    sparks(art);
    if (writable) picture.title = picture.getAttribute("aria-label");
    const input = node(preview, "textarea");
    input.enterKeyHint = "done";
    input.rows = 1;
    input.onkeydown = event => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        if (writable && !actions.classList.contains("changed")) form.requestSubmit();
      }
    };
    input.placeholder = t("I want to…", "Я хочу…");
    input.setAttribute("aria-label", t("Wish", "Желание"));
    input.maxLength = 100;
    input.required = true;
    input.value = item?.title || source?.plan.name || "";
    input.readOnly = !writable;
    let choice = item?.icon;
    let updateActions, getDate, photo = item?.photo || null, ime = false;
    let finishEdit = action => action();
    const cleanTitle = () => input.value.trim().replace(/[\r\n]+/g," ");
    const resizeText = new ResizeObserver(() => {
      if (input.isConnected && input.clientWidth) {
        input.style.height = "auto";
        input.style.height = input.scrollHeight + "px";
      }
    });
    resizeText.observe(preview);
    panelLife.signal.addEventListener("abort", () => resizeText.disconnect(), { once: true });
    const search = node(form, "input");
    search.type = "search";
    search.hidden = true;
    search.placeholder = t("Search icons", "Поиск иконок");
    search.setAttribute("aria-label", search.placeholder);
    const gallery = node(form, "div", "", "icons");
    const message = node(form, "small", "", "iconStatus");
    const loader = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting && entry.target === gallery.lastElementChild))
        appendIcons();
    }, {root:gallery, rootMargin:"0px 0px 160px"});
    // Release distant image data while retaining button geometry and keyboard order.
    const nearby = new IntersectionObserver(entries => {
      for (const {target, isIntersecting} of entries) {
        if (!target.isConnected) continue;
        if (!isIntersecting) target.replaceChildren();
        else if (!target.firstChild) image(target, target.getAttribute("aria-label"));
      }
    }, {root:gallery, rootMargin:"1200px 0px"});
    function stopLoading() {
      loader.disconnect();
      nearby.disconnect();
    }
    panelLife.signal.addEventListener("abort", stopLoading, {once:true});
    message.setAttribute("role","status");
    function togglePicker() {
      search.hidden = !search.hidden;
      search.value = "";
      select();
      if (!search.hidden) { editor.scrollTop = 0; search.focus(); }
      else picture.focus();
    }
    editor.querySelector(".close").onclick = () => {
      if (!search.hidden) togglePicker();
      else editor.close();
    };
    let offset = 0, results = [], best, manual = false;
    function select() {
      const ranked = [suggest(input.value), ...Object.keys(icons)];
      best = input.value.trim() ? ranked[0] : "hot-air-balloon";
      const key = choice || best;
      updateActions?.();
      if (art.dataset.icon !== key) {
        art.dataset.icon = key;
        art.querySelector("img")?.remove();
        tintFace(preview, art, key);
      }

      const query = search.value.trim();
      const expanded = !search.hidden;
      results = query ? searchIcons(query) : [...new Set([key, ...ranked])];
      message.textContent = results.length
        ? ""
        : t(
            "No matches. Try another word.",
            "Ничего не найдено. Попробуйте другое слово.",
          );
      gallery.hidden = !expanded;

      picture.setAttribute("aria-expanded", String(expanded));
      form.classList.toggle("picking", expanded);
      editor.querySelector("h3").textContent = expanded ? t("Choose an icon", "Выберите иконку") : heading;
      if (!expanded) {
        input.style.height = "auto";
        input.style.height = input.scrollHeight + "px";
      }
      editor.setAttribute("aria-label", editor.querySelector("h3").textContent);
      stopLoading();
      gallery.replaceChildren();
      if (!expanded) return;
      offset = 0;
      gallery.scrollTop = 0;
      appendIcons();
    }
    function appendIcons() {
      loader.disconnect();
      const end = Math.min(offset + 36, results.length);
      for (; offset < end; offset++) {
        const key = results[offset];
        const b = button(gallery, "", () => {
          choice = key;
          manual = true;
          search.hidden = true;
          search.value = "";
          select();
          celebrate(art, 12);
          input.focus();
        });
        b.setAttribute("aria-pressed", key === (choice || best));
        b.setAttribute("aria-label", key);
        b.title = key;
        if (offset < 36) image(b, key);
        nearby.observe(b);
        if (!writable) {
          b.disabled = true;
          break;
        }
      }
      if (offset < results.length && writable) loader.observe(gallery.lastElementChild);
    }
    input.oncompositionend = () => { ime = false; updateActions?.(); };
    input.oninput = (event) => {
      ime = event.isComposing;
      const original = item && input.value === item.title;
      if (!manual) choice = original ? item.icon : undefined;
      select();
    };
    search.oninput = () => {
      select();
    };
    search.onkeydown = (e) => {
      if (e.key === "Enter") e.preventDefault();
    };
    select();
    if (!writable) {
      if (state.index.related(item.id, "event").length)
        button(form, t("Linked events", "Связанные события"), () => calendar(item), "row");
      familyActions(form,item);
      if (item.doneAt) stamp(form,item);
      if (item.photo) showPhoto(art,item.photo);
      form.onsubmit = (e) => e.preventDefault();
      return;
    }
    const shared = { checked: item ? item.visibility === "family" : visibility === "family" || state.locked };
    const actions = node(form, "footer");
    const header = editor.querySelector("header");
    const privacy = node(item ? header : actions, "nav", "", "privacy");
    privacy.setAttribute("aria-label", t("Visible to", "Кому видно"));
    for (const [family, label] of [[false, t("Only me", "Только я")], [true, t("Family", "Семья")]]) {
      const option = button(privacy, label, () => {
        shared.checked = family;
        for (const child of privacy.children) child.setAttribute("aria-pressed", String(child === option));
        updateActions?.();
      });
      option.disabled = state.locked;
      option.setAttribute("aria-pressed", String(shared.checked === family));
      if (item) actionIcon(option, family ? "family" : "private", label, label);
    }
    if (item) {
      editor.classList.add("editing");
      header.querySelector(".close").before(privacy);
      const wasShared = item.visibility === "family";
      const warning = node(form, "small", t(
        "Family backups may still contain this wish.",
        "Желание может остаться в семейных резервных копиях.",
      ), "share-warning");
      warning.hidden = true;
      actions.before(warning);
      const status = node(header,"span","","save-state");
      status.setAttribute("role","status");
      header.querySelector(".close").before(status);
      const error = editor.querySelector("[role=alert]");
      let clearStatus;
      const saver = autosave(() => {
        const title = cleanTitle();
        const icon = choice || best;
        if (!title || shared.checked !== wasShared || (title === item.title && icon === item.icon)) return;
        return {...item,title,icon,updatedAt:Date.now()};
      }, async next => {
        await store.change(item,next);
        item = next;
        snapshots.delete(store);
      }, (phase, reason) => {
        clearTimeout(clearStatus);
        status.textContent = phase==="saving" ? t("Saving…","Сохраняю…") :
          phase==="saved" ? t("Saved","Сохранено") : "";
        if (phase==="saved") clearStatus = setTimeout(()=>status.textContent="",1400);
        if (phase==="error") {
          error.textContent = failure(reason);
          button(error,t("Retry","Повторить"),()=>saver.flush());
          button(error,t("Discard changes","Не сохранять"),()=>{saver.stop();editor.close();});
        } else if (phase==="saving") error.replaceChildren();
      });
      let finishing = false, processingPhoto = false;
      async function finish(action,close = false) {
        if (finishing || busy || processingPhoto) return;
        if (close && (!cleanTitle() || shared.checked!==wasShared)) {
          if (!confirm(t("Discard unsaved changes?","Отменить несохранённые изменения?"))) return;
        } else if (!cleanTitle()) return input.focus();
        finishing = true;
        editor.inert = true;
        const ok = await saver.flush();
        editor.inert = false;
        finishing = false;
        if (ok && form.isConnected) action();
      }
      finishEdit = finish;
      const unload = e => {
        if (!form.isConnected) return;
        if (status.textContent===t("Saving…","Сохраняю…") || cleanTitle()!==item.title ||
            (choice||best)!==item.icon || shared.checked!==wasShared) {
          e.preventDefault();
          e.returnValue = true;
        }
      };
      window.addEventListener("beforeunload",unload);
      panelLife.signal.addEventListener("abort",()=>{
        saver.stop();
        clearTimeout(clearStatus);
        window.removeEventListener("beforeunload",unload);
      },{once:true});
      exitEdit = () => finish(() => {
        editor.close();
        leave();
      },true);
      function closeEdit() { finish(()=>editor.close(),true); }
      editor.querySelector(".close").onclick = () => {
        if (!search.hidden) togglePicker();
        else closeEdit();
      };
      const menu = node(actions,"div","","wish-menu");
      menu.popover = "auto";
      const more = button(actions,"•••",()=>{
        menu.showPopover();
        const rect = more.getBoundingClientRect();
        menu.style.left = Math.max(6,Math.min(innerWidth-menu.offsetWidth-6,rect.left))+"px";
        menu.style.top = Math.max(6,rect.top-menu.offsetHeight-6)+"px";
      },"more");
      more.setAttribute("aria-label",t("More actions","Другие действия"));
      more.setAttribute("aria-expanded","false");
      menu.ontoggle = ()=>more.setAttribute("aria-expanded",String(menu.matches(":popover-open")));
      if (!item.doneAt && active.length>1) {
        const sizes = node(menu,"div","","presets");
        for (const [value,label] of [[1,t("Small","Маленькая")],[3,t("Medium","Средняя")],[6,t("Large","Большая")]]) {
          const option = button(sizes,label,()=>{
            menu.hidePopover();
            finish(()=>{
              resetCuts?.();
              if (value===item.size) { editor.close(); render(); return; }
              commit(()=>store.change(item,{...item,size:value,updatedAt:Date.now()}));
            });
          });
          option.setAttribute("aria-pressed",String(item.size===value));
        }
      }
      if (swapCards && !item.doneAt) {
        const swap = node(menu,"select","","swap");
        const label = t("Swap places with…","Поменять местами с…");
        swap.setAttribute("aria-label",label);
        swap.add(new Option(label,""));
        swap.options[0].disabled = true;
        for (const other of active)
          if (other.id!==item.id) swap.add(new Option(other.title,other.id));
        swap.onchange = () => {
          const target = swap.value;
          swap.value = "";
          menu.hidePopover();
          finish(()=>{
            swapCards?.(item.id,target);
            editor.close();
          });
        };
      }
      const remove = button(menu,"",()=>{
        menu.hidePopover();
        if (confirm(t("Delete this wish?","Удалить желание?")))
          finish(()=>commit(()=>store.change(item,null)));
      },"delete");
      const deleteLabel = t("Delete wish","Удалить желание");
      actionIcon(remove,"trash",deleteLabel,deleteLabel);
      const count = state.index.related(item.id,"event").length;
      const plan = button(actions,"",()=>finish(()=>calendar(item,!count)),"row plan");
      const planLabel = count ? t("Events","События")+" · "+count : t("Plan","Запланировать");
      actionIcon(plan,"calendar",planLabel,planLabel);
      const prompt = node(form,"div","","fulfil");
      prompt.hidden = true;
      const label = item.doneAt ? t("Return to board","Вернуть на доску") : t("Mark fulfilled","Сбылось!");
      const complete = button(actions,"",()=>finish(()=>{
        privacy.inert = preview.inert = true;
        actions.hidden = true;
        prompt.hidden = false;
        dismiss.focus();
      }),"complete");
      actionIcon(complete,item.doneAt?"restore":"complete",label,label);
      node(prompt,"strong",item.doneAt ? (item.photo ? t("Return to the board and remove the photo?", "Вернуть на доску и удалить фото?") : t("Return to the board?","Вернуть на доску?")) :
        t("When did it come true?","Когда сбылось?"));
      const dismiss = button(prompt,t("Cancel","Отмена"),()=>{
        privacy.inert = preview.inert = false;
        prompt.hidden = true;
        actions.hidden = false;
        complete.focus();
      });
      button(prompt,item.doneAt ? t("Restore","Вернуть") :
        t("Yes, it did!","Да, сбылось!"),()=>saveWish(true),"primary");
      const memory = node(item.doneAt ? form : prompt,"div","","memory-fields");
      if (item.doneAt) actions.before(memory);
      else dismiss.before(memory);
      const date = node(memory,"input");
      date.type = "date";
      date.required = true;
      date.max = dateKey(new Date());
      date.value = item.doneAt ? memoryDate(item) : date.max;
      date.setAttribute("aria-label",t("Date fulfilled","Дата исполнения"));
      date.onchange = () => {
        if (!date.reportValidity()) return;
        if (item.doneAt) finish(()=>commit(()=>store.change(item,{...item,doneDate:date.value,
          doneAt:new Date(date.value+"T12:00:00").getTime(),updatedAt:Date.now()})));
      };
      const upload = node(memory,"input");
      upload.hidden = true;
      upload.type = "file";
      upload.accept = "image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif";
      const pick = button(memory,"",()=>upload.click());
      const drop = button(memory,"×",()=>{
        if (item.doneAt) finish(()=>commit(()=>store.change(item,{...item,photo:null,updatedAt:Date.now()})));
        else { photo = null; photoLabel(); }
      });
      drop.setAttribute("aria-label",t("Remove photo","Убрать фото"));
      function photoLabel() {
        pick.textContent = photo ? t("Replace photo","Заменить фото") : t("Add photo","Добавить фото");
        drop.hidden = !photo;
        memory.querySelector("img")?.remove();
        if (photo) {
          const thumb = node(memory,"img");
          thumb.src = photo;
          thumb.alt = "";
          pick.before(thumb);
        }
      }
      photoLabel();
      upload.onchange = async () => {
        const file = upload.files[0];
        if (!file) return;
        upload.value = "";
        processingPhoto = true;
        form.inert = header.inert = true;
        try {
          const result = await memoryPhoto(file);
          processingPhoto = false;
          if (!form.isConnected || !editor.open) return;
          if (item.doneAt) finish(()=>commit(()=>store.change(item,{...item,photo:result,updatedAt:Date.now()})));
          else { photo = result; photoLabel(); }
        } catch {
          error.textContent = t("Choose a JPEG, PNG or WebP up to 25 MB.","Выберите JPEG, PNG или WebP до 25 МБ.");
        } finally {
          processingPhoto = false;
          form.inert = header.inert = false;
        }
      };
      getDate = () => {
        if (!date.reportValidity()) { date.focus(); return; }
        return date.value;
      };
      familyActions(form,item);
      const feedback = form.querySelector(".responses");
      if (feedback) actions.before(feedback);
      button(actions,t("Cancel","Отмена"),()=>{
        shared.checked = wasShared;
        for (const [i,option] of [...privacy.children].entries())
          option.setAttribute("aria-pressed",String(i===Number(wasShared)));
        updateActions();
      },"discard");
      updateActions = () => {
        actions.classList.toggle("changed",shared.checked!==wasShared);
        warning.hidden = !wasShared || shared.checked;
        if (!ime) saver.schedule();
      };
    }
    const save = node(actions, "button", item ? t("Save", "Сохранить") : t("Add wish", "Добавить"), "primary");
    save.type = "submit";
    form.onsubmit = (e) => {
      e.preventDefault();
      if (actions.hidden || !search.hidden) return;
      if (!item || actions.classList.contains("changed")) finishEdit(()=>saveWish(false));
      else finishEdit(()=>editor.close());
    };
    function saveWish(changeStatus) {
      if (!input.value.trim()) return input.focus();
      const now = Date.now();
      const fulfilledDate = changeStatus && !item.doneAt ? getDate() : null;
      if (changeStatus && !item.doneAt && !fulfilledDate) return;
      const next = {
        ...(item || {
          id: crypto.randomUUID(),
          type: "wish",
          year,
          owner: uid,
          size: 3,
          createdAt: now,
        }),
        title: cleanTitle(),
        icon: choice || best,
        visibility: shared.checked ? "family" : "private",
        doneAt: changeStatus ? (item.doneAt ? null : new Date(fulfilledDate+"T12:00:00").getTime()) : item?.doneAt ?? null,
        ...(changeStatus ? {doneDate:fulfilledDate,photo:fulfilledDate ? photo : null} : {}),
        updatedAt: now,
      };
      commit(async () => {
        await store.change(
          item,
          next,
          source ? { eventId: source.id } : undefined,
        );
        if (!shared.checked && tab === "family") tab = "all";
        if (shared.checked && tab === "private") tab = "all";
        fulfilledNow = changeStatus && !item.doneAt;
        if (changeStatus && item.doneAt) {
          tab = "all";
          revealWish = item.id;
        } else if (changeStatus && active.length === 1 && page === 0) {
          tab = "fulfilled";
        } else if (!item && tab === "fulfilled") tab = "all";
        page = 0;
      });
    }
    if (!item) input.focus();
  }
  function place(boxes) {
    for (const box of boxes) {
      const cell = nodes.get(box.id);
      Object.assign(cell.style, {
        left: box.x + "px",
        top: box.y + "px",
        width: box.width + "px",
        height: box.height + "px",
      });
    }
  }
  function pack(items) {
    const width = board.clientWidth, height = board.clientHeight;
    const boxes = layout(items, width, height);
    place(boxes);
    if (viewer || tab === "fulfilled" || boxes.length < 2) return;
    const cuts = dividers(boxes);
    const total = cut => cut.axis === "x" ? width : height;
    // Store proportions for this arrangement only. No wish content or IDs on disk.
    const signature = JSON.stringify([uid,year,tab,items.map(w => [w.id,w.size]),
      cuts.map(c => [c.axis,c.before.map(b=>b.id),c.after.map(b=>b.id)])]);
    let hash = 0;
    for (const ch of signature) hash = Math.imul(31,hash) + ch.charCodeAt(0) | 0;
    const key = "wish-splits:" + hash;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
    // Replay in move order so neighbouring dividers can make room for each other.
    for (const [id,ratio] of Object.entries(saved)) {
      const cut = cuts[Number(id.slice(1))];
      if (cut && Number.isFinite(ratio)) cut.move(ratio * total(cut));
    }
    const draws = [];
    function draw() {
      place(boxes);
      for (const update of draws) update();
    }
    function save(cut) {
      const id = "d" + cuts.indexOf(cut);
      delete saved[id];
      saved[id] = cut.position / total(cut);
      try { localStorage.setItem(key, JSON.stringify(saved)); } catch {}
    }
    resetCuts = () => {
      try { localStorage.removeItem(key); } catch {}
    };
    function bindDrag(target, cut) {
      target.onpointerdown = e => {
        if (e.button || !e.isPrimary || busy || dragging) return;
        target.setPointerCapture(e.pointerId);
        dragging = true;
        version++;
        let origin;
        target.onpointermove = move => {
          if (move.pointerId !== e.pointerId) return;
          const dx = move.clientX - e.clientX, dy = move.clientY - e.clientY;
          if (origin == null) {
            if (Math.max(Math.abs(dx),Math.abs(dy)) < 3) return;
            origin = cut.position;
            cut.bar.classList.add("moving");
          }
          cut.move(origin + (cut.axis === "x" ? dx : dy));
          draw();
        };
        target.onlostpointercapture = event => {
          if (event.pointerId !== e.pointerId) return;
          dragging = false;
          target.onpointermove = target.onlostpointercapture = target.onpointercancel = null;
          if (origin != null) {
            cut.bar.classList.remove("moving");
            save(cut);
            target.dataset.dragged = "yes";
            setTimeout(() => delete target.dataset.dragged, 0);
          }
          if (board.clientWidth !== width || board.clientHeight !== height) render();
        };
        target.onpointercancel = () => {
          if (origin == null) return;
          cut.move(origin);
          cut.bar.classList.remove("moving");
          origin = null;
          draw();
        };
      };
    }
    for (const cut of cuts) {
      const vertical = cut.axis === "x";
      const bar = cut.bar = node(board,"div","","divider " + cut.axis);
      bar.tabIndex = 0;
      bar.setAttribute("role","separator");
      bar.setAttribute("aria-orientation",vertical ? "vertical" : "horizontal");
      bar.title = vertical ? t("Adjust width","Изменить ширину") : t("Adjust height","Изменить высоту");
      bar.setAttribute("aria-label",bar.title);
      draws.push(() => {
        bar.style[vertical ? "left" : "top"] = cut.position + "px";
        bar.style[vertical ? "top" : "left"] = cut.start + 12 + "px";
        bar.style[vertical ? "height" : "width"] = Math.max(0,cut.end-cut.start-24) + "px";
        for (const [name,value] of [["min",cut.min],["max",cut.max],["now",cut.position]])
          bar.setAttribute("aria-value"+name,String(Math.round(100*value/total(cut))));
      });
      function step(delta) {
        cut.move(cut.position + delta);
        draw();
        save(cut);
      }
      bar.onkeydown = e => {
        const keys = vertical ? ["ArrowLeft","ArrowRight"] : ["ArrowUp","ArrowDown"];
        if (!keys.includes(e.key)) return;
        e.preventDefault();
        step((e.key === keys[0] ? -1 : 1) * (e.shiftKey ? 1 : 12));
      };
      const menu = node(board,"div","","sizes split-menu");
      menu.popover = "auto";
      button(menu,vertical ? "←" : "↑",()=>step(-16));
      button(menu,t("Auto","Авто"),()=>{ resetCuts(); render(); });
      button(menu,vertical ? "→" : "↓",()=>step(16));
      bar.onclick = e => {
        if (bar.dataset.dragged) return;
        menu.showPopover();
        menu.style.left = Math.max(6,Math.min(innerWidth-menu.offsetWidth-6,e.clientX-menu.offsetWidth/2))+"px";
        menu.style.top = Math.max(6,e.clientY-menu.offsetHeight-10)+"px";
      };
      bindDrag(bar,cut);
    }
    swapCards = arrange(boxes,nodes,"wish-order:"+hash,draw,start => {
      if (start && (busy || dragging)) return false;
      dragging = start;
      if (start) version++;
      else if (board.clientWidth !== width || board.clientHeight !== height) render();
      return true;
    }, t("Drag to swap · Alt + arrows","Перетащите для обмена · Alt + стрелки"));
    draw();
  }
  function tintFace(face, scene, key) {
    scene.dataset.icon = key;
    face.classList.toggle("lagoon", ["coral-atoll", "island", "sailboat"].includes(key));
    tintArtwork(face, image(scene, key), key);
  }
  function card(item) {
    const cell = node(board, "div", "", "cell");
    nodes.set(item.id, cell);
    const face = node(cell, "div", "", "face");
    if (item.title.length > 32) face.classList.add("long");
    const open = button(face, "", e => { if (!e.detail || !open.dataset.dragged) edit(item); }, "open");
    const scene = node(open, "span", "", "scene");
    if (!item.doneAt && active.length <= 12)
      sparks(scene, active.length > 4 ? 4 : 9, [...item.icon].reduce((n,c)=>n+c.charCodeAt(0),0)%37);
    tintFace(face, scene, item.icon);
    node(open, "strong", item.title);
    open.setAttribute("aria-label", item.title);
    const author = item.owner === uid ? "" : name(item.owner);
    if (item.visibility === "private" && tab !== "private") {
      const lock = node(open, "span", "", "private-mark");
      glyph(lock, "private", 17);
      lock.title = t("Only me", "Только я");
      open.setAttribute("aria-description", lock.title);
    }
    if (item.doneAt) {
      if (item.photo) showPhoto(scene,item.photo);
      stamp(node(open,"small",author ? author+" · " : ""),item);
      return;
    }
    const linked = state.index.related(item.id, "event");
    const details = author ? [author] : [];
    if (linked.length) details.push(eventDate(linked[0].item) +
      (linked.length > 1 ? " +" + (linked.length - 1) : ""));
    const feedback = responses(item);
    if (feedback.length) details.push(t("Responses","Отклики")+" · "+feedback.length);
    if (details.length) node(open, "small", details.join(" · "));
  }
  function render() {
    cleanup();
    for (const box of [tabs, board]) box.replaceChildren();
    for (const child of [...footer.children]) if (child !== quick) child.remove();
    if (state.locked || viewer || contextual) quick.remove();
    const all = [...state.personal, ...state.shared]
      .filter((w) => w.year === year)
      .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    const done = all.filter(w => w.doneAt).sort((a, b) => b.doneAt - a.doneAt);
    const pending = all.filter(w => !w.doneAt);
    const home = viewer ? "family" : "all";
    if (tab === "fulfilled" && !done.length) tab = home;
    if (!pending.length && done.length) tab = "fulfilled";
    if (previousTab !== tab) {
      syncAudience();
      previousTab = tab;
    }
    tabs.hidden = viewer && !done.length;
    for (const [id, label] of [
      ["all", t("All", "Все")],
      ["private", t("Private", "Личные")],
      ["family", t("Shared", "Общие")],
      ["fulfilled", t("Fulfilled", "Сбывшиеся")],
    ]) {
      if (viewer && id !== "family" && id !== "fulfilled") continue;
      if (id === "fulfilled" && !done.length) continue;
      if (id !== "fulfilled" && done.length && !pending.length) continue;
      const b = button(tabs, label, () => {
        tab = id;
        page = 0;
        render();
      });
      if (id === "fulfilled") node(b, "span", String(done.length), "total");
      b.setAttribute("aria-pressed", String(id === tab));
    }
    const live = tab === "fulfilled" ? done
      : pending.filter(w => tab === "all" || w.visibility === tab);
    const count = Math.max(
      4,
      Math.floor(board.clientWidth / 124) *
        Math.floor(board.clientHeight / 137),
    );
    const pages = Math.max(1, Math.ceil(live.length / count));
    if (revealWish) {
      const index = live.findIndex(w => w.id === revealWish);
      if (index >= 0) page = Math.floor(index / count);
      revealWish = null;
    }
    page = Math.min(page, pages - 1);
    active = live.slice(page * count, (page + 1) * count);
    if (!all.length && !contextual && !viewer && !state.locked && !draft.value) {
      tab = "all";
      quick.remove();
      edit();
      editor.classList.add("first");
      editor.querySelector("textarea").placeholder = t(
        "What would you love to do this year?",
        "Чего хочется в этом году?",
      );
      return;
    }
    if (!active.length) {
      const empty = node(board, "div", "", "empty");
      const sky = node(empty, "div", "", "sky");
      sparks(sky);
      image(sky, "hot-air-balloon");
      node(
        empty,
        "h3",
        viewer || tab === "family"
            ? t("No shared wishes yet", "Семейных желаний пока нет")
            : t("No personal wishes here yet", "Личных желаний здесь пока нет"),
      );
      if (!viewer && !state.locked)
        node(
          empty,
          "p",
          t("Write your first wish below.", "Напишите первое желание внизу."),
        );
    }

    dialog.classList.toggle("single", active.length === 1);
    for (const item of active) card(item);
    if (tab==="fulfilled" && done.length) {
      const replay = button(board,"",()=>story(done),"replay");
      actionIcon(replay,"complete",t("Year in wishes","Год в желаниях"),t("Year in wishes","Год в желаниях"));
    }
    if (pages > 1)
      button(footer, page + 1 + " / " + pages + " →", () => {
        page = (page + 1) % pages;
        render();
      });
    if (!viewer) {
      if (state.locked)
        button(footer, t("Unlock private wishes", "Открыть личные"), recovery, "warning");
      if (!contextual && !state.locked) {
        if (!quick.isConnected) footer.append(quick);
      } else if (!state.locked || tab === "family") {
        button(footer, t("＋ Add wish", "＋ Желание"), () => edit(), "primary");
      }
    }
    pack(active);
  }
  function leave() {
    if (busy || !host.isConnected) return;
    if (editor.open && exitEdit) return exitEdit();
    if (contextual) dialog.close();
    else dispose();
  }
  function escape(event) {
    if (root.querySelector(".sizes:popover-open,.wish-menu:popover-open")) return;
    if (event.key !== "Escape" || busy || event.isComposing ||
        document.querySelector("dialog[open]") || document.querySelector(".settings-dialog[open]")) return;
    if (event.target !== host && event.target?.shadowRoot?.querySelector("dialog[open]")) return;
    event.preventDefault();
    event.stopPropagation();
    if (editor.open) editor.querySelector(".close")?.click();
    else leave();
  }
  if (contextual) bindDialog(dialog, leave);
  else window.addEventListener("keydown", escape);
  bindDialog(editor, () => {
    if (busy) return;
    if (editor.querySelector(".wish-menu:popover-open")) { editor.querySelector(".wish-menu").hidePopover(); return; }
    editor.querySelector(".close")?.click();
  });
  editor.onclose = () => {
    if (editor.open) return;
    clearPanel();
    editor.replaceChildren();
    if (editor.classList.contains("first")) return leave();
    if (resizedWhileEditing && !busy && state && host.isConnected) render();
    resizedWhileEditing = false;
    if (!dialog.inert) refresh();
  };
  const timer = setInterval(() => {
    if (!document.hidden) refresh();
  }, 20000);
  const reload = () => refresh();
  window.addEventListener("focus", reload);
  function dispose() {
    clearInterval(timer);
    window.removeEventListener("focus", reload);
    window.removeEventListener("keydown", escape);
    cleanup();
    observer.disconnect();
    topObserver.disconnect();
    viewport?.removeEventListener("resize", fitKeyboard);
    viewport?.removeEventListener("scroll", fitKeyboard);
    clearPanel();
    if (editor.open) editor.close();
    host.remove();
    if (!contextual) {
      document.body.classList.remove("wishes-view");
      // Calendar measurements can be stale after a reload or orientation change.
      requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    }
    onExit();
  }
  if (contextual) {
    dialog.onclose = dispose;
    dialog.showModal();
  } else dialog.focus({ preventScroll: true });
  // The board can render before the search index or device sync finishes.
  const cached = snapshots.get(store);
  if (cached && !eventId) {
    state = cached;
    render();
  } else alert.textContent = t("Loading…", "Загрузка…");
  if (!state || !editor.open) refresh(!state);
  return leave;
}
