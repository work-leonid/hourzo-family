import { chromium, webkit } from "playwright-core";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

mkdirSync("test-results", { recursive: true });
process.env.PLANNER_PORT = "0";
const { server } = await import("../scripts/planner-preview.mjs");
if (!server.listening) await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === chromium ? { channel: "chrome" } : {},
    );
    try {
      for (const width of [1600, 390, 320]) {
        const page = await browser.newPage({
          viewport: {
            width,
            height: width === 320 ? 568 : width === 390 ? 844 : 900,
          },
          deviceScaleFactor: 2,
          isMobile: width < 500,
          hasTouch: width < 500,
          colorScheme: width === 390 ? "dark" : "light",
          locale: "ru-RU",
        });
        page.setDefaultTimeout(4000);
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.route("**/ru.js", async (route) => {
          const res = await route.fetch();
          await route.fulfill({
            response: res,
            body:
              `
     Object.defineProperty(window,"Notification",{value:{permission:"default"},configurable:true});
     globalThis.planimo.reminders={
       supported:true,
       read:async()=>window.saved,
       upcoming:async()=>[{key:"task/a",at:Date.now(),type:"task",title:"Вернуть книгу"}],
       prepare:async()=>async prefs=>{
         if(window.fail) throw Error();
         window.saved={prefs};
         Notification.permission="granted";
       },
       disable:async()=>{window.saved=null}
     };
   ` + (await res.text()),
          });
        });
        await page.goto(url);
        const panel = page.locator("#panel");
        const open = async () => {
          await page.click("#more");
          await page.click("#alertSettings");
          await panel.locator(".primary").waitFor();
        };
        await open();
        const morning = panel.getByRole("switch", { name: "Утренняя сводка" });
        const time = panel.locator("input[type=time]").first();
        const save = panel.locator(".primary");
        await panel.getByText("За 15 мин", { exact: true }).click();
        await time.fill("07:35");
        await panel
          .getByLabel("Вечерняя сводка", { exact: true })
          .and(panel.locator("input[type=time]"))
          .fill("21:15");
        await panel
          .getByLabel("Вечерняя сводка", { exact: true })
          .and(panel.locator("input[type=time]"))
          .blur();
        await panel
          .locator("#panelContent")
          .evaluate((el) => (el.scrollTop = 0));
        if (width === 1600)
          await panel.screenshot({
            path: "test-results/alerts-panel-" + engine.name() + ".png",
            animations: "disabled",
          });
        await page.screenshot({
          path: "test-results/alerts-" + engine.name() + "-" + width + ".png",
          animations: "disabled",
        });
        assert(
          await panel.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth &&
              el.querySelector("#panelContent").scrollWidth <=
                el.querySelector("#panelContent").clientWidth,
          ),
        );
        await morning.click();
        assert(await time.isDisabled());
        await page.evaluate(() => (window.fail = true));
        await save.click();
        await panel.getByText(/Не удалось обновить/).waitFor();
        assert.equal(await page.evaluate(() => window.saved), undefined);
        await page.evaluate(() => (window.fail = false));
        await save.click();
        await panel.getByText("Настройки сохранены").waitFor();
        assert.deepEqual(await page.evaluate(() => window.saved.prefs), {
          morning: "",
          evening: "21:15",
          people: [],
          leads: [0, 15],
        });
        await page.click("#dismiss");
        await open();
        assert(!(await morning.isChecked()));
        await morning.click();
        await time.fill("07:25");
        await panel.locator("summary").first().click();
        await panel.locator(".alertDetails button").first().click();
        await save.click();
        await panel.getByText("Настройки сохранены").waitFor();
        assert.equal(
          await page.evaluate(() => window.saved.prefs.people.length),
          1,
        );
        assert.equal(
          await page.evaluate(() => window.saved.prefs.morning),
          "07:25",
        );
        await panel.locator("summary").first().click();
        await panel.getByText("Тихие часы", { exact: true }).click();
        await panel.getByRole("switch", { name: "Тихие часы" }).click();
        await panel.getByLabel("Начало тишины").fill("08:00");
        assert(await save.isDisabled());
        await panel.getByLabel("Начало тишины").fill("22:30");
        await panel.getByText("Отдельные напоминания", { exact: true }).click();
        const picker = panel.getByLabel("Задача или событие");
        await picker.selectOption("task/a");
        const fields = panel.locator(".customFields");
        await fields.getByText("В начале", { exact: true }).click();
        await fields.getByText("За 15 мин", { exact: true }).click();
        await fields.getByText("Напоминания для записи отключены").waitFor();
        await fields.getByText("За час", { exact: true }).click();
        await save.click();
        await panel.getByText("Настройки сохранены").waitFor();
        assert.deepEqual(await page.evaluate(() => window.saved.prefs.quiet), {
          start: "22:30",
          end: "08:00",
        });
        assert.deepEqual(
          await page.evaluate(() => window.saved.prefs.overrides),
          { "task/a": [60] },
        );
        await page.click("#dismiss");
        await open();
        await panel.getByText(/Тихие часы · 22:30/).click();
        assert(
          await panel.getByRole("switch", { name: "Тихие часы" }).isChecked(),
        );
        await panel.locator(".customAlerts summary").click();
        await picker.selectOption("task/a");
        assert.equal(
          await fields
            .getByText("За час", { exact: true })
            .getAttribute("aria-pressed"),
          "true",
        );
        await panel
          .locator(".customAlerts")
          .evaluate((el) => el.scrollIntoView({ block: "center" }));
        if (width === 390)
          await page.screenshot({
            path: "test-results/alerts-custom-" + engine.name() + ".png",
          });
        assert(
          await panel
            .locator("#panelContent")
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        );
        await fields.getByText("Вернуть общие настройки").click();
        await fields.getByText("Действуют общие настройки").waitFor();
        await panel.locator(".stopAlerts").click();
        await panel.getByText("Уведомления отключены").waitFor();
        assert.equal(await page.evaluate(() => window.saved), null);
        await page.click("#dismiss");
        await page.evaluate(() => (Notification.permission = "denied"));
        await open();
        await panel.getByText(/Разрешите уведомления/).waitFor();
        assert(await save.isDisabled());
        assert.deepEqual(errors, []);
        await page.close();
        console.log(engine.name(), width, "OK");
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
