import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { build } from "esbuild";
import assert from "node:assert/strict";

const bundle = await build({
  entryPoints: ["apps/web/push-client.js"],
  bundle: true,
  write: false,
  globalName: "alerts",
});
const server = createServer((req, res) => {
  if (req.url === "/app.js") {
    res.setHeader("Content-Type", "application/javascript");
    res.end(readFileSync("dist/app.js"));
  } else {
    res.setHeader("Content-Type", "text/html");
    res.end("<body>Notification fixture</body>");
  }
}).listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const context = await browser.newContext({ timezoneId: "UTC" });
  await context.grantPermissions(["notifications"], { origin });
  const page = await context.newPage();
  await page.goto(origin);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const sent = await page.evaluate(async () => {
    const at = new Date(
      Math.ceil((Date.now() + 1) / 60000) * 60000,
    ).toISOString();
    const cmds = [];
    const session = {
      device: { info: { id: "test-browser" } },
      call: async (cmd) => {
        cmds.push(cmd);
        return { publicKey: "B" + "A".repeat(86) };
      },
      wishes: {
        load: async () => ({
          doc: { records: [] },
          mine: {
            planner: {
              items: [
                {
                  type: "task",
                  slot: at.slice(0, 10),
                  time: at.slice(11, 16),
                  title: "Private test task",
                },
              ],
            },
          },
        }),
      },
    };
    const client = alerts.pushClient(session, "ru");
    PushManager.prototype.subscribe = async () => ({
      toJSON: () => ({ endpoint: "mock" }),
    });
    const enable = await client.prepare();
    await enable({ leads: [0], morning: at.slice(11, 16) });
    const local = await client.read();
    if (!local.ticks[0].body.includes("задач 1")) throw Error("No digest");
    return cmds.at(-1);
  });
  assert.equal(sent.op, "pushSchedule");
  assert.deepEqual(Object.keys(sent.ticks[0]), ["at", "token"]);
  assert.doesNotMatch(JSON.stringify(sent), /Private|задач|morning/);
  const control = await context.newPage();
  const cdp = await context.newCDPSession(control);
  let registrationId;
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    for (const r of registrations)
      if (r.scopeURL === origin + "/") registrationId = r.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    if (active.state !== "activated")
      await new Promise((r) =>
        active.addEventListener("statechange", r, { once: true }),
      );
  });
  await page.close();
  for (let i = 0; !registrationId && i < 40; i++)
    await new Promise((r) => setTimeout(r, 50));
  assert.ok(registrationId);
  assert.equal(control.url(), "about:blank");
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker", { timeout: 4000 }));
  // Observe completion of the real browser call. OS notification history
  // can empty immediately, even after the browser accepted the notification.
  await worker.evaluate(() => {
    const show = self.registration.showNotification.bind(self.registration);
    self.registration.showNotification = async (title, options) => {
      try {
        await show(title, options);
        self.shown = { title, body: options.body };
      } catch (error) {
        self.failure = error.message;
        throw error;
      }
    };
  });
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin,
    registrationId,
    data: sent.ticks[0].token,
  });
  const result = await worker.evaluate(async () => {
    for (let i = 0; i < 200; i++) {
      if (self.failure) throw Error(self.failure);
      if (self.shown) {
        const [notice] = await self.registration.getNotifications();
        if (!notice) return self.shown;
        notice.close();
        return { title: notice.title, body: notice.body };
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  });
  assert.equal(result?.title, "Hourzo");
  assert.match(result.body, /Сегодня · задач 1/);
  assert.match(result.body, /Сейчас · задача/);
  console.log("Closed-tab Web Push, local encrypted lookup and digest OK");
} finally {
  await browser.close();
  server.close();
}
