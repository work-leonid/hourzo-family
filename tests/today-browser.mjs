import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium, webkit } from "playwright-core";

process.env.PLANNER_PORT = "0";
const { server } = await import("../scripts/planner-preview.mjs");
if (!server.listening) await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port + "/";
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(engine === chromium ? { channel: "chrome" } : {});
    try {
      for (const width of [1600, 390, 320]) {
        const mobile = width < 700;
        const page = await browser.newPage({
          viewport: { width, height: mobile ? 812 : 900 },
          isMobile: mobile, hasTouch: mobile,
          colorScheme: width === 320 ? "dark" : "light",
        });
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on("pageerror", e => errors.push(e.message));
        await page.clock.install({ time: new Date(2025, 1, 18, 12) });
        await page.addInitScript(() => {
          sessionStorage.demoEvents = JSON.stringify([
            {year:2025,plan:{id:"birthday",a:48,b:48,name:"Мира",category:6,c:1,kind:0,annual:true,anniversary:"02-18",birthYear:1994}},
            {year:2025,plan:{id:"meeting",a:48,b:48,name:"Встреча",category:2,c:1,kind:0,time:"11:00"}},
          ]);
          sessionStorage.plannerPreview ??= JSON.stringify({
            version:1, links:[], items:[
              {type:"task",id:"one",slot:"2025-02-18",title:"Забрать торт"},
              {type:"task",id:"two",slot:"2025-02-19",title:"Купить кофе"},
              {type:"task",id:"three",slot:"inbox",title:"Без срока"},
            ],
          });
        });
        await page.goto(url);
        const root = page.locator("[data-planner-root]");
        const tabs = page.locator(mobile ? "#dayNavigation" : ".homeTabs");
        const agenda = root.locator(".dayAgenda");
        const title = root.locator(".stamp time");
        const check = root.getByRole("checkbox",{name:"Забрать торт"});
        await root.locator(".birthday").getByText(/Мира/).waitFor();
        assert.match(await root.locator(".birthday").innerText(), /31 год/);
        assert.equal(await root.locator(".appointment input").count(),0);
        assert.equal(await root.locator(".dayEntry").count(),0);
        const capture = root.locator(".inlineCapture");
        const height = async () => Math.round((await root.locator(".homePlus").boundingBox()).y);
        const initialHeight = await height();
        await root.locator(".homePlus").click();
        const quick = capture.locator(".message");
        await quick.fill("Проверить длинный текст задачи и сохранить высоту");
        assert.equal(await height(),initialHeight);
        await quick.press("Escape");
        const before = await check.boundingBox();
        await check.click();
        assert(await check.isChecked());
        assert.deepEqual(await check.boundingBox(),before);
        assert.equal(await agenda.locator(".doneFold").count(),0);
        await root.locator(".quickMenu").click();
        await root.locator(".pageTabs").getByText("Задачи").click();
        await root.locator(".taskFilters").waitFor();
        assert.equal(await agenda.locator(".appointment").count(),0);
        await agenda.getByText("Купить кофе").waitFor();
        await check.click();
        await root.locator(".taskFilters").getByText("Входящие").click();
        await agenda.getByText("Без срока").waitFor();
        assert.equal(await check.count(),0);
        await root.locator(".homePlus").click();
        const input = root.locator(".inlineCapture .message");
        await input.fill("Новая задача");
        await input.press("Enter");
        await agenda.getByText("Новая задача").waitFor();
        await input.evaluate(e=>e.blur());
        await tabs.getByText("Сегодня").click();
        await check.waitFor();
        assert.equal(await check.isChecked(), false);
        await root.locator(".stamp button.nextWeek").click();
        await agenda.getByText("Купить кофе").waitFor();
        await root.locator(".stamp button.previousWeek").click();
        assert.equal(await title.getAttribute("datetime"), "2025-02-18");
        await root.locator(".dayName").click();
        await root.locator(".feedWeek").waitFor();
        await page.keyboard.press("Escape");
        await root.locator(".birthday button").click();
        await root.locator('form[slot="event"]').waitFor();
        await root.locator(".eventBack").click();
        await root.locator(".dailyNote").click();
        const note = root.locator('.dock[data-date] .message');
        const editor = root.locator(".dock[data-date]");
        await editor.getByRole("button",{name:"С вопросами"}).click();
        await note.fill("Столик на шестерых");
        await editor.getByRole("button",{name:"Дальше"}).click();
        await note.fill("Вечерняя прогулка");
        await editor.getByRole("button",{name:"Свернуть"}).click();
        let guarded = false;
        page.once("dialog", async dialog => {
          guarded = dialog.type() === "confirm";
          await dialog.dismiss();
        });
        await editor.locator("button.dismiss").click();
        assert(guarded);
        assert.equal(await note.inputValue(),"Столик на шестерых\n\nВечерняя прогулка");
        await root.locator('.dock[data-date] button.confirm').click();
        await root.locator(".journal").waitFor();
        await root.locator(".stamp button.calendar").click();
        await root.locator(".calendarEvent input").first().press("Escape");
        assert(await root.locator(".planner").evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        if (mobile) {
          await root.locator(".dayName").click();
          await root.locator(".mobileCalendar").click();
          await root.waitFor({state:"detached"});
          await tabs.getByText("Проекты").click();
          await root.locator(".projectShortcuts").getByText("Все задачи").click();
          await agenda.getByText("Новая задача").waitFor();
        } else {
          await page.locator('#board .day[data-date="2025-02-25"]').click();
          await root.locator('.stamp time[datetime="2025-02-25"]').waitFor();
        }
        await page.addInitScript(()=>{
          sessionStorage.fixtureRecipient="yes";
          sessionStorage.plannerPreview = JSON.stringify({
            version:1, links:[{source:"task",target:"project",kind:"partOf"}],
            items:[{type:"project",id:"project",title:"Дизайн"},
              {type:"task",id:"task",slot:"2025-02-18",title:"Палитра"},
              {type:"task",id:"next",slot:"2025-02-18",title:"Отдать в печать",after:"task"}],
          });
        });
        await page.goto(url);
        const blocked = root.getByRole("checkbox",{name:"Отдать в печать"});
        assert(await blocked.isDisabled());
        const link = root.locator(".projectLink");
        const titleBox = await root.getByText("Палитра",{exact:true}).boundingBox();
        const tagBox = await link.boundingBox();
        assert(tagBox.y >= titleBox.y + titleBox.height - 1 && Math.abs(tagBox.x-titleBox.x)<2);
        await link.click();
        assert.equal(await root.locator(".todayAlongside").isVisible(),!mobile);
        const projectBox = await root.boundingBox();
        const corner = await root.locator(".projectOverview .feedTask > input").first().evaluate(el => getComputedStyle(el).borderRadius);
        assert.equal(corner, "4px");
        const rightActions = await Promise.all([
          ".quickBar .quickMenu", ".projectSettings summary",
          ".projectOverview button.sun", "section>.bookHead button.plus"
        ].map(selector => root.locator(selector).first().boundingBox()));
        const centers = rightActions.map(box => box.x + box.width / 2);
        assert(Math.max(...centers) - Math.min(...centers) < 1);
        assert((await root.locator(".projectOverview .feedTask").first().boundingBox()).height <= 40);
        if (!mobile) {
          const todayBox = await root.locator(".todayAlongside").boundingBox();
          assert.equal(todayBox.x + todayBox.width, width - 12);
          assert.equal(projectBox.y + projectBox.height, 900 - 12);
          assert.equal(projectBox.x + projectBox.width, todayBox.x);
          assert.equal(todayBox.y, projectBox.y);
          const side = root.locator(".todayAlongside");
          await side.locator("button.nextWeek").click();
          await side.locator('.stamp time[datetime="2025-02-19"]').waitFor();
          await side.locator(".dayName").click();
          await side.locator('.feedWeek button[data-date="2025-02-18"]').click();
          await side.locator(".homePlus").click();
          await side.locator(".sideEntry input").fill("Проверить почту");
          await side.locator(".sideEntry input").press("Enter");
          await side.getByRole("checkbox",{name:"Проверить почту"}).waitFor();
          assert(await root.locator(".projectOverview").isVisible());
        }
        await root.locator(".aboutProject").fill("Цвета и шрифты");
        await capture.locator(".addDaily").click();
        await quick.fill("Шрифты");
        await quick.press("Enter");
        await root.locator(".projectOverview button.sun[aria-pressed=false]").click();
        await root.locator(".projectTitle button.previousWeek").click();
        await agenda.getByText("Шрифты",{exact:true}).waitFor();
        await agenda.locator(".feedTask").filter({has:page.locator('input[aria-label="Палитра"]')}).locator("button.moreDots").click();
        await root.locator(".taskMenu").getByText("Чек-лист").click();
        const step = root.locator(".subtasks form input");
        await step.fill("Основной цвет");
        await step.press("Enter");
        await root.locator(".substep input[type=checkbox]").click();
        assert(await blocked.isEnabled());
        await agenda.locator(".feedTask").filter({hasText:"Шрифты"}).locator("button.moreDots").click();
        await root.locator(".taskMenu").getByText("Поручить задачу").click();
        const sheet = root.locator(".delegation");
        await sheet.locator(".assignmentTime input").fill("15:30");
        await sheet.locator(".shareTask").click();
        await sheet.waitFor({state:"detached"});
        await agenda.getByText("Анна · 15:30").click();
        await sheet.getByText("Отозвать").click();
        await sheet.waitFor({state:"detached"});
        assert.equal(await agenda.getByText("Анна · 15:30").count(),0);
        assert.deepEqual(errors, []);
        await page.close();
        console.log(engine.name(),width,"today and tasks OK");
      }
    } finally { await browser.close(); }
  }
} finally { server.close(); }
