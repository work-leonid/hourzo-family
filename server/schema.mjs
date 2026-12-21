import { randomUUID } from "node:crypto";
export function migrate(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`
  CREATE TABLE IF NOT EXISTS calendars(year INTEGER PRIMARY KEY, revision INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS plans(
    year INTEGER REFERENCES calendars(year), position INTEGER,
    title TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
    kind INTEGER, color INTEGER, trip INTEGER, linked INTEGER,
    PRIMARY KEY(year,position)
  );
  INSERT OR IGNORE INTO calendars VALUES(2027,0);
`);
    if (
      !db
        .prepare("PRAGMA table_info(plans)")
        .all()
        .some((c) => c.name === "note")
    )
      db.exec("ALTER TABLE plans ADD COLUMN note TEXT NOT NULL DEFAULT ''");
    if (
      !db
        .prepare("PRAGMA table_info(plans)")
        .all()
        .some((c) => c.name === "category")
    )
      db.exec("ALTER TABLE plans ADD COLUMN category INTEGER");
    if (
      !db
        .prepare("PRAGMA table_info(plans)")
        .all()
        .some((c) => c.name === "weekdays")
    )
      db.exec(
        "ALTER TABLE plans ADD COLUMN weekdays TEXT NOT NULL DEFAULT '[]'",
      );

    if (
      !db
        .prepare("PRAGMA table_info(plans)")
        .all()
        .some((c) => c.name === "meta")
    )
      db.exec("ALTER TABLE plans ADD COLUMN meta TEXT NOT NULL DEFAULT '{}'");
    db.exec(
      "CREATE TABLE IF NOT EXISTS annual(position INTEGER PRIMARY KEY, value TEXT NOT NULL)",
    );

    for (const table of ["plans", "annual"]) {
      if (
        !db
          .prepare("PRAGMA table_info(" + table + ")")
          .all()
          .some((c) => c.name === "id")
      ) {
        db.exec("ALTER TABLE " + table + " ADD COLUMN id TEXT");
        const update = db.prepare(
          "UPDATE " + table + " SET id=? WHERE rowid=?",
        );
        for (const { rid } of db
          .prepare("SELECT rowid AS rid FROM " + table)
          .all())
          update.run(randomUUID(), rid);
        db.exec("CREATE UNIQUE INDEX " + table + "_id ON " + table + "(id)");
      }
    }
    db.exec(`CREATE TABLE IF NOT EXISTS history(
      revision INTEGER PRIMARY KEY, year INTEGER NOT NULL,
      created TEXT NOT NULL, items TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS history_start(singleton INTEGER PRIMARY KEY CHECK(singleton=1), created TEXT NOT NULL);
    INSERT OR IGNORE INTO history_start VALUES(1,COALESCE((SELECT MIN(created) FROM history),strftime('%Y-%m-%dT%H:%M:%fZ','now')));
    CREATE INDEX IF NOT EXISTS plan_range ON plans(end_date,start_date);`);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
