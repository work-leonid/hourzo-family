import { chromium, webkit } from "playwright-core";
import { build } from "esbuild";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const worker = readFileSync("dist/app.js");
const bundle = await build({
  entryPoints: ["apps/web/offline.js"],
  bundle: true,
  write: false,
  globalName: "offline",
});
let version = 1;
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  res.setHeader("Cache-Control", "no-store");
  if (path === "/app.js") {
    res.setHeader("Content-Type", "text/javascript");
    return res.end(worker);
  }
  if (path === "/en.js" && version === 2) return res.writeHead(503).end();
  if (path.startsWith("/api/")) return res.writeHead(401).end();
  res.setHeader("Content-Type", "text/html");
  res.end("<title>Build " + version + "</title>");
}).listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
try {
  for (const engine of [chromium, webkit]) {
    version = 1;
    const browser = await engine.launch(
      engine === chromium ? { channel: "chrome" } : {},
    );
    try {
      const context = await browser.newContext();
      const setup = await context.newPage();
      await setup.goto(origin + "/setup");
      await setup.addScriptTag({ content: bundle.outputFiles[0].text });
      const prepare = () => setup.evaluate(() => offline.prepareShell());
      await prepare();
      await setup.waitForFunction(() => !!navigator.serviceWorker.controller);
      const boot = async (expected) => {
        await context.setOffline(true);
        const page = await context.newPage();
        try {
          await page.goto(origin + "/?open=inbox");
          assert.equal(await page.title(), "Build " + expected);
          assert.equal(
            await page.evaluate(async () => (await fetch("/en.js")).text()),
            "<title>Build " + expected + "</title>",
          );
          assert.equal(
            await page.evaluate(async () =>
              fetch("/api/me").then(
                () => true,
                () => false,
              ),
            ),
            false,
          );
        } finally {
          await page.close();
          await context.setOffline(false);
        }
      };
      await boot(1);
      version = 2;
      await assert.rejects(prepare());
      await boot(1);
      version = 3;
      await prepare();
      await boot(3);
      console.log(
        engine.name(),
        "offline cold launch retained previous shell after failed update and replaced it after retry",
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
