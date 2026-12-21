import assert from "node:assert/strict";
import { account } from "./cloud.mjs";
import { snapshot, migrate } from "../packages/cli/migrate.mjs";
const source = snapshot("data/family.sqlite");
const user = await account("Migration");
const family = await user("/families", {
  name: "Private migration check",
  people: source.people,
});
const path = "/families/" + family.id;
try {
  const api = (year, patch) =>
    user(path + "/" + year, patch, 200, patch ? "PATCH" : "GET");
  const n = await migrate(source, api);
  await assert.rejects(migrate(source, api), /Destination already edited/);
  console.log(
    "Verified",
    n,
    "events in local workerd. Verified nonempty target protection.",
  );
} finally {
  await user(path, {}, 200, "DELETE");
  await user("/account", {}, 200, "DELETE");
}
