// Real mode requires a global hotkey and the default browser to focus the
// local fixture. --check exercises the browser probe separately for CI.
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const check = process.argv.includes("--check");
process.env.PLANNER_PORT = check ? "0" : "4319";
const { server } = await import("../scripts/planner-preview.mjs");
let browser, helper;
try {
  if (!server.listening) await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/?open=task";
  const focused = once(server, "task-focused", {
    signal: AbortSignal.timeout(check ? 20000 : 90000),
  });
  // Start listening before the browser can acknowledge focus.
  if (check) {
    browser = await chromium.launch({ channel: "chrome" });
    const page = await browser.newPage();
    await page.goto(url);
    await focused;
    assert(
      await page
        .locator("[data-planner-root] .quickTask .message")
        .evaluate((input) => input.matches(":focus")),
    );
    console.log("Local browser probe OK. No physical shortcut was tested.");
  } else {
    helper = spawn("./Hourzo — новая задача.command", ["--preview"], {
      stdio: "inherit",
    });
    const exited = once(helper, "exit").then(([code]) =>
      assert.equal(code, 0, "No confirmed Mac shortcut launch"),
    );
    await Promise.all([exited, focused]);
    console.log(
      "Global Mac shortcut opened the local Hourzo task field with focus.",
    );
  }
} finally {
  if (helper?.pid && helper.exitCode === null) helper.kill();
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
