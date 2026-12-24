import { chromium } from "playwright-core";
import { localCode } from "./cloud.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:8788";
// Explicit integration test. Only the disposable browser receives a real push.
if (!process.env.TEST_OTP_LOG || process.env.HOURZO_LIVE_PUSH !== "1")
  throw Error("Use HOURZO_LIVE_PUSH=1 node scripts/test-cloud.mjs live-push");

const errors = [];
async function signup(context) {
  const p = await context.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(origin);
  await p
    .locator("input[type=email]")
    .fill("push-" + crypto.randomUUID() + "@example.org");
  const offset = readFileSync(process.env.TEST_OTP_LOG, "utf8").length;
  await p.locator("form button").click();
  await p.locator("[autocomplete=one-time-code]").fill(await localCode(offset));
  await p.locator("[autocomplete=given-name]").fill("Taylor");
  await p.locator("form button").click();
  await p.getByText("Create calendar", { exact: true }).waitFor();
  return p;
}
// Keep both the original and the replacement delivery in the same local day.
const offset = new Date().getUTCHours() >= 22 ? -12 : 0;
const native = process.env.HOURZO_NATIVE_BANNER === "1";
const context = await chromium.launchPersistentContext("", {
  headless: !native,
  channel: "chrome",
  ignoreDefaultArgs: ["--disable-background-networking"],
  timezoneId: offset ? "Etc/GMT+12" : "UTC",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  locale: "en-US",
});
try {
  await context.grantPermissions(["notifications"], { origin });
  const page = await signup(context);

  await page.locator("form input").nth(1).fill("Taylor, Alex");
  await page.locator("form button").click();
  const download = page.waitForEvent("download");
  await page.getByText("Save recovery file", { exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles(await (await download).path());
  await page.locator("#mobileMonth button").first().waitFor();
  await page.goto(origin + "/?settings");
  await page.getByText("Offline access", { exact: true }).click();
  await page.getByText("Enable offline access", { exact: true }).click();
  await page.getByText("Disable offline access", { exact: true }).waitFor();
  await page.goto(origin + "/?open=task");
  const input = page.locator("[data-planner-root] .quickTask .message");
  await input.waitFor();
  const due = Math.ceil((Date.now() + 25000) / 60000) * 60000;
  const local = new Date(due + offset * 3600000);
  const time = local.toISOString().slice(11, 16);
  const year = local.getUTCFullYear();
  const day = Math.floor((local.getTime() - Date.UTC(year, 0, 1)) / 86400000);
  const saved = page.waitForResponse(
    (r) => r.request().postDataJSON?.()?.op === "saveWishes" && r.ok(),
  );
  await input.fill("Test reminder " + time);
  await input.press("Enter");
  await saved;
  const plan = await page.evaluate(
    async ({ time, year, day, due }) => {
      const event = {
        id: crypto.randomUUID(),
        name: "Synthetic meeting",
        kind: 0,
        c: 0,
        a: day,
        b: day,
        note: "",
      };
      async function save(at) {
        const { revision } = planimo.calendarYear(year);
        const response = await planimo.transport(planimo.api + year, {
          method: "PATCH",
          body: JSON.stringify({
            revision,
            format: 3,
            upsert: [{ ...event, time: at }],
            remove: [],
          }),
        });
        if (!response.ok) throw Error("Event save " + response.status);
      }
      await save(
        String(Number(time.slice(0, 2)) + 1).padStart(2, "0") + time.slice(2),
      );
      const client = planimo.reminders;
      const enable = await client.prepare();
      await enable({ leads: [0], morning: time });
      const original = await client.read();
      if (!original.ticks.some((t) => t.at === due + 3600000))
        throw Error("Original event missing");
      await save(time);
      window.dispatchEvent(
        new CustomEvent("hourzo-calendar", {
          detail: { year, plans: planimo.calendarYear(year).plans },
        }),
      );
      for (let n = 0; n < 60; n++) {
        if ((await client.read()).ticks[0].targets.length === 2) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const { ticks } = await client.read();
      if (ticks.some((t) => t.at === due + 3600000))
        throw Error("Old alert still present");
      return { at: ticks[0].at, body: ticks[0].body, token: ticks[0].token };
    },
    { time, year, day, due },
  );
  assert.equal(plan.at, due);
  assert.match(plan.body, /tasks 1/);
  assert.match(plan.body, /Now · task/);
  assert.match(plan.body, /Now · event/);
  const worker = context.serviceWorkers()[0];
  if (native) {
    await worker.evaluate(() => {
      self.addEventListener("notificationclick", (event) => {
        if (event.isTrusted) self.nativeClick = event.notification.data?.token;
      });
    });
  }
  await worker.evaluate(() => {
    const show = self.registration.showNotification.bind(self.registration);
    self.registration.showNotification = async (title, options) => {
      await show(title, options);
      self.observed = { title, body: options.body };
    };
  });
  await page.close();
  assert(context.pages().every((p) => p.url() === "about:blank"));
  console.log(
    "Tab closed, awaiting real FCM push in",
    Math.ceil((due - Date.now()) / 1000),
    "seconds",
  );
  const result = await worker.evaluate(async (deadline) => {
    while (Date.now() < deadline) {
      if (self.observed) return self.observed;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }, due + 30000);
  assert.deepEqual(result, { title: "Hourzo", body: plan.body });
  console.log(
    "Received real closed-tab push with task, rescheduled event and morning digest",
  );
  await context.setOffline(true);
  let check;
  if (native) {
    console.log(
      "Waiting for a click on the Hourzo notification from 127.0.0.1",
    );
    const opened = context.pages().find((p) => p.url() !== "about:blank");
    check = opened ?? (await context.waitForEvent("page", { timeout: 60000 }));
    assert(
      await worker.evaluate((token) => self.nativeClick === token, plan.token),
      "Expected the operating system to deliver a trusted click for this notification",
    );
    await check.waitForURL((url) => url.origin === origin, { timeout: 15000 });
    console.log("Trusted browser notification click opened Hourzo");
  } else {
    // Exercise the fallback URL without claiming a system banner click.
    check = await context.newPage();
    await check.goto(origin + "/#reminder=" + plan.token);
  }
  check.setDefaultTimeout(15000);
  const panel = check.locator("#panel");
  const schedule = panel.locator(".briefLine");
  await schedule.getByText("Test reminder", { exact: true }).waitFor();
  await panel.getByRole("button", { name: "Complete", exact: true }).click();
  await panel.getByText("Task completed", { exact: true }).waitFor();
  await schedule.getByText("Synthetic meeting", { exact: true }).waitFor();
  assert.equal(
    await schedule.getByText("Test reminder", { exact: true }).count(),
    0,
  );
  await check.goto(origin + "/?year=" + year + "#reminder=" + plan.token);
  await panel
    .getByText("This reminder has changed or expired.", { exact: true })
    .waitFor();
  assert.equal(
    await panel.getByRole("button", { name: "Complete", exact: true }).count(),
    0,
  );
  const savedAfterReconnect = check.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      r.request().postDataJSON()?.op === "saveWishes" &&
      r.ok(),
  );
  await context.setOffline(false);
  await savedAfterReconnect;
  await check.locator(".plannerSync").waitFor({ state: "hidden" });
  await check.reload();
  await check.waitForFunction(() => window.planimo?.reminders);
  const verified = await check.evaluate(async () => {
    const day = await planimo.reminders.brief();
    return (
      day.done === 1 &&
      day.todayTasks.length === 0 &&
      !(await planimo.draft("planner"))
    );
  });
  assert(verified);
  console.log(
    "Delivered URL completed task offline, refreshed digest, rejected replay and synced after reconnect",
  );
  assert(
    await check.evaluate(async () => {
      await planimo.reminders.disable();
      const reg = await navigator.serviceWorker.ready;
      return (
        !(await reg.pushManager.getSubscription()) &&
        !(await planimo.reminders.read())
      );
    }),
  );
  console.log("Opt-out removed local data and subscription");
  await check.evaluate(async () => {
    const enable = await planimo.reminders.prepare();
    await enable({ leads: [0], evening: "19:30" });
    if (!(await planimo.reminders.read())) throw Error("Re-enable failed");
  });
  await check.goto(origin + "/?settings");
  await Promise.all([
    check.waitForURL(origin + "/"),
    check.getByText("Sign out", { exact: true }).click(),
  ]);
  await check.locator("input[type=email]").waitFor();
  assert(
    await check.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const count = await new Promise((resolve, reject) => {
        const open = indexedDB.open("hourzo-alerts");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const request = db.transaction("plans").objectStore("plans").count();
          request.onsuccess = () => {
            db.close();
            resolve(request.result);
          };
          request.onerror = () => reject(request.error);
        };
      });
      return !sub && count === 0;
    }),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Logout removed re-enabled subscription and encrypted notification data",
  );
} finally {
  await context.close();
}
