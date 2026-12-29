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
      for (const width of [1600, 850, 320]) {
        const mobile = width < 600;
        const page = await browser.newPage({
          viewport: { width, height: mobile ? 812 : 900 },
          isMobile: mobile,
          hasTouch: mobile,
          colorScheme: mobile ? "dark" : "light",
        });
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.setDefaultTimeout(5000);
        await page.clock.install({ time: new Date(2027, 0, 1, 12) });
        await page.addInitScript(() => {
          sessionStorage.demoEvents = JSON.stringify([
            {
              year: 2027,
              plan: {
                id: "a",
                name: "Каток",
                a: 1,
                b: 1,
                c: 2,
                category: 5,
                time: "10:00",
                kind: 0,
                people: ["Анна"],
              },
            },
            {
              year: 2027,
              plan: { id: "holiday", name: "Каникулы", a: 7, b: 9, c: 1, category: 0, kind: 1 },
            },
            {
              year: 2027,
              plan: { id: "trip", name: "В горах", a: 6, b: 10, c: 2, category: 3, kind: 0 },
            },
            ...["Музей", "Бассейн", "Тренировка", "Экскурсия", "Встреча с друзьями"].map(
              (name, i) => ({
                year: 2027,
                plan: { id: "visit-" + i, name, a: 8, b: i === 4 ? 9 : 8, c: 1, category: 10, kind: i % 3 === 1 ? 1 : 0 },
              }),
            ),
          ]);
          sessionStorage.plannerPreview ??= JSON.stringify({
            version: 1,
            items: [
              { type: "project", title: "Поездка", id: "project" },
              {
                type: "task",
                title: "Заказать билеты",
                id: "book",
                slot: "m2027-01",
                rank: 2,
                due: "2027-01-03",
              },
              { type: "task", title: "Ещё задача", id: "other", slot: "inbox" },
              {
                type: "task",
                title: "Из декабря",
                id: "old",
                slot: "2026-12-20",
              },
            ],
            links: [{ source: "book", target: "project", kind: "partOf" }],
          });
        });
        await page.goto(width === 850 ? url + "?view=planner" : url);
        const root = page.locator("[data-planner-root]");
        const tabs = root.locator(".planTabs");
        const day = (d) => root.locator('[data-plan-date="' + d + '"]');
        const item = (id) => root.locator('[data-task-id="' + id + '"]');
        const pool = root.locator(".planPool");
        const monthTasks = root.locator('[data-plan-period="m2027-01"]');
        const weekTasks = root.locator('[data-plan-period="w2026-12-28"]');
        await root.locator(".homePlan").click();
        await day("2027-01-02").getByText("Каток").waitFor();
        assert.equal(await root.locator(".planDay").count(), 7);
        assert.equal(
          await root.locator(".planDay").first().getAttribute("data-plan-date"),
          "2026-12-28",
        );
        if (mobile) await root.locator(".planGoals textarea").click();
        else await root.locator(".planGoals button.pencil").click();
        assert(
          await root
            .locator(".planGoals textarea")
            .evaluate((el) => el.matches(":focus")),
        );
        await root.locator(".planGoals textarea").fill("Съездить за город");
        const newTask = root.getByRole("button", {
          name: "Добавить задачу",
          exact: true,
        });
        const form = root.locator(".planComposer");
        const action = (name) =>
          form.getByRole("button", { name, exact: true });
        const when = form.locator(".planWhen");
        const option = (key) =>
          form.locator('.planPicker [data-slot="' + key + '"]');
        async function pick(key) {
          await when.click();
          assert(await form.evaluate((el) => el.scrollWidth <= el.clientWidth));
          const head = await form
            .locator(".planPickerGrid span")
            .first()
            .boundingBox();
          const firstWeek = await form
            .locator(".planPickerGrid button")
            .first()
            .boundingBox();
          assert(head.y + head.height <= firstWeek.y + 1);
          await option(key).click();
          assert.equal(await when.getAttribute("aria-expanded"), "false");
        }
        const entry = form.locator(".message");
        await newTask.click();
        assert.match(await when.innerText(), /С 28 .* по 3 января/);
        await entry.press("Escape");
        await newTask.click();
        assert(await entry.evaluate((el) => el.matches(":focus")));
        await entry.fill("Купить чай");
        await entry.press("Enter");
        await pool.getByText("Купить чай").waitFor();
        assert.equal(await root.locator(".planSide").count(), 0);
        assert.equal(await root.getByText("Купить чай").count(), 1);
        await weekTasks.getByText("Купить чай").waitFor();
        assert.equal(
          await root.locator(".planDay").getByText("Купить чай").count(),
          0,
        );
        const weekAgenda = root.locator(".planAgenda");
        const before = await weekAgenda.boundingBox();
        const goal = await root.locator(".planGoals").boundingBox();
        assert(
          mobile
            ? goal.y + goal.height <= before.y
            : before.x + before.width <= goal.x,
        );
        await root.locator(".planOther").click();
        await root
          .locator(".planFold summary")
          .filter({ hasText: "Незавершённые" })
          .click();
        await item("old").getByText("Из декабря").waitFor();
        if (!mobile) {
          assert.deepEqual(await weekAgenda.boundingBox(), before);
          assert(
            (await root.locator(".planSources").boundingBox()).x >= goal.x,
          );
        }
        await root.locator(".planOther").click();
        await tabs.getByText("Месяц").click();
        const grid = root.locator(".planGrid");
        const busy = day("2027-01-09");
        const events = busy.locator(".planLine.event");
        assert.equal(await events.count(), 4);
        assert.equal(await grid.locator(".planMore").count(), 0);
        assert.equal(await busy.locator(".event.tentative").count(), 1);
        assert.equal(await day("2027-01-10").locator(".event").count(), 0);
        const bars = grid.locator(".planSpans .event");
        assert.equal(await bars.count(), 3);
        assert.equal(await grid.getByText(/Каникулы/).count(), 1);
        assert.equal(await day("2027-01-11").getByText("В горах").count(), 1);
        assert.match(await busy.locator(".planDateLink").getAttribute("aria-label"), /Каникулы/);
        const holiday = bars.filter({ hasText: "Каникулы" });
        assert(await bars.evaluateAll(nodes => nodes.every((node, index) => {
          const box = node.getBoundingClientRect();
          const width = node.parentElement.getBoundingClientRect().width;
          const striped = getComputedStyle(node).backgroundImage.includes("repeating-linear-gradient");
          return Math.abs(box.width - width * (4 - index) / 7) < 10 &&
            striped === (index !== 0) && node.scrollWidth <= node.clientWidth + 1 &&
            (!index || box.top >= nodes[index - 1].getBoundingClientRect().bottom);
        })));
        const lastBar = await bars.last().boundingBox();
        assert((await events.first().boundingBox()).y >= lastBar.y + lastBar.height - 1);
        await holiday.click();
        assert(await busy.locator(".planDayLink").evaluate(el => el.matches(":focus")));
        await tabs.getByText("Месяц").click();
        assert(await events.evaluateAll(nodes => nodes.every((node, index) => {
          const box = node.getBoundingClientRect();
          const striped = getComputedStyle(node).backgroundImage.includes("repeating-linear-gradient");
          return box.height > 0 && striped === (index % 3 === 1) &&
            node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1 &&
            (!index || box.top >= nodes[index - 1].getBoundingClientRect().bottom);
        })));
        const monthBefore = await grid.boundingBox();
        const monthGoal = await root.locator(".planGoals").boundingBox();
        assert(
          mobile
            ? monthGoal.y + monthGoal.height <= monthBefore.y
            : monthBefore.x + monthBefore.width <= monthGoal.x,
        );
        assert.equal(monthGoal.x, goal.x);
        assert.equal(monthGoal.width, goal.width);
        await root.locator(".planOther").click();
        await root
          .locator(".planFold summary")
          .filter({ hasText: "Входящие" })
          .click();
        await item("other").waitFor();
        if (!mobile) assert.deepEqual(await grid.boundingBox(), monthBefore);
        await root.locator(".planOther").click();
        assert.equal(await root.locator(".planCell").count(), 31);
        assert(
          await root
            .locator(".planCell .planNumber")
            .evaluateAll((numbers) =>
              numbers.every((el) => el.scrollHeight <= el.clientHeight + 1),
            ),
        );
        await root.locator(".planNav button.nextWeek").click();
        assert.equal(await root.locator(".planCell").count(), 28);
        await root.locator(".planNav button.today").click();
        await root.locator(".planGoals textarea").fill("Освоить коньки");
        await newTask.click();
        assert.equal(await when.innerText(), "В течение января");
        await entry.fill("Купить билеты");
        await when.click();
        await page.keyboard.press("Escape");
        assert.equal(await when.getAttribute("aria-expanded"), "false");
        await pick("2027-01-11");
        assert.match(await when.innerText(), /11 января/);
        await pick("w2027-01-11");
        assert.equal(await when.innerText(), "С 11 по 17 января");
        assert.equal(await entry.inputValue(), "Купить билеты");
        assert(await form.evaluate((el) => el.scrollWidth <= el.clientWidth));
        await action("Добавить").click();
        await root
          .locator('[data-plan-period="w2027-01-11"]')
          .getByText("Купить билеты")
          .waitFor();
        assert.equal(
          await root.getByText("Купить билеты", { exact: true }).count(),
          1,
        );
        await newTask.click();
        await entry.fill("Закрыть сезон завтра");
        assert.match(await when.innerText(), /2 января/);
        await pick("m2027-01");
        await entry.press("Enter");
        await pool.getByText("Закрыть сезон").waitFor();
        await monthTasks.getByText("Закрыть сезон").waitFor();
        await weekTasks.getByText("Купить чай").waitFor();
        assert.equal(
          await root.locator(".planCell").getByText("Купить чай").count(),
          0,
        );
        await weekTasks.getByRole("checkbox", { name: "Купить чай" }).click();
        assert.equal(await weekTasks.count(), 0);
        assert.equal(
          await root.getByText("Заказать билеты", { exact: true }).count(),
          1,
        );
        const weekPlus = root.locator(".planWeekAdd").nth(1);
        assert(await weekPlus.isHidden());
        await newTask.click();
        await pick("w2027-01-04");
        await entry.fill("Отправить письмо");
        await entry.press("Enter");
        const flexible = root.locator('[data-plan-period="w2027-01-04"]');
        const title = flexible.locator(".editableTitle");
        await weekPlus.click();
        assert.match(await when.innerText(), /4 по 10 января/);
        await action("Закрыть").click();
        const weekBox = await title.boundingBox();
        const daily = await busy.locator(".planEntries").boundingBox();
        const monday = await day("2027-01-11").locator(".planDateLink").boundingBox();
        assert(weekBox.y >= daily.y + daily.height - 1);
        assert(weekBox.y + weekBox.height <= monday.y + 1);
        assert.equal(await root.locator(".planWeekdays>span").count(), 7);
        await title.click();
        await title.press("ControlOrMeta+a");
        await page.keyboard.insertText("Отправить открытку");
        await title.press("Enter");
        assert.equal(await root.getByText("Отправить открытку").count(), 1);
        if (!mobile) {
          const date = day("2027-01-08");
          const target = width <= 960 ? date.locator(".planDateHead") : date;
          await target.click({ position: { x: 5, y: 5 } });
          assert.match(await when.innerText(), /8 января/);
          await action("Закрыть").click();
          await target.hover();
          await date.locator("button.plus").click();
          await entry.fill("Проверить почту");
          await entry.press("Enter");
          await date.getByText("Проверить почту").waitFor();
          await date.getByRole("checkbox", { name: "Проверить почту" }).click();
          assert.equal(await root.locator(".planCell").count(), 31);
          await date.getByText("Проверить почту").waitFor({ state: "hidden" });
        }
        await item("book").locator(".planMove").click();
        if (mobile) {
          await root.locator(".planTargetWeek").first().click();
        } else {
          const prompt = root.locator(".planPrompt");
          await prompt.waitFor();
          await page.keyboard.press("Escape");
          assert.equal(await prompt.count(), 0);
          await pool.getByText("Заказать билеты").waitFor();
          await item("book").locator(".planMove").click();
          await prompt.getByText("Отмена").press("Tab");
          assert(
            await root
              .locator(".planWeekLink")
              .first()
              .evaluate((el) => el.matches(":focus")),
          );
          await page.keyboard.press("Enter");
        }
        assert.equal(await item("book").count(), 1);
        await weekTasks.getByText("Заказать билеты").waitFor();
        assert.equal(await monthTasks.getByText("Заказать билеты").count(), 0);
        if (!mobile) {
          await item("book").locator(".planMove").click();
          await root.locator(".planPrompt").getByText("В план месяца").click();
          await pool.getByText("Заказать билеты").waitFor();
          await root.locator(".toast button.undo").click();
          await root
            .locator('[data-plan-period="w2026-12-28"]')
            .getByText("Заказать билеты")
            .waitFor();
          await item("book").locator(".planMove").click();
          await root.locator(".planPrompt").getByText("Отмена").click();
          assert.equal(await root.locator(".planPrompt").count(), 0);
        }
        await day("2027-01-02").locator(".planDateLink").click();
        await pool.getByText("Заказать билеты").waitFor();
        assert.equal(
          await root.locator(".planGoals textarea").inputValue(),
          "Съездить за город",
        );
        if (engine === chromium && !mobile) {
          await item("book").dragTo(day("2027-01-02"));
          await day("2027-01-02").getByText("Заказать билеты").waitFor();
          await root.locator(".toast button.undo").click();
          await pool.getByText("Заказать билеты").waitFor();
        }
        await item("book").locator(".planMove").click();
        if (mobile) await root.locator(".planTargetDays button").nth(5).click();
        else {
          await root
            .locator(".planPrompt")
            .getByText("Другие варианты")
            .click();
          await root.locator(".planTargetDays").waitFor();
          await page.keyboard.press("Escape");
          await item("book").locator(".planMove").click();
          await day("2027-01-02").click();
        }
        await day("2027-01-02").getByText("Заказать билеты").waitFor();
        assert.equal(await weekTasks.locator(".feedTask").count(), 0);
        await day("2027-01-03")
          .getByText(/Срок · Заказать/)
          .waitFor();
        await day("2027-01-02").locator("button.plus").click();
        const add = entry;
        await add.fill("Взять коньки");
        await add.press("Enter");
        await day("2027-01-02").getByText("Взять коньки").waitFor();
        assert(
          await root
            .locator(".planning")
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        );
        await page.waitForFunction(() =>
          JSON.parse(sessionStorage.plannerPreview).items.some(
            (i) => i.title === "Взять коньки",
          ),
        );
        const saved = await page.evaluate(() =>
          JSON.parse(sessionStorage.plannerPreview),
        );
        assert.equal(
          saved.items.find((i) => i.title === "Отправить открытку")?.slot,
          "w2027-01-04",
        );
        const task = saved.items.find((i) => i.id === "book");
        assert.equal(task.slot, "2027-01-02");
        assert.equal(task.due, "2027-01-03");
        assert.equal(task.rank, undefined);
        assert.equal(saved.focus["m2027-01"], "Освоить коньки");
        assert.equal(
          saved.items.find((i) => i.title === "Закрыть сезон").slot,
          "m2027-01",
        );
        assert.equal(
          saved.items.find((i) => i.title === "Купить чай").slot,
          "w2026-12-28",
        );
        assert(saved.items.find((i) => i.title === "Купить чай").done);
        assert.equal(saved.links[0].target, "project");
        await day("2027-01-02").locator(".planDayLink").click();
        await root.locator(".currentDay").getByText("Взять коньки").waitFor();
        await page.reload();
        if (mobile) {
          // Mobile calendar links restore the month after a reload.
          await page
            .locator('#dayNavigation [data-section="planning"]')
            .click();
        } else {
          await root.locator(".quickMenu").click();
          await root.locator(".pageTabs").getByText("Планирование").click();
        }
        await day("2027-01-02").getByText("Взять коньки").waitFor();
        // Adding a task keeps all individual events and ranges visible in the month.
        await tabs.getByText("Месяц").click();
        await newTask.click();
        await entry.fill("Подготовить рюкзак");
        await pick("2027-01-09");
        await action("Добавить").click();
        await day("2027-01-09").getByText("Подготовить рюкзак").waitFor();
        assert.equal(await root.locator(".planCell").count(), 31);
        assert.equal(await events.count(), 4);
        assert.equal(await bars.count(), 3);
        await tabs.getByText("Неделя").click();
        await newTask.click();
        await entry.fill("Проверить страховку");
        await pick("m2027-01");
        await action("Добавить").click();
        await monthTasks.getByText("Проверить страховку").waitFor();
        assert.deepEqual(errors, []);
        await page.close();
        console.log(engine.name(), width, "week and month planning OK");
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
