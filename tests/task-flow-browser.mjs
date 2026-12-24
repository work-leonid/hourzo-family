import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium, webkit } from "playwright-core";

process.env.PLANNER_PORT = "0";
const { server } = await import("../scripts/planner-preview.mjs");
if (!server.listening) await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port + "/";
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === chromium ? { channel: "chrome" } : {},
    );
    try {
      for (const width of [320, 390, 1600]) {
        const mobile = width < 700;
        const page = await browser.newPage({
          viewport: { width, height: mobile ? 812 : 900 },
          deviceScaleFactor: 2,
          isMobile: mobile,
          hasTouch: mobile,
          colorScheme: width === 320 ? "dark" : "light",
        });
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.clock.install({ time: new Date(2025, 1, 18, 12) });
        await page.addInitScript(() => {
          sessionStorage.plannerPreview ??= JSON.stringify({
            version: 1,
            links: [
              { source: "brand", target: "design", kind: "partOf" },
              { source: "post", target: "social", kind: "partOf" },
            ],
            items: [
              { type: "project", id: "design", title: "Городской музей" },
              { type: "project", id: "social", title: "Журнал" },
              {
                type: "task",
                id: "brand",
                slot: "2025-02-18",
                time: "10:30",
                title: "Сверстать каталог",
              },
              {
                type: "task",
                id: "seo",
                slot: "2025-02-18",
                title: "Напечатать буклеты",
                done: true,
              },
              {
                type: "task",
                id: "post",
                slot: "2025-02-18",
                title: "Написать пост",
                time: "16:00",
              },
              {
                type: "task",
                id: "one",
                slot: "2025-02-18",
                title: "Забрать заказ",
              },
            ],
          });
        });
        await page.goto(url);
        const root = page.locator("[data-planner-root]");
        const shot = async (name) => {
          if (process.env.FLOW_SHOTS && engine === webkit)
            await page.screenshot({
              path: process.env.FLOW_SHOTS + "/" + width + "-" + name + ".png",
            });
        };
        const flow = root.locator("dialog.flowPanel[open]").last();
        const menu = root.locator(".taskMenu[open]");
        const row = (title) =>
          root.locator(".feedTask").filter({ hasText: title }).first();
        await root.locator(".homePlus").click();
        const input = root.locator(".inlineCapture .message");
        await input.fill("Продукты #Дом");
        await input.press("Shift+Enter");
        await page.keyboard.insertText("Всё для завтрака");
        await input.press("Enter");
        await row("Продукты").getByText("Дом").waitFor();
        await input.press("Escape");
        await row("Продукты").locator("button.moreDots").click();
        await menu.getByText("Открыть задачу").click();
        const card = root.locator(".documentSheet");
        await card.getByText("Всё для завтрака").waitFor();
        await card.getByText("Чек-лист").click();
        for (const text of ["Кофе", "Овсянка", "Яблоки"]) {
          const step = card.getByPlaceholder("Добавить пункт");
          await step.fill(text);
          await step.press("Enter");
        }
        await card.getByRole("checkbox", { name: "Кофе" }).check();
        await card.locator('input[type="file"]').setInputFiles({
          name: "list.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.4\n%test"),
        });
        await card.getByText("list.pdf").waitFor();
        await card
          .locator(".taskGallery[aria-busy]")
          .waitFor({ state: "hidden" });
        await shot("card");
        await card.getByLabel("Назад", { exact: true }).click();
        await row("Продукты").getByText("1/3").waitFor();
        await row("Продукты").locator("button.moreDots").click();
        await shot("menu");
        await menu.getByText("Ещё", { exact: true }).click();
        await menu.getByText("Выбрать задачи").waitFor();
        await menu.getByText("Назад", { exact: true }).click();
        await menu.getByText("Повтор и напоминания").click();
        await shot("initial");
        await flow.locator("button.routineLine").first().click();
        await flow.getByText("По дням недели").click();
        await flow.getByText("Добавить напоминание").click();
        await flow.locator(".alertRow input").fill("0930");
        await flow.locator(".alertRow input").blur();
        await shot("repeat");
        await flow.locator(".dueField").click();
        await flow.locator(".dueDays button:not(:disabled)").first().click();
        await flow.getByLabel("Сохранить", { exact: true }).click();
        await row("Продукты").getByText("09:30").waitFor();
        const meta = row("Продукты").locator(".taskMeta");
        assert((await meta.boundingBox()).height <= 25);
        assert(await meta.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
        const timed = row("Сверстать каталог").locator(".taskMeta");
        assert((await timed.boundingBox()).height <= 25);
        assert(await timed.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
        async function checkSpacing(scope) {
          const rows = await scope.locator(".projectMeta").evaluateAll((list) =>
            list.map((meta) => {
              const box = (selector) =>
                meta.querySelector(selector).getBoundingClientRect();
              const project = box(".projectLink");
              const time = box(".property.clock, .reminderTime");
              const center = (r) => r.top + r.height / 2;
              const count = meta
                .querySelector(".checklistCount")
                ?.getBoundingClientRect();
              return {
                x: time.left,
                gap: time.left - project.right,
                countGap: count ? count.left - time.right : 12,
                offset: center(time) - center(project),
                projectX: project.left,
                countOffset: count ? center(count) - center(project) : 0,
                overflow: meta.scrollWidth - meta.clientWidth,
              };
            }),
          );
          assert.equal(rows.length, 3);
          for (const r of rows) {
            assert(
              Math.abs(r.offset) <= 1 && Math.abs(r.countOffset) <= 1,
              JSON.stringify(rows),
            );
            assert(
              Math.abs(r.gap - 12) < 1 &&
                Math.abs(r.countGap - 12) < 1 &&
                Math.abs(r.projectX - rows[0].projectX) <= 1,
              JSON.stringify(rows),
            );
            assert(r.overflow <= 1);
          }
          return rows[0].x;
        }
        async function checkTypography(scope) {
          const styles = await scope
            .locator(
              ".projectMeta :is(.projectLink, .property.clock, .reminderTime, .checklistCount)",
            )
            .evaluateAll((nodes) =>
              nodes.map((node) => {
                const css = getComputedStyle(node);
                const icon = node.querySelector("svg");
                return {
                  family: css.fontFamily,
                  size: css.fontSize,
                  weight: css.fontWeight,
                  line: css.lineHeight,
                  spacing: css.letterSpacing,
                  color: css.color,
                  opacity: css.opacity,
                  numbers: css.fontVariantNumeric,
                  icon: icon && [
                    getComputedStyle(icon).width,
                    getComputedStyle(icon).height,
                  ],
                };
              }),
            );
          assert.equal(styles.length, 7);
          const { icon: ignored, ...expected } = styles[0];
          assert.equal(expected.size, "12px");
          assert.equal(expected.weight, "400");
          assert.equal(expected.opacity, "1");
          for (const { icon, ...text } of styles) {
            assert.deepEqual(text, expected);
            if (icon) assert.deepEqual(icon, ["13px", "13px"]);
          }
        }
        if (!mobile) await page.mouse.move(0, 0);
        await checkTypography(root);
        const timeX = await checkSpacing(root);
        if (!mobile) {
          await timed.locator(".projectLink").hover();
          assert.equal(await checkSpacing(root), timeX);
          await page.mouse.move(0, 0);
        }
        await shot("today");
        await page.keyboard.press("Control+k");
        await flow.locator("input").fill("Дом");
        await flow.locator(".results button").first().click();
        await root.locator(".projectJump").getByText("Материалы").click();
        await flow.getByText("list.pdf").waitFor();
        await flow.getByLabel("Закрыть").click();
        await root.getByLabel("Добавить заметку", { exact: true }).click();
        const editor = root.locator(".projectNotes .noteEditor").first();
        await editor.click();
        await page.keyboard.insertText("Подобрать посуду");
        await editor.press("Control+Enter");
        await root.locator(".projectNotes .openNote").first().click();
        await card.getByText("Создать задачу").click();
        await card.getByRole("checkbox", { name: "Подобрать посуду" }).check();
        await card.getByLabel("Назад", { exact: true }).click();
        assert(await row("Подобрать посуду").getByRole("checkbox").isChecked());
        if (!mobile) {
          const side = root.locator(".todayAlongside");
          await checkSpacing(side);
          await checkTypography(side);
        }
        await shot("project");
        await root.locator(".projectNotes .openNote").first().click();
        await card.getByLabel("Действия", { exact: true }).click();
        await flow.getByText("Вставить таблицу").click();
        await card.locator("table").first().waitFor();
        await card.getByLabel("Назад", { exact: true }).click();
        await root.locator(".projectNotes .openNote").first().click();
        await card.locator("table").first().waitFor();
        assert.deepEqual(errors, []);
        await page.close();
        console.log(engine.name(), width, "flow OK");
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
