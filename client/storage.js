const transport = globalThis.planimo?.transport ?? fetch;
import { changes } from "../shared/events.js";
import { D, year, setYear, $, board, form, mobile, query, now } from "./common.js";
let render, refreshPlans;
import { state, mobileKey } from "./state.js";

import { demo } from "../shared/local.js";
const key = "family-sketch-" + year;
let historyStack = [];
const localFile = location.protocol === "file:";
let api = (globalThis.planimo?.api ?? "/api/") + year;
let revision = 0,
  pending = Promise.resolve(),
  failed = false,
  waiting = 0;
function warn(message) {
  const box = $("#notice");
  box.textContent = message;
  box.hidden = false;
}
function fail(message) {
  failed = true;
  board.inert =
    $("#mobileDays").inert =
    $("#mobileMonth").inert =
    $("#mobileQuick").inert =
      true;
  $("header").inert = true;
  form.hidden = true;
  warn(message);
}
function identify(list) {
  for (const p of list) p.id ??= crypto.randomUUID();
}
let saved = [],
  offline = false;
const draft = globalThis.planimo?.viewer ? null : globalThis.planimo?.draft;
async function defer(snapshot) {
  await draft(year, { revision, saved, plans: snapshot });
  offline = true;
  warn(
    "Нет связи. Правки зашифрованы на этом устройстве и ожидают синхронизации.",
  );
}
async function reconnect() {
  if (!offline || waiting || failed || !navigator.onLine) return;
  const res = await transport(api).catch(() => null);
  if (!res || waiting || !offline || failed) return;
  if ([401, 403].includes(res.status)) return location.reload();
  if (!res.ok) return;
  offline = false;
  $("#notice").hidden = true;
  enqueue(state.plans);
}
window.addEventListener("online", reconnect);
if (draft) setInterval(reconnect, 10000);
function save(before) {
  identify(state.plans);
  refreshPlans(before);
  if (localFile) {
    try {
      localStorage.setItem(key, JSON.stringify(state.plans));
    } catch {
      warn("Не удалось сохранить изменения в браузере.");
    }
    return;
  }
  enqueue(state.plans);
}
// A merge includes every edit queued so far. Older snapshots must never
// run against the new baseline, or they could undo incoming changes.
let generation = 0;
function notifyCalendar() {
  window.dispatchEvent(new CustomEvent("hourzo-calendar", {detail:{year,plans:state.plans}}));
}
function enqueue(snapshot) {
  const queued = generation;
  waiting++;
  pending = pending
    .then(() => {
      if (!failed && queued === generation) return persist(snapshot, 3);
    })
    .catch(() =>
      recover("Правки ещё не сохранены. Проверь соединение с календарём."),
    )
    .finally(() => waiting--);
}
async function persist(snapshot, retries) {
  const patch = changes(saved, snapshot);
  if (!patch.upsert.length && !patch.remove.length) {
    if (draft) await draft(year, null);
    if (offline) {
      offline = false;
      $("#notice").hidden = true;
    }
    return;
  }
  if (draft && (offline || !navigator.onLine)) return defer(snapshot);
  const res = await transport(api, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ format: 3, revision, ...patch }),
  }).catch((e) => {
    if (draft && e instanceof TypeError) return null;
    throw e;
  });
  if (!res) return defer(snapshot);
  if (res.status === 409) {
    if (!retries)
      return recover("Календарь снова изменился. Твои правки остались здесь.");
    if (!(await mergeLatest(false)))
      return recover(
        "Одни и те же события изменены с двух сторон. Нажми «Повторить», чтобы проверить правки.",
      );
    return persist(state.plans, retries - 1);
  }
  if (!res.ok) throw Error();
  revision = (await res.json()).revision;
  saved = snapshot;
  notifyCalendar();
  if (draft) await draft(year, null).catch(() => {});
}

// SQLite returns event fields in storage order, which can differ from the editor.
function sameEvent(a, b) {
  if (!a || !b) return a === b;
  const fields = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of fields)
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) return false;
  return true;
}

