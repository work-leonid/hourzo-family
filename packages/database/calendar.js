import { historyEntry } from "../../shared/history.js";
import { annualFor, day, iso, yearLength } from "../../shared/dates.js";

// SQLite operations shared by the local server and a single family's Durable Object.
// The caller must wrap write() in a transaction and roll back on false.
const plain = { encode: (_, row) => row, decode: (_, row) => row };
export function repository(db, codec = plain) {
  // Shared revision protects annual records across years.
  const revision = db.prepare("SELECT revision FROM calendars WHERE year=2027");
  function decode(p, y) {
    return {
      ...JSON.parse(p.meta),
      id: p.id,
      name: p.title,
      note: p.note,
      category: p.category,
      weekdays: JSON.parse(p.weekdays),
      a: day(y, p.start_date),
      b: day(y, p.end_date),
      kind: p.kind,
      c: p.color,
      trip: !!p.trip,
      pair: false,
    };
  }
  function read(y) {
    const rows = db
      .prepare(
        "SELECT * FROM plans WHERE end_date>=? AND start_date<=? ORDER BY year,position",
      )
      .all(y + "-01-01", y + "-12-31")
      .map((p) => decode(codec.decode("plans", p), y));
    const annual = db
      .prepare("SELECT id,value FROM annual ORDER BY rowid")
      .all()
      .map((r) => codec.decode("annual", r))
      .map((r) => ({ ...JSON.parse(r.value), id: r.id }))
      .filter((p) => !p.birthYear || p.birthYear <= y)
      .map((p) => annualFor(y, p));
    return { format: 3, ...revision.get(), plans: [...rows, ...annual] };
  }

  const savePlan = db.prepare(`
 INSERT INTO plans(year,position,id,title,start_date,end_date,kind,color,trip,linked,note,category,weekdays,meta)
 VALUES(?,(SELECT coalesce(max(position),-1)+1 FROM plans WHERE year=?),?,?,?,?,?,?,?,0,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,start_date=excluded.start_date,
 end_date=excluded.end_date,kind=excluded.kind,color=excluded.color,trip=excluded.trip,
 linked=0,note=excluded.note,category=excluded.category,weekdays=excluded.weekdays,meta=excluded.meta`);
  const saveAnnual = db.prepare(
    "INSERT INTO annual(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",
  );
  const delPlan = db.prepare("DELETE FROM plans WHERE id=?");
  const delAnnual = db.prepare("DELETE FROM annual WHERE id=?");
  const findPlan = db.prepare("SELECT * FROM plans WHERE id=?");
  const findAnnual = db.prepare("SELECT id,value FROM annual WHERE id=?");
  function write(y, { upsert, remove }, actor) {
    db.prepare("INSERT OR IGNORE INTO calendars VALUES(?,0)").run(y);
    const items = [];
    const updates = new Map(upsert.map((p) => [p.id, p]));
    for (const id of [...remove, ...updates.keys()]) {
      const p = updates.get(id),
        plan = codec.decode("plans", findPlan.get(id)),
        annual = codec.decode("annual", findAnnual.get(id));
      const previous = annual && JSON.parse(annual.value);
      if (
        (plan &&
          (plan.end_date < y + "-01-01" || plan.start_date > y + "-12-31")) ||
        previous?.birthYear > y ||
        (!p && !annual && !plan)
      )
        return false;
      const before = plan
        ? decode(plan, y)
        : previous
          ? annualFor(y, { ...previous, id })
          : null;
      const change = { before, after: null };
      items.push(change);
      if (plan && (!p || p.annual)) delPlan.run(id);
      if (annual && !p?.annual) delAnnual.run(id);
      if (!p) continue;
      const {
        a,
        b,
        name,
        note,
        category,
        weekdays,
        kind,
        c,
        trip,
        pair,
        id: unused,
        anniversary: ignored,
        ...meta
      } = p;
      if (p.annual) {
        let anniversary = iso(y, a).slice(5);
        if (
          (previous?.anniversary ?? p.anniversary) === "02-29" &&
          anniversary === "02-28" &&
          yearLength(y) === 365
        )
          anniversary = "02-29";
        const { id: omit, ...fields } = p;
        saveAnnual.run(
          id,
          codec.encode("annual", {
            id,
            value: JSON.stringify({ ...fields, anniversary }),
          }).value,
        );
        change.after = { ...p, anniversary };
      } else {
        const row = {
          id,
          title: name,
          start_date: iso(y, a),
          end_date: iso(y, b),
          kind,
          color: c,
          trip: +!!trip,
          linked: 0,
          note: note ?? "",
          category: category ?? null,
          weekdays: JSON.stringify(weekdays || []),
          meta: JSON.stringify(meta),
        };
        const stored = codec.encode("plans", row);
        savePlan.run(
          y,
          y,
          id,
          stored.title,
          stored.start_date,
          stored.end_date,
          stored.kind,
          stored.color,
          stored.trip,
          stored.note,
          stored.category,
          stored.weekdays,
          stored.meta,
        );
        change.after = decode(row, y);
      }
    }
    db.exec("UPDATE calendars SET revision=revision+1 WHERE year=2027");
    const log = codec.encode("history", {
      revision: revision.get().revision,
      items: JSON.stringify(items),
      actor,
    });
    db.prepare(
      actor
        ? "INSERT INTO history(revision,year,created,items,actor) VALUES(?,?,?,?,?)"
        : "INSERT INTO history(revision,year,created,items) VALUES(?,?,?,?)",
    ).run(
      revision.get().revision,
      y,
      new Date().toISOString(),
      log.items,
      ...(actor ? [log.actor] : []),
    );
    return true;
  }
  function history(y, before = Number.MAX_SAFE_INTEGER, limit = 50) {
    const entries = [];
    for (const row of db
      .prepare("SELECT * FROM history WHERE revision<? ORDER BY revision DESC")
      .iterate(before)) {
      const entry = historyEntry(codec.decode("history", row), y);
      if (entry.items.length) entries.push(entry);
      if (entries.length >= limit) break;
    }
    return {
      revision: revision.get().revision,
      since: db.prepare("SELECT created FROM history_start").get().created,
      entries,
    };
  }
  return { read, history, write, revision };
}
