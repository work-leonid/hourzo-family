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
        await check.click();
        await tabs.getByText("Задачи").click();
        await root.locator(".taskFilters").waitFor();
        assert.equal(await agenda.locator(".appointment").count(),0);
        await agenda.getByText("Купить кофе").waitFor();
        await agenda.locator(".doneFold summary").click();
        await check.click();
        await root.locator(".taskFilters").getByText("Входящие").click();
        await agenda.getByText("Без срока").waitFor();
        assert.equal(await check.count(),0);
        await root.locator(".homePlus").click();
        const input = root.locator(".quickBar .message");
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
        await note.fill("Столик на шестерых");
        await root.locator('.dock[data-date] button.confirm').click();
        await root.locator(".journal").waitFor();
        await root.locator(".sectionHeading button.calendar").click();
        await root.locator(".calendarEvent input").first().press("Escape");
        assert(await root.locator(".planner").evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        if (mobile) {
          await tabs.getByText("Календарь").click();
          await root.waitFor({state:"detached"});
          await tabs.getByText("Задачи").click();
          await agenda.getByText("Новая задача").waitFor();
        } else {
          await page.locator('#board .day[data-date="2025-02-25"]').click();
          await root.locator('.stamp time[datetime="2025-02-25"]').waitFor();
        }
        assert.deepEqual(errors, []);
        await page.close();
        console.log(engine.name(),width,"today and tasks OK");
      }
    } finally { await browser.close(); }
  }
} finally { server.close(); }
