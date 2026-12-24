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
      const page = await browser.newPage({
        colorScheme: "dark",
        viewport: { width: 1200, height: 800 },
      });
      // Keep the day stable across reloads and separate from Wednesday/Saturday fixtures.
      const fixtureDay = new Date(2026, 11, 22, 12);
      await page.clock.install({ time: fixtureDay });
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(url + "?view=planner");
      const empty = page.locator("[data-planner-root]");
      await empty.locator(".homePlus").waitFor();
      assert.equal(
        await empty.locator(".dayEntry, .moreDays").count(),
        0,
      );
      assert(
        await page.locator(".tools > button:last-of-type#planner").isVisible(),
      );
      await page.click("#more");
      await page.click("#options #overview");
      assert.equal(
        await page.locator("#overview").getAttribute("aria-pressed"),
        "true",
      );
      await page.click("#more");
      await page.click("#overview");
      assert.equal(await page.locator("[data-planner-root] .task").count(), 0);
      await empty.locator(".homePlus").first().waitFor();
      await empty.locator(".quickMenu").click();
      await empty.locator(".pageTabs").getByText("Проекты", { exact: true }).click();
      const firstProject = empty.locator(".emptyView .collectionEntry");
      const create = firstProject.getByRole("button", { name: "Создать проект" });
      assert(await create.isDisabled());
      await firstProject.getByPlaceholder("Название проекта").fill("Ремонт кухни");
      await create.click();
      await empty.locator(".projectTitle").getByText("Ремонт кухни").waitFor();
      const month = await browser.newPage({ viewport: { width: 390, height: 812 } });
      month.setDefaultTimeout(8000);
      month.on("pageerror", (e) => errors.push(e.message));
      await month.goto(url + "?year=2027&month=0");
      const day = month.locator("#mobileDays.calendarDay");
      await day.waitFor();
      assert(await month.locator("#mobileQuick").isHidden());
      assert.equal(await day.locator(".showDays").count(), 0);
      const monthDates = month.locator("#mobileMonth button");
      await monthDates.nth(7).click();
      await day.locator(".newDayTask").click();
      const input = day.locator(".dayInput");
      await input.fill("Утром забрать заказ");
      await monthDates.nth(8).click();
      assert(await input.isHidden());
      await monthDates.nth(7).click();
      assert.equal(await input.inputValue(), "Утром забрать заказ");
      await input.press("Enter");
      await day.getByText("Утром · забрать заказ").waitFor();
      await day.locator(".dayCheck").click();
      await day.locator(".dayTask.done").waitFor();
      await day.locator(".newDayEvent").click();
      await month.locator("form input").first().fill("Встреча в парке");
      await month.locator("form button[type=submit]").click();
      await day.locator(".dayEvent").filter({hasText:"Встреча в парке"}).waitFor();
      await day.locator(".dayTask.done").click();
      const opened = month.locator("[data-planner-root] .currentDay");
      await opened.getByText("Встреча в парке", { exact: false }).first().waitFor();
      await opened.locator(".doneFold summary").click();
      await opened.getByText("забрать заказ", { exact: true }).waitFor();
      await opened.locator(".eventText").click();
      const edit = opened.locator(".calendarEvent");
      await edit.getByLabel("Название события").fill("Прогулка по набережной");
      await edit.getByLabel("Время").fill("1345");
      await edit.getByRole("button", { name: "Сохранить" }).click();
      await opened.locator(".eventText").filter({ hasText: "13:45" }).waitFor();
      await opened.locator(".dayName").click();
      await month.locator(".mobileCalendar").click();
      await day.locator(".dayEvent").filter({ hasText: "13:45" }).waitFor();
      assert.equal(await day.locator("time").getAttribute("datetime"), "2027-01-08");
      await month.locator("header nav button").nth(1).click();
      const overview = month.locator(".seasonOverview");
      await overview.locator(".busy").first().waitFor();
      assert.equal(await overview.locator("button").count(), 12);
      await overview.getByRole("button", { name: "Январь" }).click();
      await monthDates.nth(7).click();
      await day.locator(".dayEvent").filter({ hasText: "Прогулка по набережной" }).waitFor();
      assert.equal(await day.locator(".dayEvent").count(), 1);
      assert(await day.locator(".dayCheck").isChecked());
      await month.close();
      await page.evaluate(() => {
        sessionStorage.removeItem("plannerPreview");
        sessionStorage.setItem("fixtureTasks", "1");
      });
      await page.goto(url + "?view=planner");
      const shell = page.locator("[data-planner-root]");
      const tabs = shell.locator(".pageTabs");
      const card = shell.locator(".currentDay");
      await card.waitFor();
      assert.equal(await shell.locator("dialog:modal").count(), 0);
      const bar = shell.locator(".quickBar");
      const quick = shell.locator(".quickBar .message,.inlineCapture .message");
      const menu = bar.locator(".quickMenu");
      const datePicker = bar.locator(".quickDate");
      await bar.locator(".homePlus").click();
      assert(await quick.isVisible());
      assert(await tabs.isHidden());
      assert(await shell.locator(".feedWeek").isHidden());
      const top = (await bar.boundingBox()).y;
      await shell.locator(".planner").evaluate((el) => (el.scrollTop = 300));
      assert.equal((await bar.boundingBox()).y, top);

      await quick.focus();
      await page.keyboard.insertText("вечером сделать максиму уроки");
      assert(await shell.locator(".inlineCapture .taskOptions").isHidden());
      assert(
        (await quick.boundingBox()).width >
          (await bar.boundingBox()).width - 170,
      );
      await shell.locator(".inlineCapture button.adjust").click();
      assert(await shell.locator(".inlineCapture .taskOptions").isVisible());
      await shell.locator(".inlineCapture button.adjust").click();
      await quick.press("Enter");
      await card.getByText("сделать максиму уроки", { exact: true }).waitFor();
      assert.equal(await quick.inputValue(), "");
      assert(
        await quick.evaluate((el) => el.getRootNode().activeElement === el),
      );
      await quick.fill("обед в 14:00");
      await quick.press("Enter");
      const order = await card
        .locator(
          ".dayAgenda .editableTitle,.dayAgenda .eventText>span,.dayAgenda .anytime",
        )
        .allTextContents();
      assert.deepEqual(order.slice(0, 5), [
        "Созвон с клиентом",
        "Забрать девочек",
        "обед",
        "сделать максиму уроки",
        "Найти старые скриншоты",
      ]);
      const lunch = card.getByRole("checkbox", { name: "обед" });
      await lunch.click();
      await card.locator(".doneFold summary").click();
      assert(await lunch.isChecked());
      await lunch.click();
      const taskRow = card.locator(".feedTask").filter({ hasText: "обед" });
      await taskRow.locator(".editableTitle").press("Shift+F10");
      await shell.locator(".taskMenu[open]").waitFor();
      await page.keyboard.press("Escape");
      await shell.locator(".taskMenu").waitFor({ state: "detached" });
      await taskRow.dispatchEvent("pointerdown", {
        pointerType: "touch",
        isPrimary: true,
        clientX: 990,
        clientY: 330,
      });
      await shell.locator(".taskMenu[open]").waitFor();
      await page.keyboard.press("Escape");
      await shell.locator(".taskMenu").waitFor({ state: "detached" });
      await taskRow.click({button:"right"});
      await shell.getByText("Добавить в проект", {exact:true}).click();
      await shell.locator(".projectChoices").getByText("Агентство", {exact:true}).click();
      await taskRow.click({button:"right"});
      await shell.getByText("Сменить проект", {exact:true}).click();
      await shell.getByText("Убрать из проекта", {exact:true}).click();
      await taskRow.hover();
      const addNote = bar.locator(".dailyNote");
      assert.equal(await addNote.evaluate(el => getComputedStyle(el).opacity), "1");
      await addNote.click();
      await card.getByRole("button",{name:"Развернуть запись"}).click();
      const fullNote = shell.locator(".noteFullscreen textarea");
      await fullNote.fill("Черновик");
      await fullNote.press("Escape");
      assert.equal(await card.locator(".dock[data-date] .message").inputValue(),"Черновик");
      await card.locator(".dock[data-date] .message").press("Escape");
      for (const name of ["Проекты", "Без даты", "Дневник", "Обзор"]) {
        await menu.click();
        await tabs.getByText(name, { exact: true }).click();
        assert(await tabs.isHidden());
        if (name === "Дневник") {
          assert.equal(await quick.count(), 0);
          assert(await shell.locator(".reader").isVisible());
        } else assert(await quick.isVisible());
      }
      assert.equal(await tabs.getByText("Обзор").count(), 1);
      const periods = bar.locator(".feedPeriods");
      const geometry = () => Promise.all(
        [bar, quick, menu, datePicker, periods].map(el => el.boundingBox()),
      );
      const dayLayout = await geometry();
      for (const range of ["Полгода", "Год", "Месяц"]) {
        await periods.getByText(range, { exact: true }).click();
        const agenda = shell.locator(".review .dayEntry").filter({
          has: page.locator('time[datetime="2026-12-22"]'),
        });
        await agenda.locator(".dayAgenda .feedTask").first().waitFor();
        assert.deepEqual(await agenda.locator(
          ".dayAgenda .editableTitle,.dayAgenda .eventText>span,.dayAgenda .anytime",
        ).allTextContents().then(items => items.filter(i => i !== "Без времени").sort()), [...order].sort());
        assert(await agenda.locator(".dayText .excerpt").first().isVisible());
        assert.deepEqual(await geometry(), dayLayout);
        assert.equal(await shell.locator(".reviewGroup,.monthExcerpt,.feedTotals").count(), 0);
      }
      await shell.locator(".reviewFilters .editorSelect").last().click();
      await shell.locator("#choiceList").getByText("Записи", { exact: true }).click();
      assert.equal(await shell.locator(".balanceGrid").count(), 0);
      await periods.getByText("Год", {exact:true}).click();
      await periods.getByText("Дни").click();
      assert.equal(await tabs.getByText("Неделя").count(), 0);
      await page.locator(".brand .profile").click();
      const settings = page.locator(".settings-dialog");
      assert.equal(await page.locator(".brand .profile").count(), 1);
      assert.equal(await settings.getByRole("button", {name:/^Начало недели/}).count(), 1);
      const currency = settings.getByRole("button", {name:/^Валюта/});
      await currency.click();
      await settings.locator("#settingsChoices").getByText("€", {exact:true}).click();
      assert.equal(await currency.textContent(), "€");
      await settings.getByLabel("Вернуться в календарь").click();
      assert.equal(await settings.isVisible(), false);
      await page.reload();
      await card.waitFor();
      assert.equal(await card.getByTitle("Изменить или перенести").count(), 0);
      await card.locator(".feedTask").first().click({ button: "right" });
      await shell.getByRole("button", { name: "Сумма", exact: true }).click();
      const editor = shell.locator(".propertyPanel");
      const mark = editor.locator(".currencySymbol span");
      assert.equal(await mark.textContent(), "€");
      await mark.click();
      await shell.locator("#choiceList").getByText("₽").click();
      assert.equal(await mark.textContent(), "₽");
      await editor.getByPlaceholder("Сумма").fill("20");
      await editor.getByLabel("Сохранить сумму").click();
      await card.getByText("Агентство", { exact: true }).first().click();
      await shell.locator(".projectSettings summary").click();
      await shell.getByText("Добавить сумму", { exact: true }).click();
      const payment = shell.locator(".moneyEditor");
      assert.equal(
        await payment.locator(".currencySymbol span").textContent(),
        "€",
      );
      await payment.getByPlaceholder("Сумма").fill("123");
      await payment.getByLabel("Сменить на доход").click();
      await payment.getByLabel("Сохранить сумму").click();
      await shell
        .locator(".projectSettings")
        .getByText(/123.*€/)
        .first()
        .waitFor();
      await menu.click();
      await tabs.getByText("Сегодня").click();
      await card.locator(".dayName").click();
      const weekRange = shell.locator(".focusToggle");
      const strip = shell.locator(".strip");
      assert.equal(await strip.locator("button").count(), 31);
      await shell.locator(".weekBar").getByLabel("Предыдущий месяц").click();
      assert.equal(await strip.locator("button").count(), 30);
      await shell.locator(".weekBar").getByLabel("Следующий месяц").click();
      await weekRange.click();
      assert.equal(
        await shell.locator(".weekFocus textarea:visible").count(),
        3,
      );
      await weekRange.click();
      const chosen = strip.locator('button[data-date="2026-12-24"]');
      const date = await chosen.getAttribute("data-date");
      await bar.locator(".homePlus").click();
      await quick.fill("Задача на выбранный день");
      await card.locator(".dayName").click();
      await chosen.click();
      assert(await strip.isHidden());
      assert.equal(await quick.inputValue(), "Задача на выбранный день");
      await quick.press("Enter");
      await card
        .getByText("Задача на выбранный день", { exact: true })
        .waitFor();
      await card.locator(".dayName").click();
      assert.equal(
        await card.locator(".stamp time").getAttribute("datetime"),
        date,
      );
      await shell
        .locator(".weekBar")
        .getByRole("button", { name: "Сегодня" })
        .click();
      await card.hover();
      await card.getByRole("button", { name: "Добавить событие", exact: true }).click();
      const form = card.locator(".calendarEvent");
      await form.getByLabel("Название события").fill("Встреча в парке");
      await form.getByRole("button", { name: "Добавить" }).click();
      await card.getByText("Встреча в парке").waitFor();
      await page
        .locator("#board .bar")
        .filter({ hasText: "Созвон с клиентом" })
        .first()
        .click();
      const details = shell.locator('form[slot="event"]');
      await details.waitFor();
      assert(await card.isHidden());
      await page.locator("#board .bar.marked").filter({hasText:"Созвон с клиентом"}).first().waitFor();
      assert(await page.locator("#agenda").isHidden());
      assert.equal(await details.locator(".planTitle input").inputValue(), "Созвон с клиентом");
      await details.locator("#categoryButton").click();
      await page.keyboard.press("Escape");
      assert(await details.locator("#choicePanel").isHidden());
      assert(await details.isVisible());
      await details.locator("#time").fill("11:15");
      await details.locator(".planTitle input").fill("Уточнить сроки");
      await details.locator('button[type=submit]').click();
      await card.locator('.dayName').waitFor();
      const meeting = card.locator(".eventText").filter({hasText:"Уточнить сроки"});
      await meeting.locator("time").filter({hasText:"11:15"}).waitFor();
      await meeting.click();
      await details.locator(".planTitle input").fill("Не сохранять");
      await details.locator(".eventBack").click();
      await meeting.waitFor();
      await card.locator(".appointment").filter({hasText:"Встреча в парке"}).waitFor();
      await card.locator(".task").first().waitFor();
      assert(await page.locator("#agenda").isHidden());
      const panel = await shell.boundingBox();
      const calendar = await page.locator("#scroll").boundingBox();
      assert(calendar.x + calendar.width <= panel.x);
      await page.locator("body > header nav button").nth(1).click();
      await card.waitFor();
      await page.locator("body > header nav button").first().click();
      await page.locator("#board .bar").filter({ hasText: "Уточнить сроки" }).first().click();
      await details.waitFor();
      await page.locator('#board .day[data-day="2"]').click({ force: true });
      await details.waitFor({ state: "detached" });
      await card.locator('.dayName').waitFor();
      await menu.click();
      await tabs.getByText("Сегодня", { exact: true }).waitFor();
      await page.click("#planner");
      await shell.waitFor({ state: "detached" });
      assert(
        (await page.locator("#scroll").boundingBox()).width > calendar.width,
      );
      await page.setViewportSize({ width: 800, height: 800 });
      const blank = page.locator('#board .day[data-day="30"]');
      const blankDate = await blank.getAttribute("data-date");
      await blank.click();
      await card.locator('time[datetime="' + blankDate + '"]').waitFor();
      assert.equal(await card.locator(".freeDate").count(), 0);
      await bar.locator(".homePlus").waitFor();
      assert(await page.locator("#agenda").isHidden());
      assert((await blank.boundingBox()).x < (await shell.boundingBox()).x);
      const adjacent = page.locator('#board .day[data-day="29"]');
      const nextDate = await adjacent.getAttribute("data-date");
      await adjacent.click();
      await card.locator('time[datetime="' + nextDate + '"]').waitFor();
      await page.locator('#board .planner-date[data-date="' + nextDate + '"]').waitFor();
      assert.equal(await shell.count(), 1);
      await page.click("#planner");
      await shell.waitFor({ state: "detached" });
      await page.setViewportSize({ width: 1200, height: 800 });
      await page.goBack();
      await card.waitFor();
      await page.click("#wishes");
      await page.locator("[data-wishes-root] .board").waitFor();
      await page.goBack();
      await card.waitFor();
      await page.emulateMedia({ colorScheme: "light" });
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 780 });
        await page.waitForTimeout(120);
        assert(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth));
        assert(
          Math.abs(
            (await card.boundingBox()).width - (await bar.boundingBox()).width,
          ) < 2,
        );
      }
      for (const width of [390, 560, 692]) {
        await page.setViewportSize({ width, height: 780 });
        const bottom = page.locator("#dayNavigation");
        await card.locator(".dayName").click();
        await bar.locator(".mobileCalendar").click();
        const before = await bottom.boundingBox();
        for (const key of ["calendar", "projects", "stream"]) {
          await bottom.locator('[data-section="' + key + '"]').click();
          await bottom.locator('[data-section="' + key + '"][aria-pressed=true]').waitFor({state:"attached"});
          if (key === "stream") assert(await bottom.isHidden());
          else assert.deepEqual(await bottom.boundingBox(), before);
        }
      }
      await page.setViewportSize({ width: 320, height: 780 });
      await page.goto(url + "?month=" + fixtureDay.getMonth());
      await page.click("#dayNavigation [data-section=stream]");
      await card.getByText("Встреча в парке").waitFor();
      await page.evaluate(() => {
        const sample = JSON.parse(sessionStorage.plannerPreview);
        sample.items.push({
          type: "task",
          id: "own",
          title: "Своя задача",
          slot: "later",
        });
        sessionStorage.setItem("demo", JSON.stringify(sample));
        sessionStorage.removeItem("plannerPreview");
        sessionStorage.removeItem("fixtureTasks");
        sessionStorage.removeItem("previewCalendar");
        sessionStorage.removeItem("demoEvents");
      });
      await page.goto(url + "?view=planner");
      await shell.locator(".quickBar").waitFor();
      const migrated = await page.evaluate(() =>
        JSON.parse(sessionStorage.plannerPreview),
      );
      assert(migrated.items.some((item) => item.id === "own"));
      assert(
        !migrated.items.some((item) => item.title === "Решить два билета ПДД"),
      );
      assert.deepEqual(migrated.notes, {});
      // Start with an empty feed, independent of the migration fixture.
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(url + "?view=planner");
      const entry = shell.locator(".inlineCapture .message");
      await card.locator(".dayName").click();
      await shell.locator(".weekBar").getByLabel("Предыдущий месяц").click();
      assert(await strip.locator('button[data-date="2026-11-22"]').isVisible());
      await page.keyboard.press("Escape");
      assert(await strip.isHidden());
      await bar.locator(".homePlus").click();
      await entry.fill("купить ёлку завтра");
      const tomorrow = await page.evaluate(() => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        return new Date(d - d.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 10);
      });
      assert(
        (await datePicker.getAttribute("aria-label")).includes(
          String(Number(tomorrow.slice(-2))),
        ),
      );
      await entry.press("Enter");
      await shell.locator(".toast button").click();
      await card.getByText("купить ёлку", { exact: true }).waitFor();
      assert.equal(
        await card.locator(".stamp time").getAttribute("datetime"),
        tomorrow,
      );
      assert.equal(await shell.locator(".dayEntry,.moreDays").count(), 0);
      await shell.locator(".quickMenu").click();
      await tabs.getByText("Сегодня", { exact: true }).click();
      assert.equal(await card.count(), 1);
      assert.equal(await card.getByText("купить ёлку").count(), 0);
      await bar.locator(".homePlus").click();
      await entry.fill("задача сегодня");
      await entry.press("Enter");
      await card.getByText("задача", { exact: true }).waitFor();
      const inline = card.locator(".editableTitle");
      const beforeEdit = await card
        .locator("input[type=checkbox]")
        .first()
        .boundingBox();
      await inline.click();
      assert.equal(await card.locator(".inlineTask").count(), 0);
      await inline.press("ControlOrMeta+a");
      await page.keyboard.insertText("не сохранять");
      await inline.press("Escape");
      assert.equal(await inline.textContent(), "задача");
      await inline.click();
      await inline.press("ControlOrMeta+a");
      await page.keyboard.insertText("новое название");
      await inline.press("Enter");
      assert.deepEqual(
        await card.locator("input[type=checkbox]").first().boundingBox(),
        beforeEdit,
      );
      await card.getByRole("checkbox", { name: "новое название" }).waitFor();
      const tree = shell
        .locator(".editableTitle")
        .filter({ hasText: "купить ёлку" });
      await inline.click();
      await inline.press("ControlOrMeta+a");
      await page.keyboard.insertText("новое название утром");
      await menu.click();
      await tabs.getByText("Задачи",{exact:true}).click();
      await tree.click();
      assert(await tree.evaluate((el) => el.matches(":focus")));
      await tree.press("Escape");
      await shell
        .locator(".property.clock")
        .filter({ hasText: "Утром" })
        .waitFor();
      const edited = shell.locator(".editableTitle").filter({hasText:"новое название"});
      await edited.click();
      await edited.press("ControlOrMeta+a");
      await page.keyboard.insertText("новое название вечером");
      const treeCheck = shell.getByRole("checkbox", { name: "купить ёлку" });
      await treeCheck.click();
      await shell.locator(".tasksMode .doneFold summary").click();
      assert(await treeCheck.isChecked());
      await treeCheck.click();
      assert.equal(await shell.locator(".taskGroup").count(),2);
      await page.locator("#dayNavigation [data-section=stream]").click();
      await bar.locator(".homePlus").click();
      await entry.fill(
        "позвонить в 14:30 Максиму в следующий понедельник -20azn",
      );
      assert((await shell.locator(".inlineCapture .phraseHints mark").count()) >= 4);
      const monday = await page.evaluate(() => {
        const d = new Date();
        d.setDate(d.getDate() + 8 - (d.getDay() || 7));
        return new Date(d - d.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 10);
      });
      await entry.press("Enter");
      assert.equal(await inline.textContent(), "новое название");
      await shell.locator(".toast button").click();
      await card.getByText("позвонить Максиму", { exact: true }).waitFor();
      await card.getByText("14:30", { exact: true }).waitFor();
      assert.equal(
        await card.locator(".stamp time").getAttribute("datetime"),
        monday,
      );
      const rename = async (text) => {
        await inline.click();
        await inline.press("ControlOrMeta+a");
        await page.keyboard.insertText(text);
      };
      await rename("позвонить Максиму и Анне сегодня утром -35eur");
      await card.locator(".dateHint").waitFor();
      assert.match(await card.locator(".moneyHint").textContent(), /35.*€/);
      assert.equal(await card.locator(".titleHint.people b").count(), 2);
      assert.equal(await card.locator(".property.money").isVisible(), false);
      await inline.press("Escape");
      assert.equal(await card.locator(".titleHint").count(), 0);
      assert.match(await card.locator(".property.money").textContent(), /20/);
      assert.equal(await card.locator(".property.people b").count(), 1);
      await rename("позвонить Максиму утром");
      await card.locator(".timeHint").getByText("Утром").waitFor();
      await inline.press("Escape");
      await card.getByText("14:30", { exact: true }).waitFor();
      await rename("позвонить Максиму вечером");
      await inline.press("Enter");
      assert.equal(
        await card.locator(".property.clock").textContent(),
        "Вечером",
      );
      await rename("позвонить Максиму утром");
      await inline.press("Enter");
      assert.equal(await inline.textContent(), "позвонить Максиму");
      assert.equal(
        await card.locator(".property.clock").textContent(),
        "Утром",
      );
      assert.match(await card.locator(".property.money").textContent(), /20/);
      assert.equal(await card.locator(".property.people b").count(), 1);
      await rename("позвонить Анне");
      assert.equal(
        await card.locator(".titleHint.people b").textContent(),
        "А",
      );
      await inline.press("Enter");
      assert.equal(await card.locator(".property.people b").textContent(), "А");
      await rename("позвонить");
      assert.equal(await card.locator(".property.people").isVisible(), false);
      await inline.press("Enter");
      assert.equal(await card.locator(".property.people").count(), 0);
      await rename("позвонить Максиму");
      await inline.press("Enter");
      const property = shell.locator(".propertyPanel");
      const clock = card.locator(".property.clock");
      assert((await clock.boundingBox()).y > (await inline.boundingBox()).y);
      await clock.click();
      await property.locator(".timeRange input").fill("15:45");
      await property.locator(".timeRange input").press("Enter");
      await card.getByText("15:45", { exact: true }).waitFor();
      await card.locator(".property.people").click();
      await property.getByRole("button", { name: "Анна" }).click();
      await property.locator("button.confirm").click();
      assert.equal(await card.locator(".property.people b").count(), 2);
      await rename("позвонить");
      await inline.press("Enter");
      assert.equal(await card.locator(".property.people b").textContent(), "А");
      await rename("позвонить Максиму");
      await inline.press("Enter");
      const undo = shell.locator(".toast").getByLabel("Отменить");
      await clock.hover();
      await card.getByRole("button", { name: "Убрать время" }).click();
      assert.equal(await clock.count(), 0);
      assert.equal(await card.locator(".property.money").count(), 1);
      await undo.click();
      assert.equal(await clock.textContent(), "15:45");
      await card.locator(".property.money").hover();
      await card.getByRole("button", { name: "Убрать сумму" }).click();
      assert.equal(await card.locator(".property.money").count(), 0);
      assert.equal(await clock.textContent(), "15:45");
      await undo.click();
      await card.locator(".property.money").click();
      await property.locator(".amountField input").fill("12345678");
      assert(await property.evaluate((el) => el.scrollWidth <= el.clientWidth));
      await property.locator(".amountField input").fill("35");
      await property.locator("button.confirm").click();
      assert.match(await card.locator(".property.money").textContent(), /35/);
      await clock.click();
      await property.locator(".timeRange input").fill("12:00");
      await page.keyboard.press("Escape");
      await card.getByText("15:45", { exact: true }).waitFor();
      await page.setViewportSize({ width: 1200, height: 800 });
      await page.click("#planner");
      await shell.waitFor({ state: "detached" });
      const marker = page.locator(
        '#board .plannerTasks[data-date="' + monday + '"]',
      );
      await page.goto(url + "?year=" + monday.slice(0, 4));
      await marker.waitFor();
      assert.equal(await marker.innerText(), "1");
      await marker.hover();
      await page
        .locator("#agenda .plannerEntry")
        .getByText(/позвонить Максиму/)
        .waitFor();
      await marker.click();
      await card.getByText("позвонить Максиму", { exact: true }).waitFor();
      const targetDay = page.locator('#board .day[data-day="120"]');
      const targetDate = await targetDay.getAttribute("data-date");
      await card
        .locator(".task")
        .filter({ hasText: "позвонить Максиму" })
        .dragTo(targetDay);
      await page
        .locator('#board .plannerTasks[data-date="' + targetDate + '"]')
        .waitFor();
      assert.equal(await marker.count(), 0);
      await shell.locator(".toast").getByLabel("Отменить").click();
      await marker.click();
      await card.getByRole("checkbox", { name: "позвонить Максиму" }).click();
      await card.locator(".doneFold summary").waitFor();
      assert(await marker.evaluate((el) => el.classList.contains("complete")));
      await page.click("#planner");
      await shell.waitFor({ state: "detached" });
      assert.equal(
        await page
          .locator("#board .bar")
          .filter({ hasText: "позвонить Максиму" })
          .count(),
        0,
      );
      await page.evaluate(() => {
        const notes = {};
        for (let i = 1; i <= 24; i++)
          notes["2020-01-" + String(i).padStart(2, "0")] = "Старая запись " + i;
        sessionStorage.setItem(
          "plannerPreview",
          JSON.stringify({ version: 1, items: [], links: [], notes }),
        );
      });
      await page.goto(url + "?view=planner");
      await menu.click();
      await tabs.getByText("Дневник").click();
      await shell.getByText("Старая запись 24", {exact:true}).first().waitFor();
      await shell.getByText("Старая запись 1", {exact:true}).first().waitFor();
      // Totals include the entire month, and only days with multiple payments get a subtotal.
      await page.evaluate(() => {
        sessionStorage.clear();
        sessionStorage.setItem("plannerPreview", JSON.stringify({
          version: 1, items: [], links: [],
          operations: [
            ["2026-11-30", 99900], ["2026-12-01", 50000],
            ["2026-12-22", -4000], ["2026-12-22", -16000],
          ].map(([date, cents], i) => ({id:"op"+i, title:"Платёж "+i, date, cents, currency:"USD"})),
        }));
      });
      await page.goto(url + "?view=planner");
      const sums = async grid => (await grid.locator("strong").allTextContents())
        .map(text => text.replace(/[^0-9-]/g, ""));
      await card.locator(".dayPayments .balanceGrid").waitFor();
      assert.deepEqual(await sums(card.locator(".dayPayments .balanceGrid")), ["0","200","-200"]);
      await menu.click();
      await tabs.getByText("Обзор").click();
      assert.deepEqual(await sums(shell.locator(".review > .balanceGrid")), ["500","200","300"]);
      assert.equal(await shell.locator(".review .dayPayments .balanceGrid").count(), 1);
      // An undated project task stays in the project, a dated task shares its calendar slot.
      await page.evaluate(
        ({ tomorrow }) => {
          sessionStorage.clear();
          sessionStorage.setItem(
            "plannerPreview",
            JSON.stringify({
              version: 1,
              links: [],
              items: [
                {
                  type: "task",
                  slot: "w2026-12-14",
                  id: "last-week",
                  title: "Забрать заказ",
                },
                {
                  type: "task",
                  slot: "2020-01-01",
                  id: "pending",
                  title: "Вернуть книгу",
                },
                {
                  type: "task",
                  slot: "later",
                  id: "due",
                  title: "Оплатить курс",
                  due: tomorrow,
                },
                {
                  type: "project",
                  id: "school",
                  title: "Автошкола",
                  entries: [{ date: "2020-03-02", text: "Первое занятие" }],
                },
              ],
            }),
          );
        },
        { tomorrow },
      );
      await page.goto(url + "?view=planner");
      const pending = shell.locator(".pendingTasks");
      await pending.locator("summary").click();
      assert.equal(await pending.locator(".pendingRow").count(), 2);
      await pending.getByRole("button", { name: "Перенести · Забрать заказ" }).click();
      await shell.locator(".taskMenu").getByText("Другие даты и сроки…").waitFor();
      await page.keyboard.press("Escape");
      await pending.getByRole("button", { name: "Завтра · Забрать заказ" }).click();
      assert.equal(await pending.locator(".pendingRow").count(), 1);
      await pending
        .getByRole("button", { name: "Сегодня · Вернуть книгу" })
        .click();
      await card.getByRole("checkbox", { name: "Вернуть книгу" }).waitFor();
      assert.equal(await pending.count(), 0);
      await undo.click();
      await pending.waitFor();
      await card.locator("button.nextWeek").click();
      const dueLink = shell.locator(".taskDue");
      await dueLink.click();
      await shell
        .locator(".taskMenu")
        .getByText("Завтра", { exact: true })
        .click();
      await shell.getByRole("checkbox", { name: "Оплатить курс" }).waitFor();
      assert.equal(await dueLink.count(), 0);
      await undo.click();
      await dueLink.waitFor();
      await card.locator("button.previousWeek").click();
      await menu.click();
      await tabs.getByText("Проекты", { exact: true }).click();
      assert.equal(await shell.locator(".projectSearch,.directionHead").count(), 0);
      await quick.fill("Автошкола");
      await quick.press("Enter");
      await shell.locator(".projectTitle").waitFor();
      await menu.click();
      await tabs.getByText("Проекты", { exact: true }).click();
      assert.equal(await shell.locator(".projectLine").filter({hasText:"Автошкола"}).count(), 1);
      await shell.locator(".projectList").getByText("Автошкола").click();
      assert.equal(
        await shell.locator(".projectOverview form input").count(),
        0,
      );
      await shell.locator(".addDaily").click();
      const projectInput = quick;
      await projectInput.fill(
        "завтра утром записать Максима на вождение -120azn",
      );
      await projectInput.press("Enter");
      const lesson = shell.locator(".projectOverview .feedTask").first();
      await lesson
        .getByText("записать Максима на вождение", { exact: true })
        .waitFor();
      assert.equal(
        await lesson.locator(".property.clock").textContent(),
        "Утром",
      );
      assert.match(
        await lesson.locator(".property.money").textContent(),
        /120/,
      );
      assert.equal(await lesson.locator(".property.people b").count(), 1);
      const projectTitle = lesson.locator(".editableTitle");
      await projectTitle.click();
      await projectTitle.press("ControlOrMeta+a");
      await page.keyboard.insertText("записать Анну в 10:30 сегодня -30azn");
      await projectTitle.press("Enter");
      await lesson.getByText("записать Анну", { exact: true }).waitFor();
      assert.equal(
        await lesson.locator(".property.clock").textContent(),
        "10:30",
      );
      await menu.click();
      await tabs.getByText("Без даты", { exact: true }).click();
      const heading = shell.locator(".periodBar h2");
      const week = await heading.textContent();
      await shell.locator(".periodBar button.nextWeek").click();
      assert.notEqual(await heading.textContent(), week);
      await shell.locator(".periodBar button.today").click();
      assert.equal(await heading.textContent(), week);
      assert.equal(await shell.locator(".currentDay,.period form,.journal").count(), 0);
      await shell.locator(".horizons").getByText("Месяц").click();
      assert.match(await heading.textContent(), /декабрь/i);
      await shell.locator(".horizons").getByText("На будущее").click();
      const laterInput = bar.locator(".message");
      await laterInput.fill("вечером позвонить Максиму -5azn");
      await laterInput.press("Enter");
      const laterTask = shell
        .locator(".period .feedTask")
        .filter({ hasText: "позвонить Максиму" });
      await laterTask.getByText("Вечером", { exact: true }).waitFor();
      await laterTask.locator(".editableTitle").click();
      await laterTask.locator(".editableTitle").press("ControlOrMeta+a");
      await page.keyboard.insertText("позвонить Анне завтра утром");
      await page.keyboard.press("Enter");
      await menu.click();
      await tabs.getByText("Сегодня", { exact: true }).click();
      await card.getByText("записать Анну", { exact: true }).waitFor();
      await card.locator("button.nextWeek").click();
      await card.getByText("позвонить Анне", { exact: true }).waitFor();
      await card.locator("button.previousWeek").click();
      await card.locator(".writeProjectNote").click();
      const noteInput = card.locator(".quickProjectNote .noteEditor");
      await noteInput.focus();
      await page.keyboard.insertText(
        "Лекция 3. Круговое движение\nhttps://example.org/lesson",
      );
      await noteInput.press("Control+Enter");
      const preview = card.locator(".dailyProjectNotes button");
      await preview.waitFor();
      const noteY = (await preview.boundingBox()).y;
      await preview.click();
      await shell.locator(".projectNotes .noteBody a").waitFor();
      assert.equal(await shell.getByPlaceholder("Бюджет расходов").count(), 0);
      await shell
        .locator(".projectTitle")
        .getByRole("button", { name: "Назад" })
        .click();
      assert(Math.abs((await preview.boundingBox()).y - noteY) < 3);
      await preview.click();
      assert.equal(await shell.locator(".allProjectNotes").count(), 0);
      await shell
        .locator(".projectNotes .noteBody p")
        .first()
        .click({ position: { x: 5, y: 6 } });
      const inlineNote = shell.locator(".projectNotes .noteEditor").first();
      await inlineNote.press("ControlOrMeta+a");
      await inlineNote.pressSequentially("## ");
      await page.keyboard.insertText("Круговое движение");
      await inlineNote.press("Enter");
      await inlineNote.pressSequentially("- ");
      await page.keyboard.insertText("Въезд");
      await inlineNote.press("Enter");
      await page.keyboard.insertText("Выезд");
      await inlineNote.press("Control+Enter");
      const before = await inlineNote.locator("h2").boundingBox();
      await inlineNote.locator("h2").click();
      assert.deepEqual(await inlineNote.locator("h2").boundingBox(), before);
      assert.equal(await shell.locator(".noteBody li").count(), 2);
      await shell.locator(".addDaily").click();
      await shell.locator(".inlineCapture").getByRole("button", { name: "Задача", exact: true }).click();
      await quick.fill("Второй конспект");
      await shell.locator(".inlineCapture").getByRole("button", { name: "Заметка", exact: true }).click();
      assert.equal(await quick.inputValue(), "Второй конспект");
      const rich = shell.locator(".inlineCapture .noteEditor");
      await rich.press("End");
      await rich.press("Enter");
      await page.keyboard.insertText("завтра утром -30azn");
      await rich.press("Control+Enter");
      await shell
        .locator(".noteBody")
        .filter({ hasText: "завтра утром -30azn" })
        .waitFor();
      assert(await shell.locator(".projectOverview").isVisible());
      await shell.getByRole("button", { name: "Найти в заметках" }).click();
      await shell.getByPlaceholder("Найти в заметках").fill("Круговое");
      assert.equal(await shell.locator(".projectNotes .noteBody").count(), 1);
      await shell
        .locator(".projectTitle")
        .getByRole("button", { name: "Назад" })
        .click();
      assert.equal(await preview.count(), 2);
      await preview.first().click();
      await shell.locator(".addDaily").click();
      await quick.fill("Прочитать правила");
      await quick.press("Enter");
      const undated = shell
        .locator(".projectOverview .feedTask")
        .filter({ hasText: "Прочитать правила" });
      await undated.waitFor();
      assert.equal(await undated.locator(".projectSlot").count(), 0);
      await undated.locator(".openTask").click();
      const sheet = shell.locator(".documentSheet");
      const doc = sheet.locator(".noteEditor");
      await doc.pressSequentially("## ");
      await page.keyboard.insertText("Знаки");
      await doc.press("Enter");
      await doc.pressSequentially("[] ");
      await page.keyboard.insertText("Проверить ");
      await doc.press("ControlOrMeta+b");
      await page.keyboard.insertText("ответ");
      await doc.press("ControlOrMeta+b");
      assert.equal(await doc.locator("strong").textContent(), "ответ");
      await sheet.locator(".noteEditor").press("Enter");
      await page.keyboard.insertText("Повторить");
      await sheet.locator(".noteEditor").press("Control+Enter");
      assert.equal(await sheet.locator("li").count(), 2);
      await sheet.getByRole("checkbox").first().check();
      await sheet.getByLabel("Назад").click();
      await undated.locator(".openTask").click();
      assert(await sheet.getByRole("checkbox").first().isChecked());
      await sheet.getByLabel("Назад").click();
      await undated.getByRole("checkbox").click();
      await undated.waitFor({ state: "hidden" });
      await shell.getByRole("button", { name: /Показать выполненные/ }).click();
      await undated.getByRole("checkbox").uncheck();
      await shell.locator(".addDaily").click();
      await quick.fill("завтра разобрать билеты");
      await quick.press("Enter");
      await shell
        .locator(".projectTitle")
        .getByRole("button", { name: "Назад" })
        .click();
      await card.locator("button.nextWeek").click();
      const nextDay = card;
      await nextDay.getByText("разобрать билеты").waitFor();
      await nextDay.locator(".writeProjectNote").first().click();
      await nextDay.locator(".quickProjectNote .noteEditor").focus();
      await page.keyboard.insertText("На завтра");
      await nextDay
        .locator(".quickProjectNote .noteEditor")
        .press("Control+Enter");
      await nextDay
        .locator(".dailyProjectNotes")
        .getByText("На завтра")
        .waitFor();
      await page.waitForFunction(
        (date) =>
          JSON.parse(sessionStorage.plannerPreview)
            .items.find((item) => item.id === "school")
            .entries?.some(
              (note) => note.date === date && note.text === "На завтра",
            ),
        tomorrow,
      );
      await page.reload();
      await card.locator("button.nextWeek").click();
      await nextDay
        .locator(".dailyProjectNotes")
        .getByText("На завтра")
        .waitFor();
      await card.locator("button.previousWeek").click();
      assert.equal(await preview.count(), 2);
      await page.evaluate(()=>window.planimo.openPlanner("2020-03-02"));
      await card
        .locator(".dailyProjectNotes")
        .getByText("Первое занятие")
        .waitFor();
      const savedSchool = await page.evaluate(() =>
        JSON.parse(sessionStorage.plannerPreview),
      );
      assert.equal(
        savedSchool.items.find((i) => i.title === "записать Анну").money
          .planned,
        false,
      );
      assert(
        !Object.values(savedSchool.notes || {})
          .join("")
          .includes("Круговое"),
      );
      assert.match(
        savedSchool.items.find((i) => i.title === "Прочитать правила")
          .description,
        /\[x\] Проверить/,
      );
      await preview.first().click();
      await shell
        .locator(".projectOverview .feedTask")
        .filter({ hasText: "Прочитать правила" })
        .locator(".openTask")
        .click();
      assert(await sheet.getByRole("checkbox").first().isChecked());
      await sheet.getByLabel("Назад").click();
      assert.deepEqual(errors, []);
      console.log(engine.name(), "workspace OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
