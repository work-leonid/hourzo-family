import { reminderPlan } from "./reminder-plan.js";
import {
  dailyBrief,
  moveRemaining,
  scheduleAlerts,
  actionTarget,
  currentRef,
  lookup,
  editReminder,
  stale,
  snooze,
} from "./reminder-actions.js";
import {
  consumeClick,
  clearAlerts,
  readAlerts,
  writeAlerts,
} from "./push-store.js";

const exclusive = (fn) => navigator.locks.request("hourzo-alerts", fn);
const keyBytes = (key) =>
  Uint8Array.from(
    atob(key.replaceAll("-", "+").replaceAll("_", "/") + "="),
    (c) => c.charCodeAt(0),
  );

// A previously sent push can arrive after the session was revoked. Drop the
// local lookup and dismiss displayed notifications as well as unsubscribing.
async function removeLocalAlerts() {
  await clearAlerts();
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return;
  const notices = await registration.getNotifications?.().catch(() => []);
  for (const notice of notices || []) {
    if (notice.tag?.startsWith("hourzo-")) notice.close();
  }
  const sub = await registration.pushManager?.getSubscription();
  await sub?.unsubscribe();
}

export async function signOutAlerts() {
  if (navigator.locks && navigator.serviceWorker)
    await exclusive(removeLocalAlerts);
}

export function pushClient(session, lang) {
  const device = session.device.info.id;
  const supported =
    "PushManager" in window &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    !!navigator.locks;
  let timer;
  const read = async () => {
    const plan = await readAlerts();
    return plan?.device === device ? plan : null;
  };
  async function update(subscription, prefs, previous, required) {
    const state = await session.wishes.load();
    if (state.locked) throw Error("Locked");
    const plan = scheduleAlerts(
      device,
      prefs,
      { ...state, uid: session.device.info.uid },
      previous,
      lang,
    );
    const { ticks } = plan;
    const watches = (state.doc.assignments || [])
      .filter(
        (a) =>
          a.from === session.device.info.uid &&
          !a.done &&
          /^[a-f0-9]{32}$/.test(a.signal),
      )
      .slice(0, 128);
    plan.signals = watches.map((a) => ({ token: a.signal, id: a.id }));
    if (
      required &&
      !ticks.some(
        (t) =>
          t.at === required.at &&
          t.targets.some(
            (x) =>
              x.ref.id === required.ref.id &&
              x.ref.type === required.ref.type &&
              x.ref.at === required.ref.at,
          ),
      )
    )
      throw stale();
    // Keep the old lookup usable until the new schedule has been accepted.
    await session.call({
      op: "pushSchedule",
      subscription: subscription.toJSON(),
      watches: watches.map((a) => ({ sender: a.to, token: a.signal })),
      ticks: ticks.map(({ at, token }) => ({ at, token })),
    });
    try {
      await writeAlerts(plan);
    } catch (error) {
      await session.call({ op: "pushOff" }).catch(() => {});
      throw error;
    }
  }
  // Task actions must see unsynced changes, just like the planner and digest.
  const plannerState = async () => ({
    ...(await (session.wishes.loadPlanner || session.wishes.load)()),
    uid: session.device.info.uid,
  });
  async function brief() {
    const plan = await read().catch(() => null);
    const state = await plannerState();
    if (state.locked) throw Error("Locked");
    return dailyBrief(state, plan?.prefs);
  }
  function showChanges(next) {
    globalThis.planimo?.setPlannerTasks?.(next.items);
    window.dispatchEvent(
      new CustomEvent("hourzo-reminder-edit", { detail: next }),
    );
  }
  async function move(tasks, today, evening) {
    const plan = await read().catch(() => null);
    const state = await plannerState();
    const next = moveRemaining(state, plan?.prefs, tasks, today, evening);
    await session.wishes.savePlanner(state.mine.planner, next);
    showChanges(next);
    return dailyBrief(
      { uid: state.uid, doc: state.doc, mine: { planner: next } },
      plan?.prefs,
    );
  }
  async function inspect(token) {
    const plan = await read();
    const tick = lookup(plan, token);
    const state = await plannerState();
    if (state.locked) throw Error("Locked");
    const targets = (tick.targets || []).map((target, index) => ({
      index,
      ref: target.ref,
      available: !target.used && currentRef(state, plan.prefs, target),
    }));
    return { targets, digest: tick.digest, at: tick.at };
  }
  function act(token, index, action) {
    return exclusive(async () => {
      const plan = await read();
      const state = await plannerState();
      const target = actionTarget(plan, token, index, state);
      if (action === "10" || action === "60") {
        const at = snooze(plan, target, +action);
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (!subscription) throw Error("Missing subscription");
        await update(subscription, plan.prefs, plan, { at, ref: target.ref });
        return { at };
      }
      const before = state.mine.planner;
      const next = editReminder(before, target.ref, action);
      await session.wishes.savePlanner(before, next);
      showChanges(next);
      target.used = true;
      await writeAlerts(plan).catch(() => {});
      refresh();
      return {
        brief: dailyBrief(
          { uid: state.uid, doc: state.doc, mine: { planner: next } },
          plan.prefs,
        ),
      };
    });
  }
  async function upcoming() {
    const { mine, doc, locked } = await session.wishes.load();
    if (locked) throw Error("Locked");
    const candidates = new Map();
    reminderPlan({
      doc,
      items: mine.planner?.items,
      collect(item) {
        const prior = candidates.get(item.key);
        if (!prior || item.at < prior.at) candidates.set(item.key, item);
      },
    });
    return [...candidates.values()].sort((a, b) => a.at - b.at);
  }
  async function prepare() {
    const [registration, { publicKey }] = await Promise.all([
      navigator.serviceWorker.register("/app.js", { type: "module" }),
      session.call({ op: "pushKey" }),
    ]);
    await navigator.serviceWorker.ready;
    const applicationServerKey = keyBytes(publicKey);
    return (prefs) => {
      // Subscribe directly inside the click gesture, including on iOS.
      const pending = registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
      return exclusive(async () => update(await pending, prefs, await read()));
    };
  }
  function disable() {
    return exclusive(async () => {
      const current = await read();
      await session.call({ op: "pushOff" });
      if (!current) return;
      await removeLocalAlerts();
    });
  }
  async function sync() {
    if (
      !supported ||
      Notification.permission !== "granted" ||
      !navigator.onLine
    )
      return;
    await exclusive(async () => {
      const prior = await read();
      if (!prior) return;
      const registration = await navigator.serviceWorker.getRegistration();
      const sub = await registration?.pushManager.getSubscription();
      if (sub) await update(sub, prior.prefs, prior);
    });
  }
  function refresh() {
    clearTimeout(timer);
    timer = setTimeout(() => sync().catch(() => {}), 1500);
  }
  if (supported) {
    for (const name of [
      "online",
      "hourzo-calendar",
      "hourzo-planner-saved",
      "hourzo-updated",
    ])
      window.addEventListener(name, refresh);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refresh();
    });
    refresh();
  }
  return {
    supported,
    prepare,
    disable,
    read,
    refresh,
    upcoming,
    brief,
    move,
    inspect,
    act,
    consumeClick,
  };
}
