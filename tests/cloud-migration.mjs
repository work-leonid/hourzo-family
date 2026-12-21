import assert from "node:assert/strict";
import { account } from "./cloud.mjs";
import { snapshot, migrate } from "../packages/cli/migrate.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCalendar } from "../server/database.mjs";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "hourzo-migration-"));
  try {
    const db = openCalendar(dir);
    try {
      for (const year of [2027, 2028]) {
        const revision = db.version();
        const result = db.patch(year, {
          format: 3,
          revision,
          remove: [],
          upsert: [
            {
              id: crypto.randomUUID(),
              name: "Demo",
              a: 7,
              b: 8,
              c: 2,
              kind: 0,
              category: 4,
              people: ["Sam"],
            },
          ],
        });
        assert.equal(result?.revision, revision + 1);
      }
    } finally {
      db.close();
    }
    const source = snapshot(join(dir, "family.sqlite"));
    assert.equal(source.total, 2);
    return source;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const source = fixture();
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
