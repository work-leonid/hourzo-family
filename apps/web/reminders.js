export function registerReminders() {
  // No network interception or event data in notifications.
  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(
      (async () => {
        const tabs = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        const tab = tabs.find((tab) => new URL(tab.url).pathname === "/");
        if (tab) return tab.focus();
        return self.clients.openWindow("/?open=upcoming");
      })(),
    );
  });
}
