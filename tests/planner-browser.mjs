import { chromium, webkit } from "playwright-core";
import { build } from "esbuild";
import assert from "node:assert/strict";
const bundle = await build({
  entryPoints: ["apps/web/planner.js"],
  write: false,
  bundle: true,
  globalName: "book",
});
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(
    engine === chromium ? { channel: "chrome" } : {},
  );
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(2500);
    page.on("pageerror", (e) => {
      throw e;
    });
    await page.route("http://localhost/**", (r) =>
      r.fulfill({ contentType: "text/html", body: "<body></body>" }),
    );
    await page.goto("http://localhost/");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate(() => {
      const now = new Date(),
        year = now.getFullYear(),
        a =
          (Date.UTC(year, now.getMonth(), now.getDate()) -
            Date.UTC(year, 0, 1)) /
          86400000;
      const mine = {};
      window.show = () =>
        book.openPlanner(
          {
            load: async () => ({
              mine,
              doc: {
                records: [
                  {
                    year,
                    plan: {
                      id: "1",
                      name: "Встреча",
                      a,
                      b: a,
                      category: 2,
                      kind: 0,
                    },
                  },
                ],
              },
            }),
            addFamilyEvent: async (year, plan) => ({
              records: [{ year, plan: { ...plan, id: "test-event" } }],
            }),
            savePlanner: async (_, model) => {
              mine.planner = model;
            },
          },
          "ru",
        );
      return show();
    });
    const p = page.locator("article");
    await p.getByText("Встреча").waitFor();
    assert.equal(
      await page.locator(".spark:visible,aside:visible,header:visible").count(),
      0,
    );
    const card = p.locator(".currentDay");
    const tomorrow = p.locator(".dayEntry").first();
    assert(await tomorrow.locator(".relativeDay").isVisible());
    assert.equal(await p.locator(".focus").count(), 0);
    const date = await tomorrow
      .locator("time")
      .first()
      .getAttribute("datetime");
    const message = card.locator(".message");
    const dock = card.locator(".dock");
    const nextInput = tomorrow.locator(".message");
    const start = (day, kind) =>
      day
        .locator(".dayActions")
        .getByRole("button", { name: kind, exact: true })
        .click();
    assert(!(await message.isVisible()));
    await start(card, "Текст");
    await message.fill("Черновик сегодня");
    await start(tomorrow, "Задача");
    assert.equal(await tomorrow.locator(".chatDate").count(), 0);
    assert(await card.isVisible());
    await nextInput.fill("План на завтра");
    await nextInput.press("Enter");
    await tomorrow.getByText("План на завтра").waitFor();
    await start(tomorrow, "Текст");
    await nextInput.fill("Текст во вторник");
    await tomorrow
      .getByRole("button", { name: "Сохранить", exact: true })
      .click();
    await tomorrow.locator(".excerpt").click();
    await tomorrow.locator("textarea.excerpt").fill("Текст после правки");
    await message.click();
    assert.equal(await message.inputValue(), "Черновик сегодня");
    assert.equal(
      await tomorrow.locator(".excerpt").textContent(),
      "Текст после правки",
    );
    await tomorrow.locator(".dayName").click();
    assert.equal(await p.locator(".dayEntry").count(), 0);
    assert.equal(
      await card.locator("time").first().getAttribute("datetime"),
      date,
    );
    await page.getByText("Вся лента", { exact: true }).click();
    await tomorrow.getByText("План на завтра").waitFor();
    await card.locator(".dayName").click();
    await page.keyboard.press("Escape");
    await tomorrow.getByText("План на завтра").waitFor();
    await message.press("Escape");
    await start(tomorrow, "Текст");
    await nextInput.fill("Мысль на завтра");
    await tomorrow.getByRole("button", { name: "Сохранить" }).click();
    assert.equal(await tomorrow.locator(".excerpt").count(), 2);
    await tomorrow
      .locator(".excerpt")
      .filter({ hasText: "Мысль на завтра" })
      .waitFor();
    assert.equal(await card.locator(".journal").inputValue(), "");
    const eventBox = card.locator(".appointment input");
    await eventBox.check();
    await start(card, "Задача");
    assert(await card.locator(".dayAgenda .message").isVisible());
    await message.fill("Читать");
    await dock.getByRole("button", { name: "Добавить", exact: true }).click();
    await card.locator(".taskTitle").click();
    await page.getByLabel("Название дела").fill("Читать книгу");
    await page.getByLabel("Название дела").press("Enter");
    await card.getByText("Читать книгу").waitFor();
    await card.locator(".task > button").click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByText("Удалить", { exact: true }).click();
    await card.locator(".task").waitFor({ state: "detached" });
    assert.equal(await card.locator(".dock").count(), 1);
    assert.equal(
      await dock.evaluate((el) => getComputedStyle(el).position),
      "static",
    );
    assert(!(await dock.locator(".composerTools").isVisible()));
    await start(card, "Текст");
    await message.fill("Запись");
    await message.press("Enter");
    assert.equal(await message.inputValue(), "Запись\n");
    await message.press("Control+Enter");
    assert.equal(await p.locator(".journal").inputValue(), "Запись");
    await card.locator(".dayName").click();
    await start(card, "Текст");
    await dock.getByText("Обдумать", { exact: true }).click();
    await message.fill("Первая мысль");
    await dock.getByText("Дальше", { exact: true }).click();
    await message.fill("Вторая мысль");
    await page.getByText("Проекты", { exact: true }).click();
    await page.getByText("Лента", { exact: true }).click();
    assert.equal(await message.inputValue(), "Вторая мысль");
    assert.equal(await p.locator(".journal").inputValue(), "Запись");
    await dock.locator(".record").click();
    assert.deepEqual(
      await card
        .locator(".journal")
        .evaluateAll((inputs) => inputs.map((i) => i.value)),
      ["Запись", "Первая мысль\n\nВторая мысль"],
    );
    await card.locator(".expand").last().click();
    await card.locator(".journal").last().press("Escape");
    assert(await card.locator(".journal").first().isVisible());
    await card.locator(".dayName").click();
    await start(card, "Текст");
    await dock.locator(".selfToggle").click();
    assert(!(await dock.locator(".record").isVisible()));
    await dock.locator(".selfToggle").click();
    await page.getByText("Проекты", { exact: true }).click();
    const enter = async (q, text) => {
      await q.fill(text);
      await q.press("Enter");
    };
    await enter(page.getByPlaceholder("Новый проект"), "Тест");
    const projectTab = page.locator("section nav").first().getByText("Проекты");
    const weekTab = page.locator("section nav").first().getByText("Неделя");
    await page.locator(".yearPin").click();
    await page
      .getByPlaceholder("Примерные сроки и планы…")
      .fill("Весной, до мая");
    await page.getByText("Новая заметка").click();
    const lecture =
      "Конспект https://example.org/lesson.\n" + "Текст ".repeat(120);
    await page.locator(".noteEditor").fill(lecture);
    await page.locator(".bookHead").getByText("Готово").click();
    await page.getByText("Читать целиком").click();
    assert.equal(
      await page.locator(".noteBody a").getAttribute("href"),
      "https://example.org/lesson",
    );
    await enter(page.locator("section form input"), "Дело");
    await page.locator("section .task button").last().click();
    assert(
      await page.locator(".taskMenu").evaluate((el) => el.offsetHeight < 420),
    );
    await page.getByText("Другие даты и сроки…").click();
    await page.locator(".taskMenu").getByText("Назад").click();
    await page.locator(".taskMenu").getByText("Изменить…").click();
    await page.locator(".taskMenu").getByText("Сохранить").click();
    await page.locator("section .task button").last().click();
    await page
      .locator("dialog dialog")
      .getByText("Сегодня", { exact: true })
      .click();
    await weekTab.click();
    await p.locator(".task input[type=checkbox]").check();
    const openTest = async () => {
      await projectTab.click();
      await page.locator(".direction").getByText(/Тест/).click();
    };
    await openTest();
    await page.locator("section s").waitFor();
    assert.equal(await page.locator(".noteBody").textContent(), lecture);
    await weekTab.click();
    await page.getByRole("button", { name: "Проекты дня" }).click();
    await page.locator(".linkMenu button").click();
    await openTest();
    await page
      .locator("section")
      .getByText(/Запись/)
      .waitFor();
    await weekTab.click();
    const width = await p.evaluate((el) => el.clientWidth);
    await page.locator(".read").click();
    assert.equal(await p.evaluate((el) => el.clientWidth), width);
    const filters = page.locator(".readerBar");
    const reader = page.locator(".reader");
    await filters.getByText("Неделя", { exact: true }).click();
    await filters.locator("input").fill("заПИсь");
    assert.equal(await reader.locator("mark").count(), 1);
    await filters.getByTitle("Раньше").click();
    await reader.locator(".empty").waitFor();
    await filters.getByTitle("Позже").click();
    await reader.getByTitle("Открыть запись").click();
    await p.getByText("К записям").click();
    assert.equal(await filters.locator("input").inputValue(), "заПИсь");
    await filters.getByText("Месяц", { exact: true }).click();
    await reader.locator(".page").waitFor();
    await filters.locator("input").fill("[");
    await reader.locator(".empty").waitFor();
    await page.locator("section nav").first().getByText("Неделя").click();
    const journal = p.locator(".journal");
    const long = "Запись о сегодняшнем дне. ".repeat(2000);
    await journal.fill(long);
    await journal.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const height = await journal.evaluate((el) => el.clientHeight);
    await p.locator(".expand").click();
    assert((await journal.evaluate((el) => el.clientHeight)) > height);
    await journal.press("Escape");
    assert(
      await journal.evaluate(
        (el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2,
      ),
    );
    await page.getByTitle("Закрыть").click();
    await page.locator("article").waitFor({ state: "detached" });
    await page.evaluate(() => show());
    assert.equal(await p.locator(".journal").inputValue(), long);
    await p
      .locator(".journal")
      .evaluate(
        (el) =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(el.clientHeight)),
            ),
          ),
      );
    await page.locator("dialog").evaluate((el) => (el.scrollTop = 650));
    const offset = await page.locator("dialog").evaluate((el) => el.scrollTop);
    await p.locator(".expand").click();
    assert(
      await p
        .locator(".journal")
        .evaluate((el) => el.clientHeight > innerHeight * 0.75),
    );
    await p.locator(".journal").press("Escape");
    assert.equal(
      await page.locator("dialog").evaluate((el) => el.scrollTop),
      offset,
    );
    assert(await eventBox.isChecked());
    await eventBox.uncheck();
    await p.locator("s").waitFor();
    await page.locator("section nav").first().getByText("Проекты").click();
    await openTest();
    assert.equal(
      await page.locator(".yearPin").getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await page.getByPlaceholder("Примерные сроки и планы…").inputValue(),
      "Весной, до мая",
    );
    await page.getByRole("button", { name: "Найти в заметках" }).click();
    const noteSearch = page.getByPlaceholder("Найти в заметках");
    await noteSearch.fill("КОНСПЕКТ");
    assert.equal(await page.locator(".noteBody").textContent(), lecture);
    await page.locator(".projectNotes").getByText("Изменить").click();
    await page.locator(".noteEditor").fill("Конспект после правки");
    await page.locator(".noteEditor").press("Control+Enter");
    await openTest();
    await page.getByText("Конспект после правки").waitFor();
    await projectTab.click();
    await page.locator(".directionHead button").last().click();
    await page.locator(".choose input[type=checkbox]").check();
    assert.equal(await page.locator(".spark .hit").count(), 1);
    await enter(page.locator(".choose form input"), "Английский");
    await page.locator(".logStep").last().click();
    assert.equal(await page.locator(".spark .hit").count(), 2);
    await page.locator("section nav").first().getByText("Лента").click();
    await p.locator(".journal").evaluate((el) => {
      el.focus();
      el.setSelectionRange(0, 6);
    });
    await p.locator(".saveQuote").click();
    assert.equal(await page.locator(".thought").inputValue(), "Запись");
    await page.getByTitle("Закрыть").click();
    await page.locator("article").waitFor({ state: "detached" });
    await page.evaluate(() => show());
    assert.equal(await page.locator(".thought").inputValue(), "Запись");
    await page.locator("section nav").first().getByText("Проекты").click();
    assert.equal(await page.locator(".spark .hit").count(), 2);
    await page.locator(".logStep").last().click();
    assert.equal(await page.locator(".spark .hit").count(), 1);
    await page.setViewportSize({ width: 375, height: 812 });
    assert(
      await page
        .locator("dialog")
        .evaluate((d) => d.scrollWidth <= d.clientWidth),
    );
    await page.locator("section nav").first().getByText("Неделя").click();
    await page.locator(".strip button").last().click();
    await enter(p.locator("form input"), "Первое дело");
    assert(
      await p
        .locator("form input")
        .evaluate((el) => el === el.getRootNode().activeElement),
    );
    assert.equal(await page.locator("output").textContent(), "");
    await page.setViewportSize({ width: 375, height: 812 });
    assert(
      await page
        .locator("dialog")
        .evaluate((d) => d.scrollWidth <= d.clientWidth),
    );
    await page.locator("section nav").first().getByText("Лента").click();
    const quick = dock;
    await quick.getByRole("button", { name: "Событие" }).click();
    const eventDialog = page.locator(".calendarEvent");
    await eventDialog.getByLabel("Название события").fill("Урок вождения");
    assert(await eventDialog.evaluate((el) => el.clientHeight < 420));
    await eventDialog.getByRole("button", { name: "Отмена" }).click();
    await quick.getByRole("button", { name: "Событие" }).click();
    assert.equal(
      await eventDialog.getByLabel("Название события").inputValue(),
      "Урок вождения",
    );
    assert.equal(await eventDialog.locator("input[type=date]").count(), 0);
    const eventDate = await card
      .locator("time")
      .first()
      .getAttribute("datetime");
    assert(
      await card.locator(".appointments + .dock .calendarEvent").isVisible(),
    );
    const clock = eventDialog.getByLabel("Время");
    await clock.fill("24:60");
    await clock.press("Enter");
    assert.equal(await clock.getAttribute("aria-invalid"), "true");
    await clock.fill("1630");
    await clock.press("Tab");
    assert.equal(await clock.inputValue(), "16:30");
    await eventDialog
      .getByRole("button", { name: "В семейный календарь" })
      .click();
    await card.getByText("Урок вождения").waitFor();
    assert.equal(
      await card.locator(".stamp time").getAttribute("datetime"),
      eventDate,
    );
    assert.equal(
      await card.locator(".appointment time").textContent(),
      "16:30",
    );
    console.log(engine.name(), "OK");
  } finally {
    await browser.close();
  }
}
