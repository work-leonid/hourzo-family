import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { chromium, webkit } from "playwright-core";
process.env.PLANNER_PORT = "0";
const { server } = await import("../scripts/planner-preview.mjs");
if (!server.listening) await once(server, "listening");
mkdirSync("test-results", { recursive: true });
const url = "http://127.0.0.1:" + server.address().port + "/?view=planner";
const sample = {
  version: 1,
  items: [
    {
      id: "a",
      type: "task",
      title: "Вернуть книги в библиотеку",
      slot: "2026-12-19",
      due: "2026-12-27",
    },
    {
      id: "b",
      type: "task",
      title: "Проверить почту",
      slot: "2026-12-20",
      cadence: "daily",
    },
    {
      id: "c",
      type: "task",
      title: "Заказать образцы плитки",
      slot: "2026-12-21",
    },
    { id: "p", type: "project", title: "Ремонт" },
  ],
  links: [{ source: "c", target: "p", kind: "partOf" }],
};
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
          isMobile: width === 390,
          hasTouch: width === 390,
          colorScheme: width === 390 ? "dark" : "light",
          deviceScaleFactor: 2,
        });
        page.on("pageerror", (e) => errors.push(e.message));
        page.setDefaultTimeout(5000);
        await page.clock.install({ time: new Date(2026, 11, 22, 12) });
        await page.addInitScript((data) => {
          sessionStorage.plannerPreview ??= JSON.stringify(data);
        }, sample);
        await page.goto(url);
        const root = page.locator("[data-planner-root]");
        const fold = root.locator(".pendingTasks");
        const menu = root.locator(".taskMenu");
        const click = (scope, name) =>
          scope.getByRole("button", { name, exact: true }).click();
        const read = () =>
          page.evaluate(() => JSON.parse(sessionStorage.plannerPreview));
        const wait = async (predicate) => {
          await page.waitForFunction(predicate);
          return read();
        };
        const multi = async () => {
          await click(fold, "Выбрать");
          await click(fold, "Выбрать все");
          await click(fold, "Действия · 3");
        };
        await fold.locator("summary").click();
        await page.screenshot({
          path: "test-results/pending-" + engine.name() + "-" + width + ".png",
        });
        await multi();
        await menu.waitFor();
        await page.screenshot({
          path: "test-results/review-" + engine.name() + "-" + width + ".png",
        });
        await click(menu, "Завтра");
        await wait(
          () =>
            JSON.parse(sessionStorage.plannerPreview).items.filter(
              (i) => i.slot === "2026-12-23",
            ).length === 3,
        );
        await click(root.locator(".toast"), "Отменить");
        await wait(
          () =>
            JSON.parse(sessionStorage.plannerPreview).items[0].slot ===
            "2026-12-19",
        );
        await click(fold, "Перенести · Проверить почту");
        await click(menu, "Другие даты и сроки…");
        await click(menu, "Другая дата");
        const picker = root.locator(".flowPanel[open]");
        await picker.locator('[data-date="2026-12-30"]').click();
        await wait(
          () =>
            JSON.parse(sessionStorage.plannerPreview).items[1].slot ===
            "2026-12-30",
        );
        await click(root.locator(".toast"), "Отменить");
        await multi();
        await click(menu, "Без даты");
        const unscheduled = await wait(
          () =>
            JSON.parse(sessionStorage.plannerPreview).items[0].slot === "later",
        );
        assert.equal(unscheduled.items[0].due, "2026-12-27");
        assert.equal(unscheduled.items[2].slot, "");
        assert.deepEqual(unscheduled.links, sample.links);
        await click(root.locator(".toast"), "Отменить");
        await multi();
        page.once("dialog", (d) => d.dismiss());
        await click(menu, "Удалить");
        await menu.waitFor();
        await page.keyboard.press("Escape");
        await fold
          .getByRole("checkbox", { name: "Выбрать · Заказать образцы плитки" })
          .uncheck();
        await click(fold, "Действия · 2");
        await click(menu, "Выполнить");
        const done = await wait(
          () => JSON.parse(sessionStorage.plannerPreview).items[1].done,
        );
        assert(done.items[0].done && !done.items[2].done);
        assert.equal(
          done.items.filter(
            (i) => i.id === done.items[1].nextId && i.slot === "2026-12-23",
          ).length,
          1,
        );
        await click(fold, "Перенести · Заказать образцы плитки");
        page.once("dialog", (d) => d.accept());
        await click(menu, "Удалить");
        await wait(
          () => !JSON.parse(sessionStorage.plannerPreview).links.length,
        );
        await page.reload();
        await root.locator(".homePlus").waitFor();
        assert.equal(await fold.count(), 0);
        assert.equal(
          (await read()).items.some((i) => i.id === "c"),
          false,
        );
        assert.deepEqual(errors, []);
        console.log(engine.name(), width, "review OK");
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
