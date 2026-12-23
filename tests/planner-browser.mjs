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
                people: ["Максим", "Анна"],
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
    const start = async (day, kind) => {
      await day.locator(".dayName").hover();
      await day
        .locator(".dayActions")
        .getByRole("button", { name: kind, exact: true })
        .click();
    };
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
    await page.locator(".noteEditor").focus();
    await page.keyboard.insertText(lecture);
    await page.locator(".bookHead").getByLabel("Готово").click();
    await page.locator(".openNote").click();
    assert.equal(
      await page.locator(".documentContent .noteBody a").getAttribute("href"),
      "https://example.org/lesson",
    );
    await page.locator(".documentBar").getByLabel("Назад").click();
    await enter(page.locator("section form input"), "Дело");
    await page.locator("section .task > button").click();
    await page.locator(".taskMenu").getByText("Заметка в проект").click();
    const projectNote = page.locator(".noteEditor");
    await projectNote.focus();
    await page.keyboard.insertText("Билет 12\nhttps://example.org/rules");
    await projectNote.press("Control+Enter");
    assert.equal(
      await page
        .locator(".projectNotes .noteBody a")
        .first()
        .getAttribute("href"),
      "https://example.org/rules",
    );
    await page.locator("section .task button").last().click();
    assert(
      await page.locator(".taskMenu").evaluate((el) => el.offsetHeight < 420),
    );
    await page.getByText("Другие даты и сроки…").click();
    await page.locator(".taskMenu").getByText("Назад").click();
    await page.locator(".taskMenu").getByText("Изменить…").click();
    await page.locator(".inlineTask .record").click();
    await page.locator("section .task button").last().click();
    await page
      .locator("dialog dialog")
      .getByText("Сегодня", { exact: true })
      .click();
    await weekTab.click();
    assert.equal(await p.getByText(/Билет 12/).count(), 0);
    await p.locator(".groupTitle button").last().click();
    const quickNote = p.locator(".quickProjectNote .noteEditor");
    await quickNote.focus();
    await page.keyboard.insertText("Разобрать перекрёстки");
    await quickNote.press("Control+Enter");
    await p.locator(".task input[type=checkbox]").check();
    const openTest = async () => {
      await projectTab.click();
      await page.locator(".direction").getByText(/Тест/).click();
    };
    await openTest();
    await page.locator("section s").waitFor();
    assert.equal(await page.getByText("Все заметки").count(), 0);
    assert.equal(await page.locator(".noteBody").count(), 3);
    assert.match(
      await page.locator(".noteBody").first().textContent(),
      /Разобрать перекрёстки/,
    );
    assert.match(
      await page.locator(".noteBody").nth(1).textContent(),
      /Билет 12/,
    );
    assert.equal(await page.locator(".compactNote").count(), 1);
    assert(await page.locator("section .task").isVisible());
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
    await page.locator(".noteBody").click();
    await page
      .locator(".documentContent .noteEditor")
      .getByText(/Конспект/)
      .first()
      .waitFor();
    await page.locator(".documentContent .noteEditor").press("ControlOrMeta+a");
    await page.keyboard.insertText("Конспект после правки");
    await page.locator(".documentContent .noteEditor").press("Control+Enter");
    await page.locator(".documentBar").getByLabel("Назад").click();
    await openTest();
    await page.getByText("Конспект после правки").waitFor();
    await projectTab.click();
    await page.locator(".directionHead button").last().click();
    await page.locator(".choose input[type=checkbox]").check();
    assert.equal(await page.locator(".spark, .logStep").count(), 0);
    await enter(page.locator(".choose form input"), "Английский");
    assert(
      await page.locator(".direction").getByText("Английский").isVisible(),
    );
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
    assert(
      await page.locator(".direction").getByText("Английский").isVisible(),
    );
    assert.equal(await page.locator(".spark, .logStep").count(), 0);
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
    await start(card, "Событие");
    const eventDialog = page.locator(".calendarEvent");
    await eventDialog.getByLabel("Название события").fill("Урок вождения");
    assert(await eventDialog.evaluate((el) => el.clientHeight < 420));
    await eventDialog.getByRole("button", { name: "Отмена" }).click();
    await start(card, "Событие");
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
    await start(tomorrow, "Задача");
    await nextInput.fill("Пройти билет ПДД");
    const before = await tomorrow.boundingBox();
    await tomorrow.getByRole("button", { name: "Время и срок" }).click();
    assert.equal((await tomorrow.boundingBox()).height, before.height);
    const options = tomorrow.locator(".taskOptions");
    async function choose(container, label, value) {
      await container
        .locator(".editorSelect")
        .filter({ hasText: label })
        .click();
      await page
        .locator("#choiceList")
        .getByText(value, { exact: true })
        .click();
    }
    const clockField = options.getByLabel("Время", { exact: true });
    const activeTime = () =>
      clockField.evaluate((el) => [
        el === el.getRootNode().activeElement,
        el.selectionStart,
      ]);
    await clockField.fill("0900");
    assert.deepEqual(await activeTime(), [true, 5]);
    assert.equal(await clockField.inputValue(), "09:00");
    await clockField.pressSequentially("1030");
    assert.equal(await clockField.inputValue(), "09:00–10:30");
    await options.getByRole("button", { name: "Убрать окончание" }).click();
    assert.equal(await clockField.inputValue(), "09:00");
    await clockField.fill("примерно 17:30");
    await options.getByRole("button", { name: "18:00", exact: true }).click();
    assert.equal((await tomorrow.boundingBox()).height, before.height);
    await options.getByRole("button", { name: "Максим" }).click();
    await choose(options, "Без проекта", "Тест");
    await tomorrow.locator(".record").click();
    await tomorrow.getByText("≈ 17:30–18:00").waitFor();
    await start(card, "Задача");
    await card.locator(".message").fill("Разговорная практика");
    await card.getByRole("button", { name: "Время и срок" }).click();
    await card.getByLabel("Время", { exact: true }).fill("утром");
    assert.equal(await card.locator(".quickTimes button").count(), 0);
    await card.getByRole("button", { name: "Крайний срок" }).click();
    assert.equal(await card.locator(".timeRange").isVisible(), false);
    await card.locator(".dueDays button").last().click();
    await choose(card, "Без повтора", "На следующий день");
    await card.locator(".record").click();
    const daily = card.getByRole("checkbox", { name: "Разговорная практика" });
    const practice = card
      .locator(".taskTitle")
      .filter({ hasText: "Разговорная практика" });
    await practice.getByText(/Утром · Срок до/).waitFor();
    await practice.click();
    await card
      .locator(".inlineTask")
      .getByRole("button", { name: "Время и срок" })
      .click();
    assert.equal(
      await card.locator(".inlineTask .timeRange input").inputValue(),
      "Утром",
    );
    await card.locator(".inlineTask .dueField").click();
    await card.getByRole("button", { name: "Убрать срок" }).click();
    await card.locator(".inlineTask .record").click();
    await practice.getByText("Утром", { exact: true }).waitFor();
    await daily.check();
    const copy = tomorrow.getByRole("checkbox", {
      name: "Разговорная практика",
    });
    await copy.waitFor();
    await daily.uncheck();
    assert.equal(await copy.count(), 0);
    assert.equal(await card.locator(".dayActions .wallet").count(), 0);
    await start(card, "Задача");
    await card.locator(".message").fill("Вождение");
    const optionsToday = card.locator(".taskOptions");
    await optionsToday.getByRole("button", { name: "Сумма" }).click();
    const amountInput = optionsToday.getByPlaceholder("Сумма");
    const currencyButton = optionsToday.locator(".currencySymbol button");
    await amountInput.fill("12");
    const smallCurrency = await currencyButton.boundingBox();
    assert((await amountInput.boundingBox()).width < 32);
    await amountInput.fill("1234567");
    assert((await currencyButton.boundingBox()).x > smallCurrency.x + 35);
    await amountInput.fill("10,50");
    await choose(optionsToday, "$", "€");
    assert.equal(
      await optionsToday.locator(".amountStatus").isVisible(),
      false,
    );
    await choose(optionsToday, "Без проекта", "Тест");
    await optionsToday.getByRole("button", { name: "Максим" }).click();
    assert.match(
      await optionsToday
        .getByRole("button", { name: "Сумма", exact: true })
        .textContent(),
      /10,50.*€/,
    );
    assert.equal(
      await optionsToday.locator(":scope > .editorSelect.filled").textContent(),
      "Тест",
    );
    await card.locator(".record").click();
    await card.locator(".taskTitle").filter({ hasText: "Вождение" }).click();
    const edit = card.locator(".inlineTask");
    await edit.getByRole("button", { name: "Время и срок" }).click();
    await edit.getByLabel("Время", { exact: true }).fill("1600");
    assert.equal(
      await edit
        .getByRole("button", { name: "Максим" })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await edit
        .getByLabel("Проект", { exact: true })
        .locator("option:checked")
        .textContent(),
      "Тест",
    );
    await edit.getByRole("button", { name: "Сумма", exact: true }).click();
    assert.equal(
      await edit.getByLabel("Валюта", { exact: true }).inputValue(),
      "EUR",
    );
    await edit.locator(".record").click();
    await card
      .locator(".taskTitle")
      .filter({ hasText: "Вождение" })
      .getByText("16:00")
      .waitFor();
    await card.locator(".taskAmount").click();
    const payment = card.locator(".moneyEditor");
    assert.equal(await payment.getByPlaceholder("Сумма").inputValue(), "10.5");
    assert.equal(
      await payment.getByLabel("Валюта", { exact: true }).inputValue(),
      "EUR",
    );
    await payment.getByRole("button", { name: "Сменить на доход" }).click();
    await payment.getByLabel("Сохранить сумму").click();
    assert.match(await card.locator(".taskAmount").textContent(), /^\+.*€/);
    await page.getByRole("button", { name: "Обзор", exact: true }).click();
    const review = page.locator(".review");
    await review.getByLabel("Проект").selectOption({ label: "Тест" });
    await review.getByLabel("Человек").selectOption({ label: "Максим" });
    assert.equal(await review.locator(".balanceGrid").count(), 1);
    await review.getByLabel("Показать").selectOption("money");
    await review.getByText("Вождение", { exact: true }).click();
    await card.locator(".taskAmount").waitFor();
    await page.getByText("К обзору").click();
    await review.getByText("Полгода", { exact: true }).click();
    assert.equal(await review.locator(".balanceGrid").count(), 1);
    assert.equal(await review.locator(".monthLink").count(), 1);
    await review.getByText("Год", { exact: true }).click();
    await review.locator(".monthLink").click();
    assert(await review.getByText("Выбрать день").isVisible());
    await review.getByText("Выбрать день").click();
    await review.locator("[aria-current=date]").click();
    await card.locator(".taskAmount").waitFor();
    await page.getByTitle("Закрыть").click();
    await page.locator("article").waitFor({ state: "detached" });
    await page.evaluate(() => show());
    await card.locator(".taskAmount").waitFor();
    await tomorrow.getByText("≈ 17:30–18:00").waitFor();
    await start(tomorrow, "Задача");
    const title = tomorrow.locator(".message");
    {
      const clock = options.getByRole("button", { name: "Время и срок" });
      await title.fill("утром с Максимом забрать Анну");
      const max = options.getByRole("button", { name: "Максим" });
      const anna = options.getByRole("button", { name: "Анна" });
      assert.equal(await max.getAttribute("aria-pressed"), "true");
      assert.equal(await anna.getAttribute("aria-pressed"), "true");
      await max.click();
      await title.fill("утром с Максимом на прогулку");
      assert.equal(await max.getAttribute("aria-pressed"), "false");
      assert.equal(await anna.getAttribute("aria-pressed"), "false");
      await title.fill("утром решить два билета ПДД");
      assert.equal(await clock.textContent(), "Утром");
      assert(
        await title.evaluate((el) => el === el.getRootNode().activeElement),
      );
      await title.fill("решить два билета ПДД");
      assert.equal(await clock.textContent(), "");
      await title.fill("утром решить два билета ПДД");
      await title.press("Enter");
      const tickets = tomorrow
        .locator(".taskTitle")
        .filter({ hasText: "решить два билета ПДД" });
      await tickets
        .getByText("решить два билета ПДД", { exact: true })
        .waitFor();
      await tickets.getByText("Утром", { exact: true }).waitFor();
      await tickets.click();
      const editor = tomorrow.locator(".inlineTask");
      await editor.locator(".message").fill("с 9 до 10 решить два билета ПДД");
      await editor.locator(".record").click();
      await tickets.getByText("09:00–10:00").waitFor();
      await tickets.click();
      await editor.locator(".message").fill("вечером решить два билета ПДД");
      await editor.getByRole("button", { name: "Время и срок" }).click();
      await editor.getByRole("button", { name: "Убрать время" }).click();
      await editor.locator(".record").click();
      await tickets
        .getByText("вечером решить два билета ПДД", { exact: true })
        .waitFor();
      assert.equal(await tickets.locator("time").count(), 0);
    }
    await start(tomorrow, "Задача");
    const phrase = "вечером сделать максиму уроки";
    await title.fill(phrase + " -20azn");
    const wallet = options.getByRole("button", { name: "Сумма", exact: true });
    assert.match(await wallet.textContent(), /-20\s*₼/);
    await title.fill(phrase);
    assert.equal(await wallet.textContent(), "");
    await title.fill(phrase + " -20azn");
    await title.press("Enter");
    const homework = tomorrow
      .locator(".taskTitle")
      .filter({ hasText: "сделать максиму уроки" });
    await homework
      .getByText("сделать максиму уроки", { exact: true })
      .waitFor();
    await homework.getByText("Вечером · Максим", { exact: true }).waitFor();
    await homework.click();
    const change = tomorrow.locator(".inlineTask");
    await change.getByRole("button", { name: "Сумма", exact: true }).click();
    assert.equal(
      await change.getByLabel("Валюта", { exact: true }).inputValue(),
      "AZN",
    );
    assert.equal(await change.getByPlaceholder("Сумма").inputValue(), "20");
    console.log(engine.name(), "OK");
  } finally {
    await browser.close();
  }
}
