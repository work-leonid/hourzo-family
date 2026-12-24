import {checkFamilyWishes,checkWishes} from "./wishes-browser.mjs";
import jsQR from "jsqr";
import { chromium } from "playwright-core";
import { localCode } from "./cloud.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:8788";
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
const samEmail = "sam" + crypto.randomUUID() + "@example.org";
async function page(name, mobile = false, link = "/") {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1400, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    timezoneId: mobile ? "Asia/Dubai" : "Europe/London",
    locale: mobile ? "ru-RU" : "en-US",
  });
  const p = await context.newPage();
  p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text().slice(0, 150));
  });
  await p.goto(origin + link);
  await p
    .locator("input[type=email]")
    .fill(
      name === "Sam" ? samEmail : name + crypto.randomUUID() + "@example.org",
    );
  const previous = readFileSync(process.env.TEST_OTP_LOG, "utf8").length;
  await p.locator("form button").click();
  await p
    .locator("[autocomplete=one-time-code]")
    .fill(await localCode(previous));
  await p.locator("[autocomplete=given-name]").fill(name);
  await p.locator("form button").click();
  return p;
}
async function choose(page, label, value) {
  const select = page.locator('.settings select[aria-label="' + label + '"]');
  const text = await select.evaluate((el,key) => Array.from(el.options).find(o=>o.value===key).text, value);
  await select.locator("..").locator(".workspaceChoice").click();
  await page.locator("#settingsChoices").getByText(text, {exact:true}).click();
}
let a, b;
try {
  a = await page("Alex");
  await a.getByText("Create calendar", { exact: true }).waitFor();
  await a.locator("form input").nth(1).fill("Alex, Sam, Eva");
  await a.locator("form button").click();
  const download=a.waitForEvent("download");
  await a.getByText("Save recovery file",{exact:true}).click();
  const saved=await (await download).path();
  const backup={name:"recovery.json",mimeType:"application/json",buffer:readFileSync(saved)};
  await a.locator("input[type=file]").setInputFiles(backup);
  await a.waitForSelector("#board .row");
  const years = await a.locator("#year option").evaluateAll(options => options.map(o=>o.value));
  await a.locator("[data-planner-root] .homePlus").waitFor();
  await a.click("#planner");
  await a.locator("[data-planner-root]").waitFor({state: "detached"});
  const originalDocument = await a.evaluateHandle(() => document);
  // Switching, including Back and Forward, must not wait for the cloud.
  const held = Promise.withResolvers();
  const hold = async route => {
    await held.promise;
    await route.continue();
  };
  await a.route("**/api/**", hold);
  await a.click("#yearButton");
  const start = performance.now();
  await a.locator("#yearChoices").getByText(years[2]).click();
  await a.waitForURL(origin + "/?year=" + years[2]);
  await a.waitForSelector("#board .row");
  await a.waitForSelector("header:not([inert])");
  await a.waitForSelector('[data-date="' + years[2] + '-12-31"]');
  console.log("Year switch with API held (ms)", Math.round(performance.now() - start));
  await a.goBack();
  await a.waitForSelector('[data-date="' + years[0] + '-01-01"]');
  await a.goForward();
  await a.waitForSelector('[data-date="' + years[2] + '-01-01"]');
  assert(await originalDocument.evaluate(doc => doc === document));
  const plannerStart = performance.now();
  await a.click("#planner");
  await a.locator("[data-planner-root] .homePlus").waitFor();
  console.log("Planner reopen with API held (ms)", Math.round(performance.now() - plannerStart));
  held.resolve();
  await a.unrouteAll({ behavior: "wait" });
  await a.click("#planner");
  await a.locator("[data-planner-root]").waitFor({state: "detached"});
  assert.equal(await a.title(), "Hourzo · " + years[2]);
  assert.equal(await a.locator("#birth").getAttribute("max"), years[2]);
  await a.goto(origin + "/");
  await a.waitForSelector("#board .row");
  assert.equal(await a.inputValue("#year"), years[2]);
  await a.goto(origin + "/?year=2027");
  await a.waitForSelector("#board .row");
  assert.equal(await a.inputValue("#year"), "2027");
  await a.goto(origin + "/?year=bad");
  await a.waitForSelector("#board .row");
  assert.equal(await a.inputValue("#year"), "2027");
  await checkWishes(a);
  let automaticRequests = 0;
  const observe = req => {
    if (/\/(suggest|interpret)$/.test(req.url())) automaticRequests++;
  };
  a.on("request", observe);
  await a.click("#more");
  await a.click("#quickText");
  assert.equal(await a.locator("#quick-privacy").count(), 0);
  for (const entry of ["Catch up over espresso", "Turkey for a week in winter"]) {
    await a.fill("#panel .query", entry);
    await a.waitForTimeout(1100);
  }
  assert.equal(automaticRequests, 0);
  a.off("request", observe);
  await a.keyboard.press("Escape");
  await a.click("#more");
  await a.click("#quickText");
  await a.fill("#panel .query","Turkey for a week in winter");
  await a.keyboard.press("ArrowDown");
  assert.match(await a.locator("#panel [aria-selected=true]").innerText(), /Feb 1 .*Feb 7 .*7 days/);
  await a.keyboard.press("Enter");
  assert.equal(await a.inputValue("#from"),"2027-02-01");
  assert.equal(await a.innerText("#dateButton span"),"February 1–7");
  assert.equal(await a.innerText("#flexLength option[value='1']"),"1 day");
  await a.locator(".draftRange").waitFor();
  await a.keyboard.press("Escape");
  await a.locator(".draftRange").waitFor({state:"detached"});
  await a.locator(".brand h1").click();
  assert.equal(await a.locator("dialog[open]").count(), 0);
  await a.locator(".profile").click();
  await a.getByRole("dialog").waitFor();
  const x = await a.locator(".settings .close").boundingBox();
  assert.equal(x.width, x.height);
  const avatarStyles = selector => a.locator(selector+" .familyAvatar").evaluateAll(nodes =>
    nodes.map(n => {
      const style = getComputedStyle(n);
      return [n.textContent, style.backgroundColor, style.color, style.width, style.height];
    }));
  const calendarAvatars = await avatarStyles("#people");
  assert.equal(calendarAvatars.length, 3);
  assert.deepEqual(await avatarStyles(".settings .participants"), calendarAvatars);
  assert.deepEqual((await avatarStyles(".settings .member"))[0], calendarAvatars[0]);
  await a.screenshot({ path: "test-results/settings.png" });
  await a.keyboard.press("Escape");
  await a.getByRole("dialog").waitFor({ state: "hidden" });
  await a.locator(".profile").click();
  await a.getByLabel("Recipient’s Google email").fill(samEmail);
  await a.getByText("Create link", { exact: true }).click();
  let link = await a.locator("input[readonly]").inputValue();
  assert.ok(link.startsWith(origin + "/#"));
  // Avoid writing even a test invite to the system clipboard.
  await a.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.testCopy = value;
        },
      },
    });
  });
  await a.getByRole("button", { name: "Copy", exact: true }).click();
  await a.getByText("Copied", { exact: true }).waitFor();
  assert.ok(await a.evaluate((value) => window.testCopy === value, link));
  await choose(a, "Invite as", "viewer");
  await a.getByText(/Previous link revoked/).waitFor();
  const viewLink = await a.locator("input[readonly]").inputValue();
  assert.ok(link !== viewLink);
  await choose(a, "Invite as", "member");
  await a
    .locator(".invite-result strong")
    .filter({ hasText: "Editor" })
    .waitFor();
  const replacement = await a.locator("input[readonly]").inputValue();
  assert.ok(link !== replacement && viewLink !== replacement);
  link = replacement;
  await a.goto(origin + "/?year=2027");
  await a.waitForSelector("#board .row");
  b = await page("Sam", true, link.slice(origin.length));
  assert.equal(new URL(b.url()).hash, "");
  await b.getByText("Присоединиться", { exact: true }).click();
  await b.waitForSelector(".pair-code");
  const pair=await b.locator(".pair-code").textContent();
  await a.bringToFront();
  await a.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await a.locator(".join-notice").filter({hasText:"Sam joined the calendar"}).waitFor();
  await a.locator(".join-notice").getByText("Connect device",{exact:true}).click();
  await a.locator(".join-notice").waitFor({state:"hidden"});
  await a
    .getByRole("dialog")
    .getByText("Sam", { exact: true })
    .first()
    .waitFor();
  await a.locator(".member").filter({ hasText: "Sam" }).waitFor();
  await b.locator(".pair-time").filter({hasText:/Осталось/}).waitFor();
  await b.getByText(/Покажите код владельцу/).waitFor();
  await b.screenshot({path:"test-results/pair-mobile.png"});
  await b.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.pairCopy=value}}}));
  await b.getByText("Скопировать код",{exact:true}).click();
  assert.ok(await b.evaluate(value=>window.pairCopy===value,pair));
  await b.getByText("Скопировано ✓",{exact:true}).waitFor();
  await a.locator(".member .pending").waitFor();
  await a.getByPlaceholder("Code on new device").waitFor();
  await a.getByPlaceholder("Code on new device").fill(pair.toLowerCase().replaceAll("-"," "));
  a.once("dialog",d=>d.accept());
  await a.getByText("Connect",{exact:true}).click();
  await a.locator(".settings").waitFor({state:"hidden"});

  await b.locator("[data-planner-root] .dayName").click({timeout:15000});
  await b.locator("[data-planner-root] .mobileCalendar").click({timeout:15000});
  await b.waitForSelector("#mobileMonth button", {timeout:15000});
  assert.equal(a.url(), origin + "/?year=2027");
  await b.goto(origin + "/?year=2027&month=6");
  await b.locator("#mobileMonth button").nth(8).click();
  await b.locator(".newDayEvent").click();
  await b.locator("form input").first().fill("Picnic");
  await b.fill("#time", "1530");
  await b.keyboard.press("Enter");
  assert.equal(await b.inputValue("#eventZone"), "Asia/Dubai");
  await b.locator("form button[type=submit]").click();
  await a
    .getByText("Picnic", { exact: false })
    .first()
    .waitFor({ state: "visible" });
  await b.locator("#mobileDays .dayEvent").waitFor();
  await a.click("#search");
  await a
    .locator("#panel .result")
    .filter({ hasText: "15:30 Dubai · 12:30 London" })
    .waitFor();
  await a.keyboard.press("Escape");
  await b.locator("#mobileDays .dayEvent").first().click();
  await b.locator("form input").first().fill("Family picnic");
  await b.locator("form button[type=submit]").click();
  await a
    .getByText("Family picnic", { exact: false })
    .first()
    .waitFor({ state: "visible" });
  assert.equal(
    await b.evaluate(() => document.body.scrollWidth <= innerWidth),
    true,
  );
  assert.equal(await b.locator("#people button").count(), 4);
  await b.screenshot({ path: "test-results/phone.png" });
  await a.screenshot({ path: "test-results/desktop.png" });
  await b.locator(".profile").click();
  await b.getByText("Мои настройки", { exact: true }).waitFor();
  await b.screenshot({ path: "test-results/settings-phone.png" });
  assert.ok(
    await b
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await choose(b, "Показывать время", "Asia/Baku");
  await choose(b, "Язык", "en");
  await choose(b, "Начало недели", "0");
  await b.keyboard.press("Escape");
  await b.waitForSelector('html[lang="en"] #mobileMonth button');
  assert.equal(await b.locator("html").getAttribute("lang"), "en");
  await b.locator("#mobileMonth button").nth(8).click();
  await b
    .locator("#mobileDays")
    .getByText(/15:30 Dubai · 15:30 Baku/)
    .waitFor();
  await checkFamilyWishes(a,b);
  await b.locator("#mobileMonth button").first().click();
  await b.locator(".newDayEvent").click();
  await b.locator("#dateButton").click();
  assert.equal(await b.locator("#gridDays span").first().textContent(), "Su");
  // Access must disappear even with a plan editor open.
  await a.locator(".profile").click();
  await a.locator(".member .connected").waitFor();
  a.once("dialog", (d) => d.accept());
  await choose(a, "Sam", "remove");
  await b.getByRole("heading", { name: "Your family calendar" }).waitFor();
  assert.equal(await b.locator("#mobileDays").count(), 0);
  await b.goto(origin + "/?settings");
  await b.getByText("Sign out", { exact: true }).click();
  await b.waitForSelector("input[type=email]");
  await a.goto(origin+"/?year=2027");
  await a.locator(".profile").click();
  await a.getByText("Connect a device",{exact:true}).click();
  await a.getByText("Connect phone with QR",{exact:true}).click();
  const canvas=a.locator(".qr-area canvas");
  await canvas.waitFor();
  await a.screenshot({path:"test-results/qr-settings.png"});
  const pixels=await canvas.evaluate(c=>({size:c.width,data:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)}));
  const linkQR=jsQR(Uint8ClampedArray.from(pixels.data),pixels.size,pixels.size).data;
  assert.equal(new URL(linkQR).origin,origin);
  assert.match(new URL(linkQR).hash,/^#pair=[a-f0-9-]{36}\.[a-f0-9]{32}$/);
  const scanCtx=await browser.newContext({storageState:await a.context().storageState(),viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const phone=await scanCtx.newPage();
  await phone.goto(linkQR);
  await phone.locator(".pair-code").waitFor();
  assert.equal(new URL(phone.url()).hash,"");
  await a.locator(".qr-check .pair-code").waitFor({timeout:12000});
  assert.equal(await phone.locator(".pair-code").textContent(),await a.locator(".qr-check .pair-code").textContent());
  assert.equal(await phone.locator("#mobileDays button").count(),0);
  await a.getByText("Codes match · Connect",{exact:true}).click();
  await phone.locator("[data-planner-root] .dayName").click({timeout:15000});
  await phone.locator("[data-planner-root] .mobileCalendar").click({timeout:15000});
  await phone.waitForSelector("#mobileMonth button",{timeout:15000});
  await phone.goto(origin+"/?settings");
  await phone.getByText("Offline access",{exact:true}).click();
  await phone.getByText("Enable offline access",{exact:true}).click();
  await phone.getByText("Disable offline access",{exact:true}).waitFor({timeout:10000});
  await phone.screenshot({path:"test-results/offline-settings.png"});
  await phone.goto(origin+"/?year=2027&month=6");
  await phone.waitForSelector("#mobileMonth button");
  assert.equal(await phone.locator("#mobileMonth button").count(),31);
  await phone.click("#more");
  await phone.click("#wishShortcut");
  await phone.locator("section.board").getByText("Найти работу").waitFor({timeout:12000});
  await phone.keyboard.press("Escape");
  await phone.screenshot({path:"test-results/mobile-month.png"});
  assert(await phone.locator("#mobileQuick").isHidden());
  assert.equal(await phone.locator("#mobileDays .showDays").count(),0);
  await phone.locator("#scopeMonthButton").click();
  await phone.locator('#periodPicker [data-month="7"]').click();
  await phone.goto(origin+"/");
  await phone.locator("[data-planner-root] .dayName").click({timeout:15000});
  await phone.locator("[data-planner-root] .mobileCalendar").click({timeout:15000});
  await phone.waitForSelector("#mobileMonth button");
  assert.equal(await phone.locator("#scope select").inputValue(),"7");
  await phone.locator("#mobileMonth button").first().click();
  await phone.locator(".newDayEvent").click();
  await phone.waitForSelector("form:not([hidden])");
  await phone.locator("form input").first().fill("Offline trip");
  await phone.locator("#notes summary").first().click();
  await phone.locator("#team summary").click();
  await phone.locator("#comment").fill("Which hotel?");
  await phone.locator("#proposal").check();
  assert.equal(await phone.locator("#responsible").count(),0);
  await phone.screenshot({path:"test-results/editor-expanded.png"});
  assert.ok(await phone.locator("form").evaluate(f=>f.scrollWidth<=f.clientWidth && f.getBoundingClientRect().bottom<=innerHeight));
  await scanCtx.setOffline(true);
  await phone.locator("form button[type=submit]").click();
  await phone.locator("#notice").filter({hasText:/Offline/}).waitFor({timeout:4000});
  await phone.goto(origin+"/?open=task");
  const taskInput=phone.locator("[data-planner-root] .quickTask .message");
  await taskInput.fill("Offline notebook");
  await taskInput.press("Enter");
  await phone.locator(".plannerSync").filter({hasText:/Waiting to sync/}).waitFor();
  await phone.reload();
  await phone.locator("[data-planner-root]").getByText("Offline notebook",{exact:true}).first().waitFor();
  assert(!await phone.evaluate(()=>JSON.stringify(localStorage).includes("Offline notebook")));
  await scanCtx.setOffline(false);
  await phone.locator(".plannerSync").waitFor({state:"hidden",timeout:15000});
  await phone.reload();
  await phone.locator("[data-planner-root]").getByText("Offline notebook",{exact:true}).first().waitFor();
  await phone.goto(origin+"/?year=2027&month=7");
  await phone.locator("#notice").waitFor({state:"hidden",timeout:14000});
  await phone.reload();
  await phone.locator("#mobileMonth button").first().click();
  await phone.locator("#mobileDays").getByText(/Offline trip/).waitFor({timeout:5000});
  await phone.locator("#mobileDays .dayEvent").first().click();
  if(!await phone.locator("#discussion").isVisible())await phone.locator("#team summary").click();
  assert.match(await phone.locator("#discussion").textContent(),/Which hotel/);
  await phone.keyboard.press("Escape");
  const recovered=await phone.evaluate(async()=>{const copies=await window.planimo.snapshots();return (await copies[0].read(2027)).some(p=>p.name==="Offline trip")});
  assert.equal(recovered,true);
  await phone.locator("#more").click();
  await phone.locator("#ideas").click();
  await phone.locator("#panel .query").fill("Camping");
  await phone.locator("#panel .query").press("Enter");
  await phone.locator("#panel .result").filter({hasText:"Camping"}).waitFor({timeout:5000});
  await phone.keyboard.press("Escape");
  await phone.reload();
  await phone.locator("#more").click();
  await phone.locator("#ideas").click();
  await phone.locator("#panel .result").filter({hasText:"Camping"}).waitFor({timeout:5000});
  assert.ok(await phone.evaluate(async()=>{const rows=await fetch("/api/me?section=logins").then(r=>r.json());return rows.some(row=>row.current)&&rows.every(row=>!row.id&&!row.token)}));
  assert.equal(await phone.evaluate(async()=>{
    await navigator.serviceWorker.register("/app.js",{type:"module"});
    const registration=await navigator.serviceWorker.ready;
    if(registration.active.state!=="activated")await new Promise(resolve=>registration.active.addEventListener("statechange",resolve,{once:true}));
    return registration.active.state;
  }),"activated");
  await scanCtx.close();
  const extra=await browser.newContext({storageState:await a.context().storageState()});
  const restored=await extra.newPage();
  await restored.clock.install();
  await restored.goto(origin+"/?year=2027");
  await restored.locator(".pair-code").waitFor();
  await restored.locator(".pair-time").filter({hasText:/Time left/}).waitFor();
  await restored.screenshot({path:"test-results/pair-owner.png"});
  await restored.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copiedPrompt=value}}}));
  await restored.getByText("Started in Codex on your Mac?",{exact:true}).click();
  await restored.getByText("Copy request for Codex",{exact:true}).click();
  const deviceCode=await restored.locator(".pair-code").textContent();
  assert.ok(await restored.evaluate(code=>window.copiedPrompt.includes(code),deviceCode));
  await restored.clock.fastForward(901000);
  assert.ok(await restored.locator(".pair-codex").isHidden());
  await restored.getByText("Request again",{exact:true}).click();
  await restored.locator(".pair-code").waitFor();

  await restored.getByText("Lost access to all browsers?",{exact:true}).click();
  await restored.getByText("Recover from Mac Keychain",{exact:true}).click();
  await restored.getByText("Copy recovery request",{exact:true}).click();
  assert.ok(await restored.evaluate(code=>window.copiedPrompt.includes("Keychain")&&!window.copiedPrompt.includes(code),deviceCode));
  await restored.locator("input[type=file]").setInputFiles(backup);
  await restored.waitForSelector("#board .row");
  await restored.click("#wishes");
  const restoredBoard = restored.locator("section.board");
  await restoredBoard.getByRole("button", {name:"Найти работу", exact:true}).waitFor({timeout:8000});
  assert.equal(await restoredBoard.getByText("Personal key").count(), 0);
  assert.equal(await restoredBoard.getByText("Unlock private wishes").count(), 0);
  await extra.close();
  assert.deepEqual(errors, []);
  console.log("Mobile invite, addition, edit and live sync OK");
} catch (e) {
  for (const p of [a, b])
    if (p) {
      console.log((await p.locator("body").innerText()).slice(0, 260));
      await p.screenshot({
        path: "test-results/fail" + (p === a ? "a" : "b") + ".png",
      });
    }
  throw e;
} finally {
  await browser.close();
}
