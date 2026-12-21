import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

export function requireFreePlan(plans, files) {
  assert.ok(!files, "R2 requires a separate cost review before deployment");
  assert.ok(
    Array.isArray(plans) &&
      plans.length > 0 &&
      plans.every((p) => p?.rate_plan?.id === "free" && p.price === 0),
    "Cloudflare subscriptions are not confirmed free. Deployment stopped.",
  );
}

export async function checkCloudCosts() {
  const auth = spawnSync(
    "node_modules/.bin/wrangler",
    ["auth", "token", "--json"],
    {
      encoding: "utf8",
    },
  );
  let token;
  try {
    token = JSON.parse(auth.stdout).token;
  } catch {
    // Never include the credential output in an error.
  }
  assert.ok(auth.status === 0 && token, "Check Wrangler login");
  async function read(path) {
    const response = await fetch(
      "https://api.cloudflare.com/client/v4/accounts" + path,
      {
        headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      },
    );
    assert.ok(
      response.ok,
      "Cannot verify Cloudflare billing. Check account and billing read access.",
    );
    const { success, result, result_info: info } = await response.json();
    assert.ok(
      success &&
        Array.isArray(result) &&
        !(info?.total_pages > 1) &&
        !(info?.total_count > result.length),
      "Incomplete Cloudflare account data",
    );
    return result;
  }
  let id = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!id) {
    const accounts = await read("");
    assert.equal(accounts.length, 1, "Select CLOUDFLARE_ACCOUNT_ID");
    id = accounts[0].id;
  }
  assert.match(id, /^[a-f0-9]{32}$/i);
  requireFreePlan(
    await read("/" + id + "/subscriptions"),
    process.env.PLANIMO_FILES === "1",
  );
  process.env.CLOUDFLARE_ACCOUNT_ID = id;
  console.log("Cloudflare subscription check passed. Free only, R2 disabled.");
}
