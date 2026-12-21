import { repository } from "../packages/database/calendar.js";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { dailyBackup } from "./backups.mjs";
import { migrate } from "./schema.mjs";

export function openCalendar(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "family.sqlite");
  const existing = existsSync(path);
  const db = new DatabaseSync(path);
  if (existing) dailyBackup(db, dir);
  migrate(db);
  if (!existing) dailyBackup(db, dir);
  const { read, history, write, revision } = repository(db);
  function patch(y, data) {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        data.format !== 3 ||
        data.revision !== revision.get().revision ||
        !write(y, data)
      ) {
        db.exec("ROLLBACK");
        return null;
      }
      const version = revision.get();
      db.exec("COMMIT");
      return version;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  return {
    read,
    history,
    patch,
    version: () => revision.get().revision,
    backup: () => dailyBackup(db, dir),
    close: () => db.close(),
  };
}
