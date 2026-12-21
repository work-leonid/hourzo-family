import test from "node:test";
import assert from "node:assert/strict";
import { requireFreePlan } from "./scripts/free-plan.mjs";

test("cloud deployment requires confirmed free subscriptions and no R2", () => {
  const free = { rate_plan: { id: "free" }, price: 0 };
  requireFreePlan([free], false);
  for (const plans of [
    undefined,
    [],
    [{}],
    [free, { ...free, price: 5 }],
    [free, { rate_plan: { id: "paid" }, price: 0 }],
  ]) {
    assert.throws(() => requireFreePlan(plans, false));
  }
  assert.throws(() => requireFreePlan([free], true));
});