async function mergeLatest(interactive) {
  const res = await transport(api);
  if (!res.ok) throw Error();
  const remote = await res.json();
  // The editor and drag preview hold a copy indexed by position.
  while (!form.hidden || state.drag)
    await new Promise((resolve) => setTimeout(resolve, 100));
  const local = changes(saved, state.plans);
  const base = new Map(saved.map((p) => [p.id, p]));
  const updates = new Map(local.upsert.map((p) => [p.id, p]));
  const removed = new Set(local.remove);
  const remoteById = new Map(remote.plans.map((p) => [p.id, p]));
  const conflicts = [...updates.keys(), ...removed].filter(
    (id) =>
      !sameEvent(base.get(id), remoteById.get(id)) &&
      !sameEvent(updates.get(id), remoteById.get(id)),
  );
  if (conflicts.length) {
    if (!interactive) return false;
    const names = conflicts.map(
      (id) => (updates.get(id) || base.get(id)).name,
    );
    if (
      !confirm(
        "Изменены с двух сторон — " +
          names.join(", ") +
          ". Сохранить твою версию этих событий?",
      )
    )
      return false;
  }
  const merged = [];
  for (const p of remote.plans) {
    const update = updates.get(p.id);
    if (!removed.has(p.id))
      merged.push(update && !sameEvent(update, p) ? update : p);
    updates.delete(p.id);
  }
  state.plans = merged.concat([...updates.values()]);
  revision = remote.revision;
  saved = remote.plans;
  historyStack = [];
  generation++;
  render();
  return true;
}
function recover(message) {
  fail(message);
  const box = $("#notice");
  const retry = document.createElement("button");
  retry.textContent = "Повторить";
  retry.onclick = async () => {
    retry.disabled = true;
    try {
      if (!(await mergeLatest(true))) return;
      failed =
        board.inert =
        $("header").inert =
        $("#mobileDays").inert =
        $("#mobileMonth").inert =
        $("#mobileQuick").inert =
          false;
      box.hidden = true;
      enqueue(state.plans);
    } catch {
      retry.textContent = "Попробовать ещё раз";
    } finally {
      retry.disabled = false;
    }
  };
  const reload = document.createElement("button");
  reload.textContent = "Отменить мои правки";
  reload.onclick = async () => {
    if (
      confirm("Отменить несохранённые правки и загрузить календарь заново?")
    ) {
      if (draft) await draft(year, null);
      failed = false;
      location.reload();
    }
  };
  box.append(" ", retry, " ", reload);
}
window.onbeforeunload = (e) => {
  if (waiting || (failed && state.plans !== saved)) {
    e.preventDefault();
    e.returnValue = true;
  }
};
async function init(familyButtons) {
  $("#birth").max = year;
  if (mobile.matches || query.has("month")) {
    let savedView;
    try {
      state.allDays =
        localStorage.getItem(mobileKey(year) + ".empty") === "true";
    } catch {}
    if (mobile.matches && !query.has("month")) {
      try {
        savedView = JSON.parse(localStorage.getItem(mobileKey(year)));
      } catch {}
    }
    const month = Number(query.get("month") ?? savedView?.month);
    // Wide enough for the complete poster. Open a month only on explicit navigation.
    const poster = globalThis.planimo && innerWidth >= 600 && !query.has("month");
    state.focus = !poster && ![0, 1].includes(savedView?.overview);
    if (!state.focus) state.view = savedView?.overview ?? 0;
    state.count = 1;
    state.start =
      Number.isInteger(month) && month >= 0 && month < 12
        ? month
        : year === now.getFullYear()
          ? now.getMonth()
          : 0;
  }
  familyButtons($("#people"), state.who, true);

  if (localFile) {
    try {
      state.plans = JSON.parse(localStorage.getItem(key)) || demo(D);
    } catch {}
    warn("Копия в браузере. Для работы с SQLite открой «Наш год.command».");
    identify(state.plans);
    render();
    return;
  }
  $("header").inert = true;
  try {
    let data = globalThis.planimo?.calendarYear?.(year);
    if (!data) {
      const res = await transport(api);
      if (!res.ok) throw Error();
      data = await res.json();
    }
    revision = data.revision;
    if (data.format !== 3) throw Error();
    state.plans = saved = data.plans;
    const unsent = draft ? await draft(year).catch(() => null) : null;
    if (unsent && JSON.stringify(unsent.plans) === JSON.stringify(data.plans)) {
      await draft(year, null);
    } else if (unsent) {
      state.plans = unsent.plans;
      saved = unsent.saved;
      revision = unsent.revision;
      enqueue(state.plans);
    }
    render();
    if (
      !mobile.matches &&
      year === now.getFullYear() &&
      Number(query.get("month")) === now.getMonth() &&
      query.has("month")
    )
      $("#board .today")?.scrollIntoView({ block: "center", inline: "center" });
    $("header").inert = false;
    window.dispatchEvent(new Event("hourzo-ready"));
  } catch {
    fail("Не удалось открыть календарь. Проверь сервер и обнови страницу.");
  }
}
function commit(next) {
  if (globalThis.planimo?.viewer) return render();
  const before = state.plans;
  historyStack.push(before);
  if (historyStack.length > 100) historyStack.shift();
  state.plans = next;
  save(before);
}
$("#undo").onclick = () => {
  if (historyStack.length) {
    const before = state.plans;
    state.plans = historyStack.pop();
    save(before);
  }
};

