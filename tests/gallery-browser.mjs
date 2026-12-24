import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium, webkit } from "playwright-core";
process.env.PLANNER_PORT = "0";
const { server } = await import("../scripts/planner-preview.mjs");
if (!server.listening) await once(server, "listening");
try {
  for (const engine of [chromium, webkit]) {
    const mobile = engine === webkit;
    const browser = await engine.launch(mobile ? {} : { channel: "chrome" });
    try {
      const page = await browser.newPage({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
        hasTouch: mobile,
        isMobile: mobile,
        deviceScaleFactor: 2,
      });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() => {
        const now = new Date();
        sessionStorage.plannerPreview ??= JSON.stringify({
          version: 1,
          links: [],
          items: [
            {
              id: "demo-task",
              type: "task",
              title: "Выбрать одежду в Zara",
              slot: new Date(now - now.getTimezoneOffset() * 60000)
                .toISOString()
                .slice(0, 10),
            },
          ],
        });
      });
      await page.goto("http://127.0.0.1:" + server.address().port + "/");
      const shell = page.locator("[data-planner-root]");
      await shell.locator("button.moreDots").click();
      await shell.locator(".taskMenu").getByText("Открыть задачу").click();
      const sheet = shell.locator(".documentSheet");
      const grid = sheet.locator(".photoGrid");
      const imp = async (type, n) => {
        await sheet.evaluate(
          async (el, { type, n }) => {
            const dt = new DataTransfer();
            for (let i = 0; i < n; i++) {
              const canvas = document.createElement("canvas");
              canvas.width = 480;
              canvas.height = 600;
              const ctx = canvas.getContext("2d");
              ctx.fillStyle = [
                "#a0b1c1",
                "#755442",
                "#c7b699",
                "#43464e",
                "#e0d6c4",
                "#a98d85",
                "#5f6f68",
                "#b99461",
                "#d0bfba",
                "#aaa891",
              ][i % 10];
              ctx.fillRect(0, 0, 480, 600);
              ctx.strokeStyle = "#ffffff24";
              ctx.lineWidth = 2;
              for (let j = 0; j < 1100; j += 7) {
                ctx.beginPath();
                ctx.moveTo(0, j);
                ctx.lineTo(j, 0);
                ctx.stroke();
              }
              const blob = await new Promise((r) => canvas.toBlob(r));
              dt.items.add(
                new File([blob], "sample.png", { type: "image/png" }),
              );
            }
            const e = new Event(type, { bubbles: true, cancelable: true });
            Object.defineProperty(
              e,
              type === "paste" ? "clipboardData" : "dataTransfer",
              { value: dt },
            );
            el.querySelector(".noteEditor").dispatchEvent(e);
          },
          { type, n },
        );
        await sheet
          .locator(".galleryHead>button:first-child:enabled")
          .waitFor();
      };
      await imp("drop", 10);
      await imp("paste", 2);
      const photos = grid.locator("img[src]");
      await photos.nth(11).waitFor();
      const tiles = grid.locator("button");
      assert.equal(await tiles.count(), 12);
      const a = await tiles.first().boundingBox(),
        b = await tiles.nth(3).boundingBox();
      assert(a.width >= 86 && a.x === b.x && b.y > a.y);
      await tiles.first().click();
      const view = sheet.locator(".photoViewer");
      const img = view.locator("img[src]");
      await img.evaluate((i) => i.decode());
      await img.click();
      assert(await view.locator(".zoomed").isVisible());
      await img.click();
      await view.locator("button.star").click();
      for (const [i, text] of [
        "39,95 €",
        "M",
        "3324/203",
        "https://example.org/item",
      ].entries())
        await view.locator("input").nth(i).fill(text);
      if (process.env.PHOTO_PREVIEW)
        await view.screenshot({
          path: process.env.PHOTO_PREVIEW + "/viewer-" + engine.name() + ".png",
        });
      await view.locator(".photoViewport").evaluate((el) => {
        for (const [type, x] of [
          ["touchstart", 245],
          ["touchend", 50],
        ]) {
          const e = new Event(type, { bubbles: true, cancelable: true });
          const touches = [{ clientX: x, clientY: 150 }];
          Object.assign(e, { touches, changedTouches: touches });
          el.dispatchEvent(e);
        }
      });
      await view.getByText("2 / 12", { exact: true }).waitFor();
      await view.locator("button.previousWeek").first().click();
      await view.waitFor({ state: "detached" });
      if (process.env.PHOTO_PREVIEW)
        await sheet.screenshot({
          path:
            process.env.PHOTO_PREVIEW + "/gallery-" + engine.name() + ".png",
        });
      await sheet.locator(".galleryHead button.star").click();
      assert.equal(await tiles.count(), 1);
      await tiles.first().click();
      page.once("dialog", (d) => d.accept());
      await view.locator("button.trash").click();
      await view.waitFor({ state: "detached" });
      await sheet.locator(".galleryHead button.star").click();
      assert.equal(await tiles.count(), 11);
      await sheet.locator(".documentBar button.previousWeek").click();
      await shell.locator(".openTask.filled").waitFor();
      assert.deepEqual(errors, []);
      console.log(engine.name(), "gallery OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
