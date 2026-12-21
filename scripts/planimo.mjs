import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { prepareAssets } from "./static-assets.mjs";
import { checkCloudCosts } from "./free-plan.mjs";
const mode = process.argv[2];
function run(...args) {
  const { status } = spawnSync("node_modules/.bin/wrangler", args, {
    stdio: "inherit",
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
  });
  if (status !== 0) process.exit(status ?? 1);
}
if (mode === "local") {
  mkdirSync("test-results", { recursive: true });
  if (!existsSync(".dev.vars"))
    writeFileSync(
      ".dev.vars",
      "BETTER_AUTH_SECRET=" + randomBytes(40).toString("hex") + "\n",
      { flag: "wx", mode: 0o600 },
    );
  if (!/^CALENDAR_KEY=/m.test(readFileSync(".dev.vars", "utf8")))
    writeFileSync(
      ".dev.vars",
      "\nCALENDAR_KEY=" + randomBytes(32).toString("hex") + "\n",
      { flag: "a" },
    );
  run("d1", "migrations", "apply", "planimo-accounts", "--local");
  run("dev", "--local", "--ip", "127.0.0.1", "--port", "8787");
} else {
  assert.ok(["preview", "stage", "deploy"].includes(mode));
  const config = JSON.parse(
    readFileSync("wrangler.jsonc", "utf8").replace(/,(\s*[}\]])/g, "$1"),
  );
  const preview = mode === "preview";
  if (existsSync(".env.planimo")) process.loadEnvFile(".env.planimo");
  const db = process.env.PLANIMO_D1_ID;
  const domain =
    process.env.PLANIMO_DOMAIN || (mode === "deploy" ? "" : "planimo.invalid");
  assert.match(domain, /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/);
  if (process.env.PLANIMO_FILES !== "1") delete config.r2_buckets;
  if (!preview) {
    assert.match(db || "", /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
    assert.notEqual(db, config.d1_databases[0].database_id);
    config.d1_databases[0].database_id = db;
  }
  const sub = process.env.PLANIMO_SUBDOMAIN || "app";
  assert.match(sub, /^[a-z0-9-]+$/);
  const app = sub + "." + domain;
  const withSite = process.env.PLANIMO_APEX === "1";
  config.vars.ORIGIN = "https://" + app;

  if (withSite) config.vars.SITE_ORIGIN = "https://" + domain;
  if (mode !== "stage")
    config.routes = (withSite ? [app, domain, "www." + domain] : [app]).map(
      (pattern) => ({
        pattern,
        custom_domain: true,
      }),
    );
  const siteKey = process.env.PLANIMO_TURNSTILE;
  if (siteKey)
    assert.ok(
      mode !== "stage" && withSite && process.env.PLANIMO_STATIC === "1",
      "Turnstile requires PLANIMO_APEX=1 and PLANIMO_STATIC=1",
    );
  if (mode !== "stage" && process.env.PLANIMO_STATIC === "1")
    prepareAssets(config, "dist", siteKey);
  const file = ".wrangler-planimo.json";
  if (mode === "stage")
    assert.ok(
      !process.env.PLANIMO_DOMAIN,
      "Stage is only for the first deployment before connecting DNS",
    );
  writeFileSync(file, JSON.stringify(config, null, 2));
  if (preview) run("deploy", "--config", file, "--dry-run");
  else {
    await checkCloudCosts();
    const secrets = ".env.production.json";
    const keys = JSON.parse(readFileSync(secrets, "utf8"));
    assert.ok(
      /^[a-f0-9]{64}$/.test(keys.CALENDAR_KEY) &&
        keys.BETTER_AUTH_SECRET?.length >= 32 &&
        (mode === "stage" || (keys.GOOGLE_ID && keys.GOOGLE_SECRET)),
      "Configure production Google authentication",
    );
    assert.ok(
      Object.keys(keys).every((k) =>
        [
          "TURNSTILE_SECRET",
          "CALENDAR_KEY",
          "BETTER_AUTH_SECRET",
          "GOOGLE_ID",
          "GOOGLE_SECRET",
        ].includes(k),
      ),
      "Unexpected deployment secrets",
    );
    if (siteKey || keys.TURNSTILE_SECRET)
      assert.ok(
        siteKey &&
          typeof keys.TURNSTILE_SECRET === "string" &&
          keys.TURNSTILE_SECRET.trim(),
        "Set both PLANIMO_TURNSTILE and TURNSTILE_SECRET",
      );
    run(
      "d1",
      "migrations",
      "apply",
      "planimo-accounts",
      "--remote",
      "--config",
      file,
    );
    run("deploy", "--config", file, "--secrets-file", secrets);
  }
}
