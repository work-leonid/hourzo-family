import { readAlerts, recordClick } from "./push-store.js";

export async function deliverReminder(worker, token, now = Date.now()) {
  if (!/^[a-f0-9]{32}$/.test(token)) return;
  const plan = await readAlerts();
  if (plan?.signals?.some((s) => s.token === token)) {
    const time = new Date(now).toTimeString().slice(0, 5);
    const { start, end } = plan.prefs.quiet || {};
    if (
      start &&
      end &&
      (start < end
        ? time >= start && time < end
        : start > end && (time >= start || time < end))
    )
      return;
    const ru = plan.lang === "ru";
    await worker.registration.showNotification("Hourzo", {
      body: ru ? "Поручение выполнено" : "Assignment completed",
      tag: "hourzo-" + token,
      data: { signal: token },
    });
    return;
  }
  const tick = [...(plan?.ticks || []), ...(plan?.recent || [])].find(
    (t) => t.token === token,
  );
  if (!tick || tick.at > now + 60000 || tick.at + 900000 <= now) return;
  const actions = [];
  const ru = plan.lang === "ru";
  if (tick.targets?.length === 1 && !tick.digest) {
    if (tick.targets[0].ref.type === "task")
      actions.push({ action: "done", title: ru ? "Выполнить" : "Complete" });
    actions.push(
      { action: "10", title: ru ? "Через 10 мин" : "In 10 min" },
      { action: "60", title: ru ? "Через час" : "In 1 hour" },
    );
    if (tick.targets[0].ref.type === "task")
      actions.push({
        action: "tomorrow",
        title: ru ? "На завтра" : "Tomorrow",
      });
  }
  const buttons = actions.slice(0, worker.Notification?.maxActions || 0);
  await worker.registration.showNotification("Hourzo", {
    ...(buttons.length ? { actions: buttons } : {}),
    body: tick.body,
    tag: "hourzo-" + token,
    data: { planner: true, token },
  });
}

export function registerReminders() {
  self.addEventListener("push", (event) => {
    event.waitUntil(deliverReminder(self, event.data?.text()));
  });
  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(
      (async () => {
        const signal = event.notification.data?.signal;
        if (/^[a-f0-9]{32}$/.test(signal))
          return self.clients.openWindow("/#completed=" + signal);
        const key = event.notification.data?.token;
        if (/^[a-f0-9]{32}$/.test(key)) {
          const nonce = event.action
            ? await recordClick(key, event.action).catch(() => "")
            : "";
          return self.clients.openWindow(
            "/#reminder=" + key + (nonce ? "." + nonce : ""),
          );
        }
        const planner = event.notification.data?.planner;
        const tabs = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        const tab = tabs.find((tab) => {
          const url = new URL(tab.url);
          return (
            url.pathname === "/" &&
            (!planner || url.searchParams.get("view") === "planner")
          );
        });
        if (tab) return tab.focus();
        return self.clients.openWindow(
          planner ? "/?view=planner" : "/?open=upcoming",
        );
      })(),
    );
  });
}