export let switchYear;

function startApp(views) {
  ({ render, refreshPlans } = views);
  let initialized = init(views.familyButtons);
  let switching = false;
  if (globalThis.planimo?.calendarYear) {
    const initialYear = year;
    switchYear = (next, params, pop = false) => {
      if (waiting || failed || offline || switching || state.drag || $("#panel").open ||
          !/^20[0-9]{2}$/.test(String(next)))
        return false;
      switching = true;
      // The previous year's cells remain visible while IndexedDB checks drafts.
      board.inert = $("#mobileDays").inert = $("#mobileMonth").inert =
        $("#mobileQuick").inert = true;
      generation++;
      historyStack = [];
      setYear(next, params);
      api = globalThis.planimo.api + year;
      state.mobileDay = undefined;
      state.focus = false;
      state.variant = "";
      state.compare = null;
      $("#year").value = String(year);
      $("#year").dispatchEvent(new Event("refresh-choice"));
      document.title = "Hourzo · " + year;
      if (!pop) history.pushState(null, "", "?" + params);
      globalThis.planimo.rememberYear(year);
      initialized = init(views.familyButtons).finally(() => {
        switching = false;
        if (!failed) {
          board.inert = $("#mobileDays").inert = $("#mobileMonth").inert =
            $("#mobileQuick").inert = false;
          notifyCalendar();
          window.dispatchEvent(new Event("hourzo-sync"));
        }
      });
      return true;
    };
    window.addEventListener("popstate", () => {
      const params = new URLSearchParams(location.search);
      const target = params.get("year");
      const next = /^20[0-9]{2}$/.test(target) ? Number(target) : initialYear;
      if (next !== year && !switchYear(next, params, true)) location.reload();
    });
  }
  if (globalThis.planimo) globalThis.planimo.calendarSaved = async () => {
    await initialized;
    await pending;
    if (failed || offline) throw Error("Calendar not synced");
  };
  initialized.then(() => {
    if (localFile) return;
    const ready = () =>
      !switching &&
      !failed &&
      !offline &&
      !waiting &&
      !$("#panel").open &&
      !state.drag &&
      !state.pinned &&
      form.hidden &&
      !document.hidden;
    async function sync() {
      if (!ready()) return;
      const started = generation;
      try {
        const res = await transport(api, {
          headers: { "If-None-Match": '"' + revision + '"' },
        });
        if (globalThis.planimo && [401, 403].includes(res.status))
          return location.reload();
        if (!res.ok) return;
        const data = await res.json();
        if (started === generation && ready() && data.revision > revision) {
          if (JSON.stringify(saved) !== JSON.stringify(data.plans))
            window.dispatchEvent(new Event("hourzo-updated"));
          state.plans = saved = data.plans;
          revision = data.revision;
          historyStack = [];
          render();
          notifyCalendar();
        }
      } catch {}
    }
    if (globalThis.planimo) {
      let live,
        dirty = false,
        refresh = false;
      function flush() {
        if (!ready()) return;
        if (refresh) return location.reload();
        if (dirty) {
          dirty = false;
          sync();
        }
      }
      function connect() {
        live = new WebSocket(globalThis.planimo.api + "live");
        live.onopen = () => {
          dirty = true;
          flush();
        };
        live.onmessage = (event) => {
          if (event.data === "access") {
            live.onclose = null;
            window.onbeforeunload = null;
            document.body.replaceChildren();
            return location.reload();
          }
          if (event.data === "refresh") refresh = true;
          dirty = true;
          flush();
        };
        live.onclose = (event) => {
          if (event.code === 4003) return location.reload();
          setTimeout(connect, 5000);
        };
      }
      if (!globalThis.planimo.preview) connect();
      setInterval(flush, 400);
      setInterval(sync, 60000);
      document.addEventListener("visibilitychange", sync);
    } else setInterval(sync, 3500);
    window.addEventListener("focus", sync);
    window.addEventListener("hourzo-sync", sync);
  });
}

export { revision, startApp, commit, historyStack, waiting, pending, failed };
