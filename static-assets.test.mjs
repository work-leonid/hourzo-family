import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
