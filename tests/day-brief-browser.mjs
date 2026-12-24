import { chromium, webkit } from "playwright-core";
import { build } from "esbuild";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
mkdirSync("test-results", { recursive: true });
process.env.PLANNER_PORT = "0";
const { server } = await import("../scripts/planner-preview.mjs");
if (!server.listening) await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port + "/";
const bundle = await build({
  stdin: {
    contents: `
import {pushClient} from "./apps/web/push-client.js";
import {scheduleAlerts} from "./apps/web/reminder-actions.js";
import {writeAlerts,recordClick} from "./apps/web/push-store.js";
window.mountReminders=async store=>{
 const session={device:{info:{id:"phone"}},wishes:store,call:async body=>window.lastSchedule=body};
 const client=pushClient(session,"ru");
 window.planimo.reminders=client;
 const prefs={leads:[0],morning:"08:00",evening:"20:00"};
 const state=await store.load();
 const plan=scheduleAlerts("phone",prefs,state,null,"ru",Date.now()-60000);
 const tick=plan.ticks[0];
 if(window.location.hash==="#example"){
   tick.token="a".repeat(32);
   await writeAlerts(plan);
   location.replace("#reminder="+tick.token);
 }
 window.nativeClick=recordClick;
};`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
});
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === chromium ? { channel: "chrome" } : {},
    );
    try {
      for (const width of [1600, 390]) {
        const errors = [];
        const page = await browser.newPage({
          viewport: { width, height: width === 390 ? 844 : 900 },
          deviceScaleFactor: 2,
          colorScheme: width === 390 ? "dark" : "light",
          isMobile: width === 390,
          hasTouch: width === 390,
        });
        page.setDefaultTimeout(6500);
        page.on("pageerror", (e) => {
          errors.push(e.message);
          console.log(e.message);
        });
        await page.clock.install({ time: new Date(2027, 0, 4, 9, 30, 5) });
        await page.addInitScript({ content: bundle.outputFiles[0].text });
        await page.addInitScript(() => {
          const task = {
            id: "a",
            slot: "2027-01-04",
            time: "09:30",
            title: "Отправить договор",
            type: "task",
          };
          sessionStorage.plannerPreview ??= JSON.stringify({
            version: 1,
            focus: { "2027-01-04": "Подготовить макет" },
            items: [
              task,
              {
                id: "b",
                type: "task",
                title: "Забрать книги",
                slot: "2027-01-03",
                due: "2027-01-05",
              },
              {
                id: "c",
                type: "task",
                title: "Заказать такси",
                slot: "2027-01-05",
                time: "08:00",
              },
            ],
            links: [],
          });
          sessionStorage.previewCalendar = JSON.stringify({
            records: [
              {
                year: 2027,
                plan: {
                  id: "d",
                  a: 3,
                  b: 3,
                  time: "11:00",
                  category: 2,
                  kind: 0,
                  name: "Встреча с дизайнером",
                },
              },
              {
                year: 2027,
                plan: {
                  id: "e",
                  a: 5,
                  b: 6,
                  time: "10:00",
                  category: 3,
                  kind: 0,
                  name: "Поездка в горы",
                },
              },
            ],
          });
        });
        await page.route("**/preview.js", async (route) => {
          const res = await route.fetch();
          const text = await res.text();
          assert(text.includes('await import("/ru.js")'));
          await route.fulfill({
            response: res,
            body: text.replace(
              'await import("/ru.js")',
              'await window.mountReminders(store);await import("/ru.js")',
            ),
          });
        });
        const panel = page.locator(".dayBrief");
        const click = (name) =>
          panel.getByRole("button", { name, exact: true }).click();
        await page.goto(base + "#example");
        await panel.getByText("Отправить договор").waitFor();
        assert.equal(new URL(page.url()).hash, "");
        await page.screenshot({
          animations: "disabled",
          path: "test-results/action-" + engine.name() + "-" + width + ".png",
        });
        await page.evaluate(() => {
          navigator.serviceWorker.getRegistration = async () => ({
            pushManager: {
              getSubscription: async () => ({
                toJSON: () => ({ endpoint: "fake" }),
              }),
            },
          });
        });
        const delay = width === 390 ? 10 : 60;
        await click(delay === 10 ? "Через 10 мин" : "Через час");
        await panel.getByText(/Напомню в/).waitFor();
        const snoozed = await page.evaluate(async () => {
          const client = window.planimo.reminders;
          const current = await client.read();
          const next = current.ticks.find(
            (t) => t.at === current.snoozes[0].at,
          );
          return {
            key: next.token,
            at: next.at,
            now: Date.now(),
            server: window.lastSchedule,
          };
        });
        assert(
          snoozed.at - snoozed.now >= delay * 60000 &&
            snoozed.at - snoozed.now < (delay + 1) * 60000,
        );
        assert(!JSON.stringify(snoozed.server).includes("договор"));
        assert(snoozed.server.ticks.some((t) => t.token === snoozed.key));
        await page.click("#dismiss");
        await page.clock.fastForward(snoozed.at - snoozed.now + 1000);
        await page.evaluate((key) => {
          location.hash = "reminder=" + key;
        }, snoozed.key);
        await panel.getByText("Отправить договор").waitFor();
        const outcome = await page.evaluate(async () => {
          const key = "a".repeat(32);
          const other = "c".repeat(32);
          const [nonce, second] = await Promise.all([
            window.nativeClick(key, "done"),
            window.nativeClick(other, "tomorrow"),
          ]);
          const client = window.planimo.reminders;
          const bad = await client.consumeClick(key, "b".repeat(32));
          const once = await client.consumeClick(key, nonce);
          const twice = await client.consumeClick(key, nonce);
          const unrelated = await client.consumeClick(key, second);
          const otherAction = await client.consumeClick(other, second);
          return [bad, once, twice, unrelated, otherAction];
        });
        assert.deepEqual(outcome, [
          undefined,
          "done",
          undefined,
          undefined,
          "tomorrow",
        ]);
        if (width === 390) {
          await page.click("#dismiss");
          await page.evaluate(async (key) => {
            const nonce = await window.nativeClick(key, "done");
            location.hash = "reminder=" + key + "." + nonce;
          }, snoozed.key);
        } else await click("Выполнить");
        await panel.getByText("Задача выполнена").waitFor();
        await page.click("#dismiss");
        await page.click("#more");
        await page.click("#dailyBrief");
        await panel.getByText("Встреча с дизайнером").waitFor();
        await panel.getByText("Подготовить макет").waitFor();
        await panel.getByText("Поездка в горы").waitFor();
        await panel.getByRole("checkbox", { name: /Забрать книги/ }).check();
        await page
          .locator("#panelContent")
          .evaluate((el) => (el.scrollTop = 0));
        await page.screenshot({
          animations: "disabled",
          path: "test-results/brief-" + engine.name() + "-" + width + ".png",
        });
        assert(
          await page
            .locator("#panelContent")
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        );
        await click("Перенести на сегодня");
        await panel.getByText("Перенесено · 1").waitFor();
        await panel
          .locator(".briefLine")
          .getByText("Забрать книги", { exact: true })
          .waitFor();
        const items = await page.evaluate(
          () => JSON.parse(sessionStorage.plannerPreview).items,
        );
        assert(items[0].done);
        assert.equal(items[1].slot, "2027-01-04");
        assert.equal(items[1].due, "2027-01-05");
        await click("Посмотреть завтра");
        await page
          .locator("[data-planner-root]")
          .getByText("Заказать такси", { exact: true })
          .first()
          .waitFor();
        await page.goto(base + "#reminder=" + "a".repeat(32));
        await panel.getByText(/устарело/).waitFor();
        assert.equal(
          await panel.getByRole("button", { name: "Выполнить" }).count(),
          0,
        );
        await page.click("#dismiss");
        await page.clock.fastForward(11 * 3600000);
        await page.click("#more");
        await page.click("#dailyBrief");
        await panel.getByText("Выполнено за день · 1").waitFor();
        await page.screenshot({
          animations: "disabled",
          path: "test-results/evening-" + engine.name() + "-" + width + ".png",
        });
        await click("Оставить как есть");
        assert.equal(
          await page.evaluate(
            () => JSON.parse(sessionStorage.plannerPreview).items[1].slot,
          ),
          "2027-01-04",
        );
        await page.click("#dismiss");
        await page.click("#more");
        await page.click("#dailyBrief");
        await panel.getByRole("checkbox", { name: /Забрать книги/ }).check();
        await click("Перенести на завтра");
        await panel.getByText("Перенесено · 1").waitFor();
        assert.equal(
          await page.evaluate(
            () => JSON.parse(sessionStorage.plannerPreview).items[1].slot,
          ),
          "2027-01-05",
        );
        await panel
          .locator(".briefLine")
          .getByText("Забрать книги", { exact: true })
          .waitFor();
        assert.deepEqual(errors, []);
        console.log(engine.name(), width, "reminder and digest OK");
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
