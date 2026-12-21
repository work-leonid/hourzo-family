import { chromium } from "playwright-core";
import { localCode } from "./cloud.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:8788";
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
const samEmail = "sam" + crypto.randomUUID() + "@example.org";
async function page(name, mobile = false, link = "/") {
  const p = await browser.newPage({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1400, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    timezoneId: mobile ? "Asia/Dubai" : "Europe/London",
    locale: mobile ? "ru-RU" : "en-US",
  });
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
  await a.locator(".brand h1").click();
  assert.equal(await a.locator("dialog[open]").count(), 0);
  await a.locator(".profile").click();
  await a.getByRole("dialog").waitFor();
  const x = await a.locator(".settings .close").boundingBox();
  assert.equal(x.width, x.height);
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
  await a.getByLabel("Invite as").selectOption("viewer");
  await a.getByText(/Previous link revoked/).waitFor();
  const viewLink = await a.locator("input[readonly]").inputValue();
  assert.ok(link !== viewLink);
  await a.getByLabel("Invite as").selectOption("member");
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
  await a.locator(".profile").click();
  await a
    .getByRole("dialog")
    .getByText("Sam", { exact: true })
    .first()
    .waitFor();
  await a.locator(".member").filter({ hasText: "Sam" }).waitFor();
  await a.getByText("Security",{exact:true}).click();
  await a.getByPlaceholder("Code on new device").fill(pair);
  a.once("dialog",d=>d.accept());
  await a.getByText("Connect",{exact:true}).click();
  await a.locator(".settings").waitFor({state:"hidden"});
  await b.getByText("Проверить доступ",{exact:true}).click();
  await b.waitForSelector("#mobileDays button");
  assert.equal(a.url(), origin + "/?year=2027");
  await b.goto(origin + "/?year=2027&month=6");
  await b.locator("#mobileDays button").nth(8).click();
  await b.locator("form input").first().fill("Picnic");
  await b.fill("#time", "1530");
  await b.keyboard.press("Enter");
  assert.equal(await b.inputValue("#eventZone"), "Asia/Dubai");
  await b.locator("form button[type=submit]").click();
  await a
    .getByText("Picnic", { exact: false })
    .first()
    .waitFor({ state: "visible" });
  await b.locator("#mobileDays button").nth(8).click();
  await a.click("#search");
  await a
    .locator("#panel .result")
    .filter({ hasText: "15:30 Dubai · 12:30 London" })
    .waitFor();
  await a.keyboard.press("Escape");
  await b.locator("#agenda .entry").first().click();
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
  await b.getByLabel("Показывать время").selectOption("Asia/Baku");
  await b.getByLabel("Язык").selectOption("en");
  await b.getByLabel("Начало недели").selectOption("0");
  await b.keyboard.press("Escape");
  await b.waitForSelector('html[lang="en"] #mobileDays button');
  assert.equal(await b.locator("html").getAttribute("lang"), "en");
  await b
    .locator("#mobileDays")
    .getByText(/15:30 Dubai · 15:30 Baku/)
    .waitFor();
  await b.locator("#mobileDays button").first().click();
  await b.locator("#dateButton").click();
  assert.equal(await b.locator("#gridDays span").first().textContent(), "Su");
  // Access must disappear even with a plan editor open.
  await a.locator(".profile").click();
  a.once("dialog", (d) => d.accept());
  await a
    .getByRole("combobox", { name: "Sam", exact: true })
    .selectOption("remove");
  await b.getByRole("heading", { name: "Your family calendar" }).waitFor();
  assert.equal(await b.locator("#mobileDays").count(), 0);
  await b.goto(origin + "/?settings");
  await b.getByText("Sign out", { exact: true }).click();
  await b.waitForSelector("input[type=email]");
  const extra=await browser.newContext({storageState:await a.context().storageState()});
  const restored=await extra.newPage();
  await restored.goto(origin+"/?year=2027");
  await restored.locator(".pair-code").waitFor();
  await restored.getByText("Use recovery file",{exact:true}).click();
  await restored.locator("input[type=file]").setInputFiles(backup);
  await restored.waitForSelector("#board .row");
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
