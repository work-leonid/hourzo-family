import { historyEntry, project } from "../../shared/history.js";
import { iso, yearLength, day } from "../../shared/dates.js";
import { validPatch } from "../../shared/validation.js";

export function fromExport(raw, devices) {
  if (raw.version !== 1 || !Number.isSafeInteger(raw.revision))
    throw Error("Invalid export");
  const records = raw.plans.map((p) => ({
    year: p.year,
    plan: {
      ...JSON.parse(p.meta),
      name: p.title,
      id: p.id,
      a: day(p.year, p.start_date),
      b: day(p.year, p.end_date),
      note: p.note,
      category: p.category,
      weekdays: JSON.parse(p.weekdays),
      kind: p.kind,
      c: p.color,
      trip: !!p.trip,
      pair: false,
    },
  }));
  for (const p of raw.annual)
    records.push({ year: 2027, plan: { ...JSON.parse(p.value), id: p.id } });
  if (new Set(records.map((r) => r.plan.id)).size !== records.length)
    throw Error("Duplicate records");
  return {
    records,
    history: raw.history.sort((a, b) => b.revision - a.revision),
    since: raw.since[0].created,
    people: raw.people,
    name: raw.family,
    revision: raw.revision + 1,
    devices,
    guardians: [],
  };
}
export function readYear(doc, y) {
  const plans = doc.records.flatMap(({ year, plan }) => {
    const p = project(plan, year, y);
    return p ? [p] : [];
  });
  return { plans, format: 3, revision: doc.revision };
}
export function readHistory(doc, y, before = Infinity) {
  const entries = [];
  for (const row of doc.history) {
    if (row.revision >= before) continue;
    const entry = historyEntry(row, y);
    if (entry.items.length) entries.push(entry);
    if (entries.length === 50) break;
  }
  return { entries, revision: doc.revision, since: doc.since };
}
export function modify(doc, y, patch, actor) {
  if (
    patch.format !== 3 ||
    patch.revision !== doc.revision ||
    !validPatch(patch, y, doc.people)
  )
    throw Error("Invalid change");
  const records = new Map(doc.records.map((r) => [r.plan.id, r]));
  const items = [];
  for (const p of [
    ...patch.upsert,
    ...patch.remove.map((id) => ({ id, removeOnly: true })),
  ]) {
    const prior = records.get(p.id);
    const before = prior ? project(prior.plan, prior.year, y) : null;
    if (!before && (prior || patch.remove.includes(p.id)))
      throw Error("Unknown plan");
    if (patch.remove.includes(p.id)) {
      records.delete(p.id);
      items.push({ before, after: null });
    } else {
      const after = { ...p };
      if (after.annual) {
        const md = iso(y, p.a).slice(5);
        after.anniversary =
          md === "02-28" &&
          yearLength(y) === 365 &&
          (prior?.plan.anniversary ?? p.anniversary) === "02-29"
            ? "02-29"
            : md;
      }
      records.set(p.id, { year: y, plan: after });
      items.push({ before, after });
    }
  }
  const revision = doc.revision + 1;
  const row = {
    revision,
    year: y,
    created: new Date().toISOString(),
    actor,
    items: JSON.stringify(items),
  };
  return {
    ...doc,
    revision,
    records: [...records.values()],
    history: [row, ...doc.history],
  };
}
