import { chromium, webkit } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { openCalendar } from "../server/database.mjs";
import { calendarServer } from "../server/api.mjs";

const dir = mkdtempSync(join(tmpdir(), "family-browser-"));
const db = openCalendar(dir);
const socket = createServer().listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
socket.close();
const host = "127.0.0.1:" + port;
const server = calendarServer(db, host).listen(port, "127.0.0.1");
await once(server, "listening");
let browser;
const errors = [];
function event(name, a, b = a, category = 3) {
  return { id: randomUUID(), name, a, b, category, c: 1, kind: 1 };
}
function save(year, upsert) {
  assert.ok(
    db.patch(year, { format: 3, revision: db.version(), upsert, remove: [] }),
  );
}
const trip = event("Север", 185, 205),
  second = event("Юг", 206, 236);
save(2027, [
  trip,
  second,
  { ...event("Каникулы", 170, 242, 0), kind: 0 },
  { ...event("Спорт", 0, 58, 5), weekdays: [2, 4, 6] },
  event("Зима", 1, 4, 4),
]);
try {
  browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e);
  });
  const patches = [];
  page.on("request", (req) => {
    if (req.method() === "PATCH") patches.push(req.postDataJSON());
  });
  const go = async (y) => {
    await page.goto("http://" + host + "/?year=" + y);
    await page.waitForSelector(".day[data-day]", { state: "attached" });
  };
  const wait = async (fn) => {
    const response = page.waitForResponse(
      (r) => r.request().method() === "PATCH",
    );
    await fn();
    assert.equal((await response).status(), 200);
    await page.waitForFunction(
      async () => !(await import("/client/storage.js")).waiting,
    );
  };
  // A busy day must not turn a whole trip into a row of "+1" badges.
  save(2035, [
    { ...event("Праздник", 66, 66, 0), kind: 0 },
    event("Выходной", 66, 66, 0),
    { ...event("Поездка", 64, 69), kind: 0 },
    { ...event("Гости", 72, 75, 9), kind: 0 },
    event("Отпуск", 93, 97, 4),
    ...Array.from({ length: 10 }, (_, i) => event("План " + i, 110, 110, 4)),
    ...[1, 2, 3].flatMap(i => [
      { ...event("Занятие " + i, 120, 150, 5), weekdays: [2] },
      event("Период " + i, 120, 150, 4),
    ]),
  ]);
  await go(2035);
  const journey = page.locator('.bar[data-start="64"][data-end="69"]');
  assert.equal(await journey.count(), 1);
  assert.equal(await journey.textContent(), "Поездка · 6 дней");
  assert.equal(await page.locator(".extra").count(), 0);
  const pattern = (bar) => bar.evaluate(node => getComputedStyle(node).backgroundImage);
  const tentative = page.locator('.bar[data-start="66"]').filter({ hasText: "Выходной" });
  assert.equal(await pattern(journey), "none");
  assert.match(await pattern(tentative), /repeating-linear-gradient/);
  assert.match(await tentative.getAttribute("aria-label"), /Под вопросом/);
  assert.match(await pattern(page.locator(".bar.back").first()), /repeating-linear-gradient/);
  assert.match(await pattern(page.locator(".occurrence").first()), /repeating-linear-gradient/);
  assert.equal(await page.locator('.bar[data-start="72"]').textContent(), "Гости");
  assert.match(await page.locator('.bar[data-start="93"]').textContent(), /Отпуск · 5 дней/);
  await journey.hover();
  await page.locator("#agenda.preview").waitFor();
  assert.match(await page.locator("#agenda .entry").filter({ hasText: "Поездка" }).innerText(), /6 дней/);
  await tentative.hover();
  await page.locator("#agenda .entry.tentative").waitFor();
  assert.match(await page.locator("#agenda .entry.tentative").innerText(), /Под вопросом/);
  const checkCrowdedDay = async () => {
    const bars = page.locator('.bar[data-start="110"]');
    assert.equal(await bars.count(), 10);
    assert.ok(await bars.evaluateAll(nodes => {
      const row = nodes[0].closest(".row").getBoundingClientRect();
      const rects = nodes.map(node => node.getBoundingClientRect()).sort((a, b) => a.y - b.y);
      return rects.every((r, i) => r.top >= (rects[i - 1]?.bottom ?? row.top) && r.bottom <= row.bottom);
    }));
  };
  await checkCrowdedDay();
  assert.equal(await page.locator('.bar.back[data-start="120"]').count(), 3);
  assert.equal(await page.locator('.occurrence').count(), 15);
  await page.getByText("Апрель", { exact: true }).first().click();
  await checkCrowdedDay();
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("http://" + host + "/?year=2035&month=3");
  const busyCell = page.locator('#mobileMonth [data-day="110"]');
  await busyCell.waitFor();
  assert.equal(await busyCell.locator("i").count(), 10);
  assert.equal(await busyCell.locator("i.tentative").count(), 10);
  assert.equal(await page.locator('#mobileDays [data-day="110"] .list span').count(), 10);
  const cellBox = await busyCell.boundingBox();
  const dots = await busyCell.locator(".marks").boundingBox();
  assert.ok(dots.x >= cellBox.x && dots.x + dots.width <= cellBox.x + cellBox.width);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.mouse.move(0, 0);
  await go(2027);
  // Cursor movement within a day must not reposition the preview or the grid.
  const geometry = () => page.evaluate(() => [
    scrollX, scrollY, document.documentElement.scrollWidth,
    ...Array.from(document.querySelectorAll("#board .row"), row => {
      const r = row.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    })
  ]);
  const initial = await geometry();
  for (const [day, selector] of [[4,"#agenda.preview"],[23,"#tip"],[30,"#tip"],[175,"#agenda.preview"]]) {
    const rect = await page.locator('.day[data-day="' + day + '"]').boundingBox();
    await page.mouse.move(rect.x + 3, rect.y + 6);
    const popup = page.locator(selector);
    await popup.waitFor({state:"visible"});
    const box = await popup.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 1440);
    await page.mouse.move(rect.x + rect.width - 4, rect.y + rect.height - 6, {steps:5});
    assert.deepEqual(await popup.boundingBox(), box);
    assert.deepEqual(await geometry(), initial);
  }
  await page.mouse.move(15, 20);
  await page.locator("#agenda").waitFor({state:"hidden"});
  console.log("Hover geometry OK");
  const firstDay = await page.locator('[data-date="2027-05-12"].day').boundingBox();
  const lastDay = await page.locator('[data-date="2027-05-22"].day').boundingBox();
  await page.mouse.move(firstDay.x + 5, firstDay.y + 5);
  await page.mouse.down();
  await page.mouse.move(lastDay.x + 5, lastDay.y + 5, { steps: 4 });
  await page.mouse.up();
  await page.locator("form").waitFor();
  const range = page.locator(".draftRange");
  await range.waitFor();
  const bounds = await range.boundingBox();
  assert.ok(Math.abs(bounds.x - firstDay.x) < 1);
  assert.ok(Math.abs(bounds.x + bounds.width - lastDay.x - lastDay.width) < 1);
  await page.keyboard.press("Escape");
  await range.waitFor({ state: "detached" });

  await page.click("#more");
  await page.click("#quickText");
  await page.fill("#panel .query","турция 1 неделя зимой");
  await page.getByRole("button",{name:"Уточнить",exact:true}).click();
  await page.fill("#panel .query","весной и начало поездки на субботу");
  assert.match(await page.locator(".tripRules").innerText(),/в субботу/);
  const spring=await page.locator("#panel .result strong").allInnerTexts();
  assert.equal(spring.length,3);
  assert.ok(spring.every(s=>/^сб/i.test(s)),spring.join(", "));
  await page.fill("#panel .query","А если на 10 дней?");
  assert.match(await page.locator("#panel .result").first().innerText(), /10 д/);
  await page.getByRole("button",{name:"Назад",exact:true}).click();
  const selected = page.locator("#panel [aria-selected=true]");
  assert.equal(await page.locator("#panel .result").count(),3);
  assert.equal(await page.locator(".quickSummary strong").innerText(),"турция");
  assert.match(await selected.innerText(), /Лучший вариант/);
  await page.keyboard.press("ArrowDown");
  assert.match(await selected.innerText(), /≈ Спорт × 3/);
  await page.screenshot({path:"test-results/quick-choices.png"});
  await page.keyboard.press("ArrowUp");
  assert.match(await selected.innerText(), /дек/i);
  await page.keyboard.press("Enter");
  assert.equal(await page.inputValue("#from"),"2027-12-01");
  assert.equal(await page.inputValue("#until"),"2027-12-07");
  const draft = page.locator(".draftRange");
  await draft.waitFor();
  await page.screenshot({path:"test-results/quick-editor.png"});
  const proposed = await draft.boundingBox();
  const editor = await page.locator("form").boundingBox();
  assert.ok(proposed.y+proposed.height <= 901 && (editor.x >= proposed.x+proposed.width || editor.y+editor.height <= proposed.y));
  await page.click("#flexLengthButton");
  await page.locator("#choiceList button").filter({hasText:/^2 недели$/i}).click();
  assert.ok((await draft.boundingBox()).width > proposed.width*1.9);
  await page.keyboard.press("Escape");
  await draft.waitFor({state:"detached"});
  await page.click("#search");
  await page.keyboard.press("ArrowDown");
  assert.equal(await selected.getAttribute("id"),"plan-option-1");
  await page.keyboard.press("ArrowUp");
  assert.equal(await selected.getAttribute("id"),"plan-option-0");
  await page.fill("#panel .query", "Юг");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#panel[open]").count(), 0);
  await page.click("#search");
  await page.mouse.click(10, 10);
  await page.locator("#panel").waitFor({ state: "hidden" });
  await page.getByText("Август", { exact: true }).first().click();
  const zoom = page.locator(".zoomed .bar");
  await zoom.first().waitFor();
  const rects = await zoom.evaluateAll((bars) =>
    bars
      .map((x) => x.getBoundingClientRect().toJSON())
      .sort((a, b) => a.top - b.top),
  );
  assert.equal(rects.length, 2);
  assert.ok(
    rects[0].bottom < rects[1].top &&
      rects[1].bottom < 240 &&
      rects.every((r) => r.height >= 30),
  );
  await page.screenshot({
    path: "test-results/zoom.png",
    clip: { x: 0, y: 0, width: 1440, height: 230 },
  });
  await go(2027);
  assert.equal(await page.locator(".occurrence").count(), 25);
  const winter = await page
    .locator(".bar")
    .filter({ hasText: "Зима" })
    .elementHandle();
  const north = page.locator(".bar").filter({ hasText: "Север" }).first();
  async function move(el) {
    let { x, y, width, height } = await el.boundingBox();
    x += width / 2;
    y += height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 43, y, { steps: 6 });
    await page.mouse.up();
  }
  await wait(() => move(north));
  assert.equal(patches[0].upsert.length, 1);
  assert.equal(patches[0].upsert[0].id, trip.id);
  assert.equal(patches[0].upsert[0].a, 186);
  assert.equal(await winter.evaluate((el) => el.isConnected), true);
  await wait(() => move(north.locator('[data-edge="b"]')));
  assert.equal(db.read(2027).plans[0].b, 207);
  assert.equal(db.read(2027).plans[1].a, 206);
  await wait(() => page.click("#undo"));
  assert.equal(db.read(2027).plans[0].b, 206);
  await north.click();
  await page.locator(".entry").filter({ hasText: "Север" }).click();
  await page.fill("#time", "0930");
  assert.deepEqual(await page.locator("#quickTimes button").allTextContents(),["09:00","09:15","09:30","09:45","10:00"]);
  await page.keyboard.press("Enter");
  assert.equal(await page.isVisible("#eventCity"),false);
  await page.click("#time");
  assert.ok(await page.isVisible("#eventCity"));
  await page.click("#eventCity");
  await page.fill("#categorySearch", "Дубай");
  await page.click("#choiceList button");
  assert.equal(await page.inputValue("#eventZone"), "Asia/Dubai");
  assert.match(await page.textContent("#eventCity span"), /Дубай/);
  await page.click(".planTitle input");
  assert.equal(await page.isVisible("#eventCity"),false);
  assert.match(await page.textContent("#localTime"), /09:30 Дубай/);
  const star=page.locator("#favorite");
  assert.equal(await star.getAttribute("aria-pressed"),"false");
  await star.click();
  assert.equal(await star.getAttribute("aria-pressed"),"true");
  assert.ok(await star.evaluate(b=>getComputedStyle(b.querySelector("svg")).fill!=="none" && b.clientWidth<=34));
  assert.ok(await north.evaluate(b=>getComputedStyle(b.querySelector("span"),"::before").content.includes("★")));
  await star.click();
  assert.equal(await star.getAttribute("aria-pressed"),"false");
  await star.click();
  const avatars = root => page.locator(root+" .familyAvatar").evaluateAll(nodes => nodes.map(node => {
    const style = getComputedStyle(node);
    return [node.textContent,style.backgroundColor,style.color,style.width,style.height];
  }));
  const headerAvatars = await avatars("#people");
  assert.equal(headerAvatars.length,4);
  assert.equal(new Set(headerAvatars.map(row => row[1])).size,4);
  assert.deepEqual(await avatars("#owners"),headerAvatars);
  await page.click("#owners button:nth-child(2)");
  assert.deepEqual(await avatars("#owners"),headerAvatars);
  assert.equal(await page.locator("#owners button:nth-child(2)").getAttribute("aria-pressed"),"true");
  await page.locator("#owners").screenshot({path:"test-results/avatars.png"});
  await wait(() => page.click("form button[type=submit]"));
  assert.equal(db.read(2027).plans[0].important, true);
  assert.equal(db.read(2027).plans[0].timeZone, "Asia/Dubai");
  assert.deepEqual(db.read(2027).plans[0].people, ["Иван"]);
  await page.reload();
  await page.waitForSelector(".bar.important");
  await north.click();
  await page.locator(".entry").filter({ hasText: "Север" }).click();
  await star.click();
  assert.equal(await north.evaluate(b=>b.classList.contains("important")),false);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".bar.important");
  await page.click("#more");
  await page.click("#overview");
  assert.ok((await north.boundingBox()).height >= 32);
  await page.getByText("Сезоны", { exact: true }).click();
  assert.equal(await page.locator(".row").count(), 5);
  assert.equal(await page.locator(".label .season-icon").count(), 5);
  const backgrounds = await page.locator(".row[data-season]").evaluateAll(rows =>
    rows.map(row => getComputedStyle(row).backgroundColor));
  assert.equal(new Set(backgrounds).size, 4);
  assert.equal(backgrounds[0], backgrounds[4]);
  await page.locator("#board").screenshot({path:"test-results/seasons.png"});
  const hoverColors = new Set();
  for (const season of ["winter", "spring", "summer", "autumn"]) {
    const cell = page.locator(`.row[data-season="${season}"] .day:not(.off)`).first();
    const heading = page.locator(`.row[data-season="${season}"] .month`).nth(season === "autumn" ? 1 : 0);
    await heading.hover();
    const tint = await heading.evaluate(el => getComputedStyle(el).backgroundColor);
    await cell.hover({position:{x:4,y:12}});
    assert.equal(await cell.evaluate(day => getComputedStyle(day).backgroundColor), tint);
    hoverColors.add(tint);
  }
  assert.equal(hoverColors.size, 4);
  await page.waitForSelector('#tip[data-season="autumn"]:visible');
  await page.screenshot({path:"test-results/season-hover.png"});
  await page.getByText("Плакат", { exact: true }).click();
  const poster = page.locator(".row[data-season]");
  assert.equal(await poster.count(), 12);
  assert.deepEqual(await poster.evaluateAll(rows => rows.map(row=>getComputedStyle(row).backgroundColor)),
    [0,0,1,1,1,2,2,2,3,3,3,0].map(i => backgrounds[i]));
  await page.locator("#board").screenshot({path:"test-results/poster-colors.png"});
  await page.locator(".label").nth(2).click();
  assert.equal(await poster.getAttribute("data-season"), "spring");
  await page.locator("#scope button").last().click();
  await page.getByText("Сезоны", {exact:true}).click();
  await page.locator(".label").first().click();
  await page.locator("#scope button").nth(1).click();
  assert.deepEqual(await page.locator(".month").evaluateAll(nodes=>nodes.map(el=>el.dataset.season)),["winter","spring"]);
  assert.equal(await page.locator(".seasonBand").evaluate(el=>getComputedStyle(el).backgroundColor),backgrounds[1]);
  await page.locator("#scope button").nth(1).click();
  await page.locator("#board").screenshot({path:"test-results/march-april.png"});
  await page.locator("#scope button").last().click();
  await page.getByText("Плакат", {exact:true}).click();
  await page.click("#more");
  await page.click("#overview");
  await page.click("#filter");
  await page.getByText("Только важные").click();
  assert.equal(await page.locator(".bar").count(), 1);
  await page.getByText("Сбросить фильтры").click();
  await page.click('[data-day="280"]');
  const title = page.locator(".planTitle input");
  const font = () => title.evaluate(el=>getComputedStyle(el).fontSize);
  const initialFont = await font();
  const originalDate=await page.inputValue("#from");
  await title.fill("Поездка 19–24 мая в 10:00");
  assert.equal(await page.inputValue("#from"),originalDate);
  await page.click("#phrase button");
  assert.equal(await page.inputValue("#from"),"2027-05-19");
  assert.equal(await page.inputValue("#until"),"2027-05-24");
  assert.equal(await page.inputValue("#time"),"10:00");
  await page.click("#phrase button");
  assert.equal(await page.inputValue("#from"),originalDate);
  assert.equal(await page.inputValue("#time"),"");
  await title.fill("Теннис по средам в 18:30");
  await page.click("#phrase button");
  assert.equal(await title.inputValue(),"Теннис");
  assert.equal(await font(),initialFont);
  assert.equal(await page.inputValue("#time"),"18:30");
  assert.equal(await page.inputValue("#repeat"),"weekly");
  assert.equal(await page.locator("#days .on").evaluate(el=>el.value),"3");
  await page.click("#phrase button");
  assert.equal(await page.inputValue("#repeat"),"none");
  await title.fill("Событие");
  const editorBox = () => page.locator("form").boundingBox();
  const fields = page.locator(".when .editorField, .choices .editorField");
  await page.mouse.move(0, 0);
  const styles = await fields.evaluateAll(nodes => nodes.map(node => {
    const css = getComputedStyle(node);
    return [css.height, css.borderRadius, css.backgroundColor, css.fontSize, css.paddingInline];
  }));
  assert.equal(styles.length, 4);
  for (const style of styles) assert.deepEqual(style, styles[0]);
  const previousDates = await page.locator("#from,#until").evaluateAll(nodes => nodes.map(n=>n.value));
  await page.click("#dateButton");
  await page.click("#dateButton .dateClose");
  assert.equal(await page.isVisible("#calendarPicker"),false);
  assert.deepEqual(await page.locator("#from,#until").evaluateAll(nodes => nodes.map(n=>n.value)), previousDates);
  const beforeMenu = await editorBox();
  await page.click("#categoryButton");
  assert.deepEqual(await editorBox(), beforeMenu);
  assert.equal(await page.locator("#choiceList .choiceIcon").count(),13);
  await page.fill("#categorySearch","выходные");
  await page.click("#choiceList button");
  assert.match(await page.innerText("#categoryButton"), /Каникулы и выходные/);
  await page.click("#categoryButton");
  await page.fill("#categorySearch","поезд");
  await page.click("#choiceList button");
  assert.equal(await page.inputValue("#category"),"3");
  const beforeRepeat = await editorBox();
  await page.click("#repeatButton");
  assert.deepEqual(await editorBox(), beforeRepeat);
  const menuBox = await page.locator("#choicePanel").boundingBox();
  assert.ok(menuBox.y >= 0 && menuBox.y + menuBox.height <= page.viewportSize().height);
  await page.locator("#choiceList button").first().click();
  for(const [value,edge] of [["0000","00:00"],["2359","23:59"]]){
    await page.fill("#time",value);
    const times=await page.locator("#quickTimes button").allTextContents();
    assert.equal(times.length,5);
    assert.ok(times.includes(edge)&&times.every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)));
  }
  await page.fill("#time","");
  assert.ok(await page.isVisible("#clearTime"));
  await page.locator("form").screenshot({path:"test-results/editor-empty-time.png"});
  await page.click("#clearTime");
  assert.equal(await page.isVisible("#clockPicker"),false);
  assert.equal(await page.isVisible("#clearTime"),false);
  await page.fill("#time","1000");
  await page.locator("#quickTimes button").nth(2).click();
  await page.click("#time");
  assert.deepEqual(await page.locator("#quickTimes button").allTextContents(),["09:30","09:45","10:00","10:15","10:30"]);
  await page.locator("form").screenshot({path:"test-results/editor-new.png"});
  await page.click("#clearTime");
  await wait(() => page.click("form button[type=submit]"));
  const created = patches.at(-1).upsert[0];
  assert.ok(created.id);
  await wait(() => page.click("#undo"));
  assert.deepEqual(patches.at(-1).remove, [created.id]);
  await north.click();
  await page.locator(".entry").filter({ hasText: "Север" }).click();
  await page.locator("form input").first().fill("Поездка");
  save(2027, [{ ...second, name: "Другая правка" }]);
  await page.click("form button[type=submit]");
  const idle = () => page.evaluate(async () => {
    const storage = await import("/client/storage.js");
    await storage.pending;
    if (storage.waiting) throw Error("Save queue did not drain");
  });
  await idle();
  assert.equal(await page.isVisible("#notice"), false);
  assert.deepEqual(patches.at(-1).upsert.map(p => p.id), [trip.id]);
  assert.deepEqual(
    db
      .read(2027)
      .plans.slice(0, 2)
      .map((p) => p.name),
    ["Поездка", "Другая правка"],
  );
  const status = await page.evaluate(
    async () =>
      (
        await fetch("/api/2027", {
          headers: {
            "If-None-Match":
              '"' + (await (await fetch("/api/2027")).json()).revision + '"',
          },
        })
      ).status,
  );
  assert.equal(status, 304);
  await page.setViewportSize({ width: 390, height: 844 });
  await go(2027);
  assert.equal(await page.locator("#mobileDays>button[data-day]").count(), 31);
  assert.equal(await page.locator("#mobileMonth button").count(),31);
  await page.locator("#mobileMonth button").nth(4).click();
  await page.waitForSelector("#agenda .entry");
  await page.keyboard.press("Escape");
  await page.screenshot({path:"test-results/mobile-events.png"});
  await page.click("#more");
  await page.click("#appearance");
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),"dark");
  await page.click("#quickText");
  await page.fill("#panel .query","Турция в августе на неделю");
  await page.locator("#panel .result").first().click();
  assert.equal(await page.inputValue("#from"),"2027-08-25");
  assert.equal(await page.inputValue("#until"),"2027-08-31");
  await page.keyboard.press("Escape");
  await page.screenshot({path:"test-results/mobile-dark.png"});
  await page.click("#more");
  await page.click("#review");
  await page.waitForSelector("#panel .result");
  await page.keyboard.press("Escape");
  await page.click("#soon");
  await page.waitForSelector("#panel .result");
  await page.click("#dismiss");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await go(2027);
  const menu = async (key) => {
    await page.click("#more");
    await page.click("#" + key);
  };
  await menu("history");
  await page.locator(".change summary").first().click();
  page.once("dialog", (d) => d.accept());
  await wait(() => page.locator(".change .revert").first().click());
  assert.equal(db.read(2027).plans[0].name, "Север");
  assert.equal(db.read(2027).plans[1].name, "Другая правка");
  await page.locator("#panel").waitFor({state:"hidden"});
  await page.keyboard.press("Control+k");
  await page.fill(".query", "север");
  await page.keyboard.press("Enter");
  await page.click("#dateButton");
  await page.check("#flexible");
  await page.click("#flexMonthButton");
  await page.locator("#choiceList button").filter({hasText:/^Июль$/i}).click();
  await page.click("#flexLengthButton");
  await page.locator("#choiceList button").filter({hasText:/^3 недели$/i}).click();
  await wait(() => page.click("form button[type=submit]"));
  assert.equal(db.read(2027).plans[0].flexMonth, "2027-07");
  await page.click("#scope button:last-child");
  const box = await north.boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(1420, box.y + 10, { steps: 5 });
  await page.waitForSelector(".drag-preview");
  assert.match(await page.locator("#tip").innerText(), /Гибкие/);
  await wait(() => page.mouse.up());
  const moved = db.read(2027).plans[0];
  assert.deepEqual([moved.a, moved.b], [191, 211]);
  assert.equal(db.read(2027).plans[1].a, 206);
  await menu("windows");
  for (const n of [7, 14, 21])
    await page.click('.thresholds [value="' + n + '"]');
  await page.click(".primary");
  assert.ok((await page.locator(".day.available").count()) >= 21);
  await page.click("#modes button");
  assert.equal(await page.locator(".day.available").count(), 0);
  page.once("dialog", (d) => d.accept("План Б"));
  await wait(() => menu("duplicate"));
  await menu("compare");
  await page.click("#panel .result");
  assert.ok((await page.locator(".reference").count()) >= 2);
  assert.ok(
    await page
      .locator(".reference")
      .first()
      .evaluate((el) => getComputedStyle(el).pointerEvents === "none"),
  );
  await page.click("#modes button");
  await go(2030);
  await page.click('[data-day="358"]');
  await page.locator("form input").first().fill("Зимний рейс");
  await page.click("#dateButton");
  await page.click('[data-index="358"]');
  await page.click("#next");
  assert.match(await page.textContent("#monthTitle"), /2031/);
  await page.click('[data-index="374"]');
  await wait(() => page.click("form button[type=submit]"));
  const flight = db.read(2030).plans[0];
  assert.deepEqual([flight.a, flight.b], [358, 374]);
  await go(2031);
  assert.equal(db.read(2031).plans[0].id, flight.id);
  await page.locator(".bar").filter({ hasText: "Зимний рейс" }).click();
  await page.locator(".entry").first().click();
  assert.equal(await page.inputValue("#from"), "2030-12-25");
  await page.locator("form input").first().fill("Зимний перелёт");
  await wait(() => page.click("form button[type=submit]"));
  assert.equal(db.read(2030).plans[0].name, "Зимний перелёт");
  await page.reload();
  await page.waitForSelector(".bar");
  await menu("history");
  await page.locator(".change summary").first().click();
  page.once("dialog", (d) => d.accept());
  await wait(() => page.locator(".change .revert").first().click());
  assert.equal(db.read(2030).plans[0].name, "Зимний рейс");

  const current = new Date().getFullYear();
  await go(current);
  assert.equal(await page.locator(".day.today").count(), 1);
  save(2020, [
    event("Весь путь", 25, 40),
    event("Другая цель", 52, 54),
    { ...event("Школа", 60, 121, 1), kind: 0 },
  ]);
  await go(2020);
  const cross = page.locator(".bar").filter({ hasText: "Весь путь" });
  assert.equal(await cross.count(), 2);
  for (const text of await cross.allTextContents()) assert.match(text, /16 дней/);
  await cross.first().hover();
  assert.equal(await page.locator(".bar.marked.past").count(), 2);
  const route = await cross.first().boundingBox();
  await page.mouse.down();
  await page.mouse.move(route.x + route.width / 2 + 43, route.y + 10, {
    steps: 4,
  });
  await page.waitForSelector(".drag-preview");
  assert.match(await page.innerText("#tip"), /До школы/);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(db.read(2020).plans[0].a, 25);
  for (const n of [500, 1000, 3000]) {
    const y = n === 500 ? 2028 : n===1000?2029:2034;
    save(
      y,
      Array.from({ length: n }, (_, i) => {
        const a = (i * 47) % 365;
        return event("План " + i, a, Math.min(a + (i % 4), 364), 4);
      }),
    );
    await go(y);
    const result = await page.evaluate(async () => {
      const { paint, refreshPlans } = await import("/client/calendar.js");
      const { state } = await import("/client/state.js");
      const { calendarDays } = await import("/client/agenda.js");
      const measure = (fn) => {
        const start = performance.now();
        fn();
        document.body.offsetHeight;
        return performance.now() - start;
      };
      const all = [],
        one = [];
      for (let i = 0; i < 7; i++) {
        all.push(measure(() => paint(state.plans)));
        const before = state.plans;
        state.plans = before.slice();
        state.plans[i] = { ...before[i], name: "Изменение " + i };
        one.push(measure(() => refreshPlans(before)));
      }
      const median = (arr) =>
        Math.round(arr.sort((a, b) => a - b)[3] * 10) / 10;
      return {
        events: new Set([...calendarDays.values()].flat().map((p) => p.id))
          .size,
        fullMs: median(all),
        editMs: median(one),
      };
    });
    assert.equal(result.events, n);
    console.log(result);
  }
  await go(2027);
  // Force concurrent writes immediately before the first PATCH reaches the server.
  const extra = event("Новая запись", 32);
  let concurrent = extra;
  await page.route("**/api/2027", route => {
    if (concurrent && route.request().method() === "PATCH") {
      save(2027, [concurrent]);
      concurrent = null;
    }
    return route.continue();
  });
  await page.evaluate(async () => {
    const { commit } = await import("/client/storage.js");
    const { state } = await import("/client/state.js");
    for (const note of ["Первая", "Вторая"])
      commit(state.plans.map((p,i) => i ? p : {...p, note}));
  });
  await idle();
  assert.ok(db.read(2027).plans.some(p => p.id === extra.id));
  assert.equal(db.read(2027).plans[0].note, "Вторая");
  concurrent = {...extra, name: "Чужая версия"};
  await page.evaluate(async id => {
    const { commit } = await import("/client/storage.js");
    const { state } = await import("/client/state.js");
    commit(state.plans.filter(p => p.id !== id));
  }, extra.id);
  const retry = page.getByText("Повторить", { exact: true });
  await retry.waitFor();
  assert.equal(db.read(2027).plans.find(p => p.id === extra.id).name, "Чужая версия");
  page.once("dialog", dialog => dialog.accept());
  await wait(() => retry.click());
  assert.ok(!db.read(2027).plans.some(p => p.id === extra.id));
  assert.deepEqual(errors, []);
  console.log(browser.browserType().name(), "— все проверки пройдены");
} finally {
  await browser?.close();
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
