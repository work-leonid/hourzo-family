import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright-core";

process.env.PLANNER_PORT = "0";
const { server } = await import("../scripts/planner-preview.mjs");
if (!server.listening) await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
const manifest = JSON.parse(readFileSync("dist/manifest.webmanifest", "utf8"));
const shortcut = manifest.shortcuts.find((s) => s.url === "/?open=task");
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === chromium ? { channel: "chrome" } : {},
    );
    try {
      const errors = [];
      for (const mobile of [false, true]) {
        const page = await browser.newPage({
          viewport: mobile
            ? { width: 390, height: 844 }
            : { width: 1600, height: 900 },
          isMobile: mobile,
          hasTouch: mobile,
        });
        page.setDefaultTimeout(6000);
        page.on("pageerror", (e) => errors.push(e.message));
        const input = page.locator("[data-planner-root] .quickTask .message");
        await page.goto(base + shortcut.url + "&year=2027");
        await input.waitFor();
        assert.equal(new URL(page.url()).searchParams.get("open"), null);
        assert.equal(new URL(page.url()).searchParams.get("view"), "planner");
        assert.equal(new URL(page.url()).searchParams.get("year"), "2027");
        assert(await input.evaluate((el) => el.matches(":focus")));
        await input.fill("Завтра в 11:30 забрать книгу");
        await input.press("Enter");
        await page.waitForFunction(() =>
          JSON.parse(sessionStorage.plannerPreview || "{}").items?.some(
            (task) =>
              task.type === "task" &&
              task.time === "11:30" &&
              task.title.includes("книгу"),
          ),
        );
        await page.goto(base + "/");
        await page.locator("#planner").waitFor({ state: "attached" });
        await page.keyboard.press("Meta+Shift+Enter");
        await input.waitFor();
        assert(await input.evaluate((el) => el.matches(":focus")));
        await input.fill("Черновик");
        await input.evaluate((el) => el.blur());
        await page.keyboard.press("Control+Shift+Enter");
        assert.equal(await input.inputValue(), "Черновик");
        assert(await input.evaluate((el) => el.matches(":focus")));
        const inbox = manifest.shortcuts.find((s) => s.url === "/?open=inbox");
        await page.goto(base + inbox.url);
        const entry = page.getByPlaceholder("Добавить во входящие");
        await entry.waitFor();
        assert(await entry.evaluate((el) => el.matches(":focus")));
        // Simulate the text insertion only, without accessing the OS clipboard.
        const link = "https://example.org/shared/private-link";
        await page.keyboard.insertText(link);
        assert.equal(await entry.inputValue(), link);
        assert(!page.url().includes("private-link"));
        assert(
          !(await page.evaluate(() =>
            sessionStorage.plannerPreview?.includes("private-link"),
          )),
        );
        await entry.press("Enter");
        await page.waitForFunction(
          (link) =>
            JSON.parse(sessionStorage.plannerPreview).items.some(
              (task) => task.slot === "inbox" && task.title === link,
            ),
          link,
        );
        await entry.focus();
        await page.keyboard.insertText("Завтра в 15:30 позвонить в мастерскую");
        await entry.press("Enter");
        await page.waitForFunction(() =>
          JSON.parse(sessionStorage.plannerPreview).items.some(
            (task) =>
              /^20\d\d-/.test(task.slot) &&
              task.time === "15:30" &&
              task.title.includes("мастерскую"),
          ),
        );
        await entry.fill("Собрать идеи для отпуска");
        await entry.press("Enter");
        await page.waitForFunction(() =>
          JSON.parse(sessionStorage.plannerPreview).items.some(
            (task) =>
              task.slot === "inbox" &&
              task.title === "Собрать идеи для отпуска",
          ),
        );
        await page.goto(base + "/?view=planner");
        const shell = page.locator("[data-planner-root]");
        await shell.locator(".quickMenu").click();
        await shell
          .locator(".pageTabs")
          .getByText("Без даты", { exact: true })
          .click();
        await shell
          .locator(".horizons")
          .getByText("Входящие", { exact: true })
          .click();
        await shell
          .locator(".period")
          .getByText("Собрать идеи для отпуска", { exact: true })
          .waitFor();
        await page.screenshot({
          path:
            "test-results/inbox-" +
            engine.name() +
            "-" +
            (mobile ? "mobile" : "desktop") +
            ".png",
        });
        await page.close();
      }
      assert.deepEqual(errors, []);
      console.log(engine.name(), "task launch OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
