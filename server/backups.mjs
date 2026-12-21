import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  chmodSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export function dailyBackup(db, dir, now = new Date(), keep = 30) {
  const folder = join(dir, "backups");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const name =
    "daily-" +
    [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-") +
    ".sqlite";
  const target = join(folder, name);
  if (existsSync(target)) return;
  const tmp = join(folder, randomUUID() + ".tmp");
  try {
    db.prepare("VACUUM INTO ?").run(tmp);
    chmodSync(tmp, 0o600);
    const copy = new DatabaseSync(tmp, { readOnly: true });
    try {
      if (copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
        throw Error("Backup integrity check failed");
    } finally {
      copy.close();
    }
    renameSync(tmp, target);
  } finally {
    if (existsSync(tmp)) rmSync(tmp);
  }
  const daily = readdirSync(folder)
    .filter((n) => /^daily-\d{4}-\d\d-\d\d\.sqlite$/.test(n))
    .sort()
    .reverse();
  for (const n of daily.slice(keep)) rmSync(join(folder, n));
  return target;
}
