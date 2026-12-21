import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareAssets } from "./scripts/static-assets.mjs";

test("cloud assets keep security headers, domain links and API routing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hourzo-assets-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const read = (name) => readFileSync(join(dir, name), "utf8");
  const config = {
    vars: { ORIGIN: "https://app.example.org" },
    assets: { run_worker_first: true },
  };
  prepareAssets(config, dir);
  assert.deepEqual(config.assets.run_worker_first, ["/api/*"]);
  assert.ok(read("landing.html").includes('href="https://app.example.org/"'));
  assert.ok(!read("landing.html").includes("/open-calendar"));
  assert.match(
    read("_headers"),
    /wss:\/\/app\.example\.org; frame-ancestors 'none'/,
  );
  assert.match(read("_redirects"), /^\/welcome \/landing.html 200$/m);
  assert.doesNotMatch(read("_redirects"), /\/api\//);
});

test("Turnstile runs separately and only the verification page loads the widget", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hourzo-verification-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const read = (name) => readFileSync(join(dir, name), "utf8");
  const config = {
    vars: {
      ORIGIN: "https://app.example.org",
      SITE_ORIGIN: "https://app.example.org",
    },
    assets: {},
  };
  assert.throws(
    () => prepareAssets(config, dir, "test-key"),
    /separate public site/,
  );
  config.vars.SITE_ORIGIN = "https://example.org";
  writeFileSync(
    join(dir, "index.html"),
    readFileSync("apps/web/public/index.html"),
  );
  prepareAssets(config, dir, "test-key");
  assert.ok(
    read("index.html").includes(
      'name="hourzo-site" content="https://example.org"',
    ),
  );
  assert.doesNotMatch(read("index.html"), /test-key|challenges.cloudflare.com/);
  const page = read("verify.html");
  assert.ok(page.includes('sitekey:"test-key"'));
  assert.ok(
    page.includes(
      'parent.postMessage({action,token,code},"https://app.example.org")',
    ),
  );
  const script = page.match(/<script>([^]*?)<\/script>/)[1];
  const hash = createHash("sha256").update(script).digest("base64");
  assert.ok(read("_headers").includes("'sha256-" + hash + "'"));
  assert.ok(
    read("_headers").includes("frame-ancestors https://app.example.org"),
  );
});
