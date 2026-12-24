import { chromium } from "playwright-core";
import { localCode } from "./cloud.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:8788";
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
async function signup(context) {
  const p = await context.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(origin);
  await p
    .locator("input[type=email]")
    .fill("offline-" + crypto.randomUUID() + "@example.org");
  const offset = readFileSync(process.env.TEST_OTP_LOG, "utf8").length;
  await p.locator("form button").click();
  await p.locator("[autocomplete=one-time-code]").fill(await localCode(offset));
  await p.locator("[autocomplete=given-name]").fill("Taylor");
  await p.locator("form button").click();
  await p.getByText("Create calendar", { exact: true }).waitFor();
  return p;
}
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  locale: "en-US",
});
const page = await signup(context);
const goto = (path) => page.goto(origin + path);
const identity = () =>
  page.evaluate(() => localStorage.getItem("hourzo.offline"));
const planner = page.locator("[data-planner-root]");
const alert = page.locator(".plannerSync");
async function enable() {
  await goto("/?settings");
  await page.getByText("Offline access", { exact: true }).click();
  await page.getByText("Enable offline access", { exact: true }).click();
  await page.getByText("Disable offline access", { exact: true }).waitFor();
  assert(await identity());
}
async function deny() {
  await context.setOffline(true);
  await goto("/?open=task");
  await page.getByText(/Connect to the internet to sign in/).waitFor();
  assert.equal(await planner.count(), 0);
  assert.equal(await page.locator("#board").count(), 0);
  await context.setOffline(false);
}
try {
  await page.locator("form input").nth(1).fill("Taylor, Alex");
  await page.locator("form button").click();
  const download = page.waitForEvent("download");
  await page.getByText("Save recovery file", { exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles(await (await download).path());
  await page.locator("#dayNavigation [data-section=calendar]").click();
  await page.locator("#mobileMonth button").first().waitFor();
  await enable();
  await goto("/?open=task");
  const input = planner.locator(".quickTask .message");
  const saved = page.waitForResponse(
    (r) => r.request().postDataJSON?.()?.op === "saveWishes" && r.ok(),
  );
  await input.fill("Original task");
  await input.press("Enter");
  await saved;
  const eventPath = "/?year=2027&month=7";
  await goto(eventPath);
  await page.locator("#mobileMonth button").first().click();
  await page.locator(".newDayEvent").click();
  await page.locator("form input").first().fill("Original event");
  await page.locator("form button[type=submit]").click();
  await page.evaluate(() => window.planimo.calendarSaved());
  await page.reload();
  await page.locator("#mobileMonth button").first().click();
  await page
    .locator(".dayEvent")
    .filter({ hasText: "Original event" })
    .first()
    .click();
  await context.setOffline(true);
  await page.locator("form input").first().fill("Revised event");
  await page.locator("form button[type=submit]").click();
  await page
    .locator("#notice")
    .filter({ hasText: /Offline/ })
    .waitFor();
  await goto("/?open=task");
  const title = planner
    .locator(".editableTitle")
    .filter({ hasText: "Original task" });
  await title.click();
  await title.press("ControlOrMeta+a");
  await page.keyboard.insertText("Revised task");

  await page.keyboard.press("Enter");
  await alert.filter({ hasText: /Waiting to sync/ }).waitFor();
  await page.reload();
  await planner
    .getByRole("checkbox", { name: "Revised task", exact: true })
    .click();
  await planner.locator(".doneFold summary").waitFor();
  for (let n = 0; n < 100; n++) {
    if (
      await page.evaluate(async () =>
        (await window.planimo.draft("planner"))?.next.items.some(
          (i) => i.title === "Revised task" && i.done,
        ),
      )
    )
      break;
    assert(n < 99);
    await new Promise((r) => setTimeout(r, 50));
  }
  await goto("/?open=task");
  await planner.locator(".currentDay").waitFor();
  await page.evaluate(() => window.planimo.openPlanner("2027-08-01"));
  await planner
    .getByText("Revised event", { exact: true })
    .first()
    .waitFor({ state: "attached" });
  await page.locator("#dayNavigation [data-section=stream]").click();
  await planner.locator(".doneFold summary").click();
  await planner.getByText("Revised task", { exact: true }).first().waitFor();
  assert(
    !(await page.evaluate(() =>
      JSON.stringify(localStorage).includes("Revised"),
    )),
  );
  const keys = await page.evaluate(async () =>
    (await (await caches.open("hourzo-shell-v1")).keys()).map(
      (r) => new URL(r.url).pathname,
    ),
  );
  assert(keys.includes("/") && !keys.some((key) => key.startsWith("/api/")));
  let aborted = false;
  const interrupt = async (route) => {
    const request = route.request();
    if (
      request.method() === "POST" &&
      request.postDataJSON()?.op === "saveWishes"
    ) {
      aborted = true;
      await route.abort("internetdisconnected");
    } else await route.continue();
  };
  await page.route("**/private", interrupt);
  const replay = page.waitForEvent(
    "requestfailed",
    (r) => r.method() === "POST" && r.postDataJSON()?.op === "saveWishes",
  );
  await context.setOffline(false);
  await replay;
  assert(aborted);
  await page.unroute("**/private", interrupt);
  await context.setOffline(true);
  await page.reload();
  await alert.filter({ hasText: /Waiting to sync/ }).waitFor();
  await context.setOffline(false);
  await alert.waitFor({ state: "hidden" });
  await goto("/?open=task");
  await planner.locator(".doneFold summary").click();
  await planner.getByText("Revised task", { exact: true }).first().waitFor();
  assert.equal(
    await page.evaluate(() => window.planimo.draft("planner")),
    null,
  );
  await goto(eventPath);
  await page.locator("#mobileMonth button").first().waitFor();
  await page.evaluate(() => window.planimo.calendarSaved());
  await page.reload();
  await page.locator("#mobileMonth button").first().click();
  await page
    .locator(".dayEvent")
    .filter({ hasText: "Revised event" })
    .first()
    .waitFor();
  console.log(
    "Encrypted offline edits, completion, interrupted sync, cold launch and replay OK",
  );
  // The year with edits is never opened online until after its draft clears.
  await context.setOffline(true);
  await goto("/?year=2028&month=2");
  await page.locator("#mobileMonth button").first().click();
  await page.locator(".newDayEvent").click();
  await page.locator("form input").first().fill("Other year");
  await page.locator("form button[type=submit]").click();
  await page
    .locator("#notice")
    .filter({ hasText: /Offline/ })
    .waitFor();
  await goto(eventPath);
  await page.locator("#mobileMonth button").first().waitFor();
  assert(await page.evaluate(async () => !!(await planimo.draft(2028))));
  const background = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      r.request().postDataJSON()?.op === "save" &&
      r.ok(),
  );
  await context.setOffline(false);
  await background;
  for (let n = 0; n < 100; n++) {
    if (await page.evaluate(async () => !(await planimo.draft(2028)))) break;
    assert(n < 99);
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(await page.locator("#year").inputValue(), "2027");
  await page.reload();
  await page.locator("#mobileMonth button").first().waitFor();
  assert(
    await page.evaluate(() =>
      planimo.calendarYear(2028).plans.some((p) => p.name === "Other year"),
    ),
  );
  console.log("Other year automatically saved while viewing 2027");
  // Two edits from the same starting revision, one on the server and one
  // sealed only to the temporary browser. Neither version can replace the other.
  await page.evaluate(async () => {
    const { revision, plans } = planimo.calendarYear(2028);
    const original = plans.find((p) => p.name === "Other year");
    const response = await planimo.transport(planimo.api + "2028", {
      method: "PATCH",
      body: JSON.stringify({
        format: 3,
        revision,
        remove: [],
        upsert: [{ ...original, name: "Remote change" }],
      }),
    });
    if (!response.ok) throw Error("Remote fixture failed");
    await planimo.draft(2028, {
      revision,
      saved: plans,
      plans: plans.map((p) =>
        p.id === original.id ? { ...p, name: "Local change" } : p,
      ),
    });
  });
  await page.reload();
  const openYear = alert.getByRole("button", { name: "2028", exact: true });
  await openYear.waitFor();
  assert(
    await page.evaluate(
      async () =>
        planimo
          .calendarYear(2028)
          .plans.some((p) => p.name === "Remote change") &&
        (await planimo.draft(2028)).plans.some(
          (p) => p.name === "Local change",
        ),
    ),
  );
  await openYear.click();
  const notice = page.locator("#notice");
  await notice.getByRole("button", { name: "Retry", exact: true }).waitFor();
  assert(await page.evaluate(async () => !!(await planimo.draft(2028))));
  await notice.getByText(/changed on both devices/).waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await notice.getByRole("button", { name: "Retry", exact: true }).click();
  await notice.waitFor({ state: "hidden" });
  await page.evaluate(() => planimo.calendarSaved());
  await page.reload();
  await page.locator("#mobileMonth button").first().waitFor();
  assert(
    await page.evaluate(
      async () =>
        !(await planimo.draft(2028)) &&
        planimo.calendarYear(2028).plans.some((p) => p.name === "Local change"),
    ),
  );
  console.log(
    "Other-year conflict preserved both versions and saved the explicitly chosen version",
  );
  const until = JSON.parse(await identity()).until;
  assert(Math.abs(until - Date.now() - 7 * 86400000) < 120000);
  await page.clock.setFixedTime(new Date(until + 1));
  await deny();
  await page.clock.setFixedTime(new Date());
  await enable();
  const second = await browser.newContext({ locale: "en-US" });
  await signup(second);
  const original = await context.cookies();
  await context.clearCookies();
  await context.addCookies(await second.cookies());
  await goto("/");
  await page.getByText("Create calendar", { exact: true }).waitFor();
  assert.equal(await identity(), null);
  await deny();
  await context.clearCookies();
  await context.addCookies(original);
  await enable();
  await Promise.all([
    page.waitForURL(origin + "/"),
    page.getByText("Sign out", { exact: true }).click(),
  ]);
  await page.locator("input[type=email]").waitFor();
  assert.equal(await identity(), null);
  await deny();
  assert.deepEqual(errors, []);
  console.log("Offline access cannot survive expiry, account change or logout");
} finally {
  await browser.close();
}
