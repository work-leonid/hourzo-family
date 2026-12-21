import {endpoint} from "./packages/cli/endpoint.mjs";
import { schedule, conflicts, freeWindows } from "./shared/planning.js";
import { validRange, validFlex } from "./shared/dates.js";
import { inverse } from "./shared/history.js";
import { calendarFor } from "./shared/recurrence.js";
import { changes, inVariant, forPeople } from "./shared/events.js";
import { randomUUID } from "node:crypto";
// Read and merge calendar entries using inclusive ISO dates.
const year = Number(process.env.YEAR || 2027);
if (!Number.isInteger(year) || year < 2000 || year > 2099)
  throw Error("YEAR 2000–2099");
const { PLANIMO_FAMILY } = process.env;
let { PLANIMO_KEY }=process.env;
const fromMac = PLANIMO_FAMILY && !PLANIMO_KEY && process.platform==="darwin" && process.env.PLANIMO_DOMAIN==="hourzo.com" && (!process.env.PLANIMO_SUBDOMAIN||process.env.PLANIMO_SUBDOMAIN==="app");
if(fromMac) PLANIMO_KEY=(await import("./packages/cli/keychain.mjs")).read(PLANIMO_FAMILY,"authorization");
if (
  (PLANIMO_FAMILY || PLANIMO_KEY) &&
  (!PLANIMO_KEY || !/^[a-f0-9-]{36}$/.test(PLANIMO_FAMILY))
)
  throw Error("Set PLANIMO_FAMILY and PLANIMO_KEY together");
const url = PLANIMO_FAMILY
  ? endpoint(PLANIMO_FAMILY)+year
  : "http://127.0.0.1:" + (process.env.PORT || 4327) + "/api/" + year;
function remote(url, options = {}) {
  return globalThis.fetch(url, {
    ...options,
    redirect: "error",
    headers: {
      ...options.headers,
      ...(PLANIMO_KEY ? { Authorization: "Bearer " + PLANIMO_KEY } : {}),
    },
  });
}
let fetch=remote;
if(PLANIMO_FAMILY){
  const base=endpoint(PLANIMO_FAMILY);
  const status=await remote(base+"private",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({op:"status"})});
  if(!status.ok)throw Error("Check Hourzo access and API key expiry");
  const {active,uid}=await status.json();
  if(active){
    const {loadDevice}=await import("./packages/private/device.js");
    const {privateSession}=await import("./packages/private/session.js");
    const {read}=await import("./packages/cli/keychain.mjs");
    if(process.env.PLANIMO_DOMAIN!=="hourzo.com"||new URL(base).hostname!=="app.hourzo.com")throw Error("Unknown private host");
    const raw=read(PLANIMO_FAMILY,"codex");
    if(!raw)throw Error("Connect this Mac from Hourzo security settings");
    const device=await loadDevice(raw,PLANIMO_FAMILY,uid,"codex");
    const client=privateSession(base,device,"Codex",remote);
    if(process.argv[2]==="connect"){
      await client.call({op:"request",request:device.info});
      const {pairingCode}=await import("./packages/private/device.js");
      console.log(await pairingCode(PLANIMO_FAMILY,device.info));
      process.exit(0);
    }
    fetch=client.transport;
  }else if(fromMac)throw Error("End-to-end encryption is not active");
}
const response = await fetch(url);
if (!response.ok) throw Error("Calendar unavailable");
const data = await response.json();
const { iso, indexOfDate, D } = calendarFor(year);
function day(s, adjacent = false) {
  const d = indexOfDate(s);
  if (
    !Number.isInteger(d) ||
    (!adjacent && (d < 0 || d >= D(12))) ||
    iso(d) !== s
  )
    throw Error("Use YYYY-MM-DD for selected year");
  return d;
}

