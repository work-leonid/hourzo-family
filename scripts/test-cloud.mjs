import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, openSync, rmSync, mkdirSync, closeSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
// Node test discovery also runs test-*.mjs without any scenario names.
if (process.argv.length === 2) process.exit(0);
const check = createServer().listen(8788, "127.0.0.1");
await once(check, "listening");
check.close();
const dir = mkdtempSync(join(tmpdir(), "planimo-"));
const log = join(dir, "worker.log");
const fd = openSync(log, "wx", 0o600);
const bin = "node_modules/.bin/wrangler";
const env = { ...process.env, WRANGLER_HIDE_BANNER: "true", TEST_OTP_LOG: log };
mkdirSync("test-results", { recursive: true });
let worker;
try {
  const db = spawnSync(
    bin,
    [
      "d1",
      "migrations",
      "apply",
      "planimo-accounts",
      "--local",
      "--persist-to",
      dir,
    ],
    { env, stdio: ["ignore", fd, fd] },
  );
  if (db.status !== 0) throw Error("Could not create test database");
  worker = spawn(
    bin,
    [
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      "8788",
      "--persist-to",
      dir,
      "--var",
      "ORIGIN:http://127.0.0.1:8788",
      "--var",
      "CALENDAR_KEY:"+randomBytes(32).toString("hex"),
      "--var",
      "BETTER_AUTH_SECRET:" + randomBytes(40).toString("hex"),
    ],
    { env, stdio: ["ignore", fd, fd] },
  );
  for (let n = 0; n < 100; n++) {
    if (worker.exitCode !== null || n === 99)
      throw Error("Test Worker did not start");
    const res = await fetch("http://127.0.0.1:8788/api/me").catch(() => null);
    if (res?.ok) break;
    await delay(120);
  }
  for (const script of process.argv.slice(2)) {
    const proc = spawn(process.execPath, ["tests/" + script + ".mjs"], {
      stdio: "inherit",
      env,
    });
    const [status] = await once(proc, "exit");
    if (status !== 0) throw Error(script + " failed");
  }
} finally {
  if (worker && worker.exitCode === null) {
    worker.kill("SIGTERM");
    await once(worker, "exit");
  }
  closeSync(fd);
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
