import { chromium } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { openCalendar } from "../server/database.mjs";
import { calendarServer } from "../server/api.mjs";

const dir = mkdtempSync(join(tmpdir(), "family-browser-"));
const db = openCalendar(dir);
const socket = createServer().listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
socket.close();
const host = "127.0.0.1:" + port;
const server = calendarServer(db, host).listen(port, "127.0.0.1");
await once(server, "listening");
let browser;
const errors = [];
function event(name, a, b = a, category = 3) {
  return { id: randomUUID(), name, a, b, category, c: 1, kind: 1 };
}
function save(year, upsert) {
  assert.ok(
    db.patch(year, { format: 3, revision: db.version(), upsert, remove: [] }),
  );
}
const trip = event("Север", 185, 205),
  second = event("Юг", 206, 236);
save(2027, [
  trip,
  second,
  { ...event("Каникулы", 170, 242, 0), kind: 0 },
  { ...event("Спорт", 0, 58, 5), weekdays: [2, 4, 6] },
  event("Зима", 1, 4, 4),
]);
try {
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e);
  });
  const patches = [];
  page.on("request", (req) => {
    if (req.method() === "PATCH") patches.push(req.postDataJSON());
  });
  const go = async (y) => {
    await page.goto("http://" + host + "/?year=" + y);
    await page.waitForSelector(".day[data-day]", { state: "attached" });
  };
  const wait = async (fn) => {
    const response = page.waitForResponse(
      (r) => r.request().method() === "PATCH",
    );
    await fn();
    assert.equal((await response).status(), 200);
    await page.waitForFunction(
      async () => !(await import("/client/storage.js")).waiting,
    );
  };
  await go(2027);
  await page.click("#search");
  await page.fill("#panel .query", "Юг");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#panel[open]").count(), 0);
  await page.click("#search");
  await page.mouse.click(10, 10);
  await page.locator("#panel").waitFor({ state: "hidden" });
  await page.getByText("Август", { exact: true }).first().click();
  const zoom = page.locator(".zoomed .bar");
  await zoom.first().waitFor();
  const rects = await zoom.evaluateAll((bars) =>
    bars
      .map((x) => x.getBoundingClientRect().toJSON())
      .sort((a, b) => a.top - b.top),
  );
  assert.equal(rects.length, 2);
  assert.ok(
    rects[0].bottom < rects[1].top &&
      rects[1].bottom < 240 &&
      rects.every((r) => r.height >= 30),
  );
  await page.screenshot({
    path: "test-results/zoom.png",
    clip: { x: 0, y: 0, width: 1440, height: 230 },
  });
  await go(2027);
  assert.equal(await page.locator(".occurrence").count(), 25);
  const winter = await page
    .locator(".bar")
    .filter({ hasText: "Зима" })
    .elementHandle();
  const north = page.locator(".bar").filter({ hasText: "Север" }).first();
  async function move(el) {
    let { x, y, width, height } = await el.boundingBox();
    x += width / 2;
    y += height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 43, y, { steps: 6 });
    await page.mouse.up();
  }
  await wait(() => move(north));
  assert.equal(patches[0].upsert.length, 1);
  assert.equal(patches[0].upsert[0].id, trip.id);
  assert.equal(patches[0].upsert[0].a, 186);
  assert.equal(await winter.evaluate((el) => el.isConnected), true);
  await wait(() => move(north.locator('[data-edge="b"]')));
  assert.equal(db.read(2027).plans[0].b, 207);
  assert.equal(db.read(2027).plans[1].a, 206);
  await wait(() => page.click("#undo"));
  assert.equal(db.read(2027).plans[0].b, 206);
  await north.click();
  await page.locator(".entry").filter({ hasText: "Север" }).click();
  await page.fill("#time", "0930");
  await page.keyboard.press("Enter");
  await page.selectOption("#eventZone", "Asia/Dubai");
  assert.match(await page.textContent("#localTime"), /09:30 Дубай/);
  await page.click("#favorite");
  await page.click("#owners button:nth-child(2)");
  await wait(() => page.click("form button[type=submit]"));
  assert.equal(db.read(2027).plans[0].important, true);
  assert.equal(db.read(2027).plans[0].timeZone, "Asia/Dubai");
  assert.deepEqual(db.read(2027).plans[0].people, ["Иван"]);
  await page.reload();
  await page.waitForSelector(".bar.important");
  await page.click("#overview");
  assert.ok((await north.boundingBox()).height >= 32);
  await page.getByText("Сезоны", { exact: true }).click();
  assert.equal(await page.locator(".row").count(), 5);
  assert.equal(await page.locator(".label .season-icon").count(), 5);
  await page.getByText("Плакат", { exact: true }).click();
  await page.click("#overview");
  await page.click("#filter");
  await page.getByText("Только важные").click();
  assert.equal(await page.locator(".bar").count(), 1);
  await page.getByText("Сбросить фильтры").click();
  await page.click('[data-day="280"]');
  await page.locator("form input").first().fill("Событие");
  await wait(() => page.click("form button[type=submit]"));
  const created = patches.at(-1).upsert[0];
  assert.ok(created.id);
  await wait(() => page.click("#undo"));
  assert.deepEqual(patches.at(-1).remove, [created.id]);
  await north.click();
  await page.locator(".entry").filter({ hasText: "Север" }).click();
  await page.locator("form input").first().fill("Поездка");
  save(2027, [{ ...second, name: "Другая правка" }]);
  await page.click("form button[type=submit]");
  await page.getByText("Повторить", { exact: true }).waitFor();
  await wait(() => page.getByText("Повторить", { exact: true }).click());
  assert.deepEqual(
    db
      .read(2027)
      .plans.slice(0, 2)
      .map((p) => p.name),
    ["Поездка", "Другая правка"],
  );
  const status = await page.evaluate(
    async () =>
      (
        await fetch("/api/2027", {
          headers: {
            "If-None-Match":
              '"' + (await (await fetch("/api/2027")).json()).revision + '"',
          },
        })
      ).status,
  );
  assert.equal(status, 304);
  await page.setViewportSize({ width: 390, height: 844 });
  await go(2027);
  assert.equal(await page.locator("#mobileDays>button").count(), 31);
  await page.click("#soon");
  await page.waitForSelector("#panel .result");
  await page.click("#dismiss");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(2027);
  const menu = async (key) => {
    await page.click("#more");
    await page.click("#" + key);
  };
  await menu("history");
  await page.locator(".change summary").first().click();
  page.once("dialog", (d) => d.accept());
  await wait(() => page.locator(".change .revert").first().click());
  assert.equal(db.read(2027).plans[0].name, "Север");
  assert.equal(db.read(2027).plans[1].name, "Другая правка");
  await page.keyboard.press("Control+k");
  await page.fill(".query", "север");
  await page.keyboard.press("Enter");
  await page.check("#flexible");
  await page.selectOption("#flexMonth", "6");
  await page.selectOption("#flexLength", "21");
  await wait(() => page.click("form button[type=submit]"));
  assert.equal(db.read(2027).plans[0].flexMonth, "2027-07");
  await page.click("#scope button:last-child");
  const box = await north.boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(1420, box.y + 10, { steps: 5 });
  await page.waitForSelector(".drag-preview");
  assert.match(await page.locator("#tip").innerText(), /Гибкие/);
  await wait(() => page.mouse.up());
  const moved = db.read(2027).plans[0];
  assert.deepEqual([moved.a, moved.b], [191, 211]);
  assert.equal(db.read(2027).plans[1].a, 206);
  await menu("windows");
  for (const n of [7, 14, 21])
    await page.click('.thresholds [value="' + n + '"]');
  await page.click(".primary");
  assert.ok((await page.locator(".day.available").count()) >= 21);
  await page.click("#modes button");
  assert.equal(await page.locator(".day.available").count(), 0);
  page.once("dialog", (d) => d.accept("План Б"));
  await wait(() => menu("duplicate"));
  await menu("compare");
  await page.click("#panel .result");
  assert.ok((await page.locator(".reference").count()) >= 2);
  assert.ok(
    await page
      .locator(".reference")
      .first()
      .evaluate((el) => getComputedStyle(el).pointerEvents === "none"),
  );
  await page.click("#modes button");
  await go(2030);
  await page.click('[data-day="358"]');
  await page.locator("form input").first().fill("Зимний рейс");
  await page.click("#dateButton");
  await page.click('[data-index="358"]');
  await page.click("#next");
  assert.match(await page.textContent("#monthTitle"), /2031/);
  await page.click('[data-index="374"]');
  await wait(() => page.click("form button[type=submit]"));
  const flight = db.read(2030).plans[0];
  assert.deepEqual([flight.a, flight.b], [358, 374]);
  await go(2031);
  assert.equal(db.read(2031).plans[0].id, flight.id);
  await page.locator(".bar").filter({ hasText: "Зимний рейс" }).click();
  await page.locator(".entry").first().click();
  assert.equal(await page.inputValue("#from"), "2030-12-25");
  await page.locator("form input").first().fill("Зимний перелёт");
  await wait(() => page.click("form button[type=submit]"));
  assert.equal(db.read(2030).plans[0].name, "Зимний перелёт");
  await page.reload();
  await page.waitForSelector(".bar");
  await menu("history");
  await page.locator(".change summary").first().click();
  page.once("dialog", (d) => d.accept());
  await wait(() => page.locator(".change .revert").first().click());
  assert.equal(db.read(2030).plans[0].name, "Зимний рейс");

  const current = new Date().getFullYear();
  await go(current);
  assert.equal(await page.locator(".day.today").count(), 1);
  save(2020, [
    event("Весь путь", 25, 40),
    event("Другая цель", 52, 54),
    { ...event("Школа", 60, 121, 1), kind: 0 },
  ]);
  await go(2020);
  const cross = page.locator(".bar").filter({ hasText: "Весь путь" });
  assert.equal(await cross.count(), 2);
  await cross.first().hover();
  assert.equal(await page.locator(".bar.marked.past").count(), 2);
  const route = await cross.first().boundingBox();
  await page.mouse.down();
  await page.mouse.move(route.x + route.width / 2 + 43, route.y + 10, {
    steps: 4,
  });
  await page.waitForSelector(".drag-preview");
  assert.match(await page.innerText("#tip"), /До школы/);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(db.read(2020).plans[0].a, 25);
  for (const n of [500, 1000]) {
    const y = n === 500 ? 2028 : 2029;
    save(
      y,
      Array.from({ length: n }, (_, i) => {
        const a = (i * 47) % 365;
        return event("План " + i, a, Math.min(a + (i % 4), 364), 4);
      }),
    );
    await go(y);
    const result = await page.evaluate(async () => {
      const { paint, refreshPlans } = await import("/client/calendar.js");
      const { state } = await import("/client/state.js");
      const { calendarDays } = await import("/client/agenda.js");
      const measure = (fn) => {
        const start = performance.now();
        fn();
        document.body.offsetHeight;
        return performance.now() - start;
      };
      const all = [],
        one = [];
      for (let i = 0; i < 7; i++) {
        all.push(measure(() => paint(state.plans)));
        const before = state.plans;
        state.plans = before.slice();
        state.plans[i] = { ...before[i], name: "Изменение " + i };
        one.push(measure(() => refreshPlans(before)));
      }
      const median = (arr) =>
        Math.round(arr.sort((a, b) => a - b)[3] * 10) / 10;
      return {
        events: new Set([...calendarDays.values()].flat().map((p) => p.id))
          .size,
        fullMs: median(all),
        editMs: median(one),
      };
    });
    assert.equal(result.events, n);
    console.log(result);
  }
  assert.deepEqual(errors, []);
  console.log("Chrome — все проверки пройдены");
} finally {
  await browser?.close();
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