const [, , mode, first, last = first, length = "1"] = process.argv;
const people = (process.env.PEOPLE || "").split(",").filter(Boolean);
const variant = process.env.VARIANT || "";
const options = {
  people,
  variant,
  skipRoutine: process.env.SKIP_ROUTINE === "1",
};
const output = (value) => console.log(JSON.stringify(value, null, 2));
const describe = ({ a, b, ...p }) => ({ ...p, start: iso(a), end: iso(b) });
async function write(patch) {
  if (!patch.upsert.length && !patch.remove.length)
    return output({ revision: data.revision });
  const saved = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      format: data.format,
      revision: data.revision,
      ...patch,
    }),
  });
  if (!saved.ok) throw Error("Not saved: " + saved.status);
  output(await saved.json());
}
async function historyPage(before) {
  const res = await fetch(
    url + "/history" + (before ? "?before=" + before : ""),
  );
  if (!res.ok) throw Error("History unavailable");
  const page = await res.json();
  if (page.revision !== data.revision) throw Error("Calendar changed, retry");
  return page;
}
async function planningDays(end, filters) {
  const days = schedule(year, data.plans, filters);
  if (end >= D(12)) {
    const next = await (await fetch(url.slice(0, -4) + (year + 1))).json();
    if (next.revision !== data.revision) throw Error("Calendar changed, retry");
    for (const [d, items] of schedule(year + 1, next.plans, filters))
      days.set(d + D(12), items);
  }
  return days;
}
if (mode === "as-of" || mode === "restore-at") {
  const time = Date.parse(first);
  if (!Number.isFinite(time) || !first.includes("T") || time > Date.now())
    throw Error("Use a past ISO timestamp");
  const ids = process.argv.slice(mode === "as-of" ? 4 : 5);
  if (mode === "restore-at" && (!ids.length || Number(last) !== data.revision))
    throw Error("restore-at TIMESTAMP CURRENT_REVISION ID...");
  let plans = data.plans,
    cursor;
  for (;;) {
    const page = await historyPage(cursor);
    if (time < Date.parse(page.since))
      throw Error("History starts at " + page.since);
    const rows = page.entries.filter((row) => Date.parse(row.created) > time);
    for (const row of rows) {
      const selected = row.items.filter(
        (item) => !ids.length || ids.includes((item.before || item.after).id),
      );
      plans = inverse(plans, selected);
    }
    if (rows.length < 50) break;
    cursor = rows.at(-1).revision;
  }
  const patch = changes(data.plans, plans);
  if (mode === "as-of")
    output({
      revision: data.revision,
      upsert: patch.upsert.map(describe),
      remove: patch.remove,
    });
  else await write(patch);
} else if (mode === "history" || mode === "restore") {
  const target = Number(first);
  if (
    mode === "restore" &&
    (!Number.isInteger(target) || Number(process.argv[4]) !== data.revision)
  )
    throw Error("restore CHANGE_REVISION CURRENT_REVISION [ID]");
  const before = mode === "restore" ? target + 1 : Number(first);
  const history = await historyPage(before);
  if (mode === "history")
    output({
      ...history,
      entries: history.entries.map((row) => ({
        ...row,
        items: row.items.map((x) => ({
          ...x,
          before: x.before && describe(x.before),
          after: x.after && describe(x.after),
        })),
      })),
    });
  else {
    const entry = history.entries.find((x) => x.revision === target);
    const items = entry?.items.filter(
      (x) => !process.argv[5] || (x.before || x.after).id === process.argv[5],
    );
    if (!items?.length) throw Error("Unknown change");
    await write(changes(data.plans, inverse(data.plans, items)));
  }
} else if (mode === "tentative") {
  output(
    data.plans
      .filter(
        (p) => p.kind % 2 && inVariant(p, variant) && forPeople(p, people),
      )
      .map(describe),
  );
} else if (mode === "preview") {
  const p = data.plans.find((q) => q.id === first);
  if (!p || p.weekdays?.length) throw Error("Use event id and YYYY-MM-DD");
  const a = day(last),
    b = a + p.b - p.a;
  if (!validRange({ ...p, a, b }, year) || !validFlex({ ...p, a, b }, year))
    throw Error("Outside available dates");
  const days = await planningDays(b, {
    ...options,
    variant: p.variant || "",
    exclude: p.id,
    people: people.length ? people : p.people,
  });
  const { hits, holidays, school } = conflicts(days, a, b);
  output({
    before: describe(p),
    after: describe({ ...p, a, b }),
    conflicts: hits.map((q) => q.name),
    holidays: holidays.map((q) => q.name),
    nextSchool: school == null ? null : iso(school),
  });
} else if (["agenda", "free"].includes(mode)) {
  const min = Number(length),
    start = day(first),
    end = day(last, true);
  if (
    start > end ||
    !validRange({ a: start, b: end }, year) ||
    !Number.isInteger(min) ||
    min < 1
  )
    throw Error("Invalid range or duration");
  const days = await planningDays(end, {
    ...options,
    skipRoutine: mode === "free" && options.skipRoutine,
  });
  if (mode === "free")
    output(
      freeWindows(days, start, end, min).map((w) => ({
        start: iso(w.a),
        end: iso(w.b),
        days: w.days,
      })),
    );
  else {
    const result = [];
    for (let d = start; d <= end; d++) {
      const active = days.get(d) || [];
      if (active.length)
        result.push({
          date: iso(d),
          events: active.map(({ p, tentative }) => ({
            id: p.id,
            name: p.name,
            people: p.people,
            time: p.time,
            timeZone: p.timeZone,
            age: p.birthYear
              ? Number(iso(d).slice(0, 4)) - p.birthYear
              : undefined,
            tentative,
            variant: p.variant,
          })),
        });
    }
    output(result);
  }
} else if (mode === "apply") {
  let body = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) body += chunk;
  const { revision, events } = JSON.parse(body);
  if (revision !== data.revision) throw Error("Read the latest revision first");
  const upsert = [];
  for (const { start, end = start, position, id, ...fields } of events) {
    const a = day(start, true),
      b = day(end, true);
    const prior = id
      ? data.plans.find((p) => p.id === id)
      : position !== undefined
        ? data.plans[position]
        : data.plans.find(
            (p) =>
              p.name === fields.name &&
              p.a === a &&
              (p.variant || "") === (fields.variant || ""),
          );
    if (
      (id !== undefined || position !== undefined) &&
      (!prior || (position !== undefined && prior !== data.plans[position]))
    )
      throw Error("Unknown or mismatched event");
    upsert.push({
      kind: 0,
      c: 0,
      ...prior,
      ...fields,
      a,
      b,
      id: prior?.id ?? randomUUID(),
    });
  }
  await write({ upsert, remove: [] });
} else
  console.log(
    JSON.stringify(
      {
        revision: data.revision,
        events: data.plans.map(({ a, b, ...p }, position) => ({
          position,
          start: iso(a),
          end: iso(b),
          ...p,
        })),
      },
      null,
      2,
    ),
  );
