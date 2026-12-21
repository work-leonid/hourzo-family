import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:net";

test("Годы, повторения, фильтрация и защита от устаревших записей", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "family-test-"));
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  socket.close();
  const env = {
    ...process.env,
    PORT: String(port),
    DATA_DIR: temp,
    YEAR: "2027",
  };
  const server = spawn(process.execPath, ["server.mjs"], { env });
  t.after(async () => {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    rmSync(temp, { recursive: true, force: true });
  });
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("Test server exited");
    }),
  ]);
  const api = (y) => "http://127.0.0.1:" + port + "/api/" + y;
  const read = async (y) => (await fetch(api(y))).json();
  const write = (y, body) =>
    fetch(api(y), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        plans: undefined,
        upsert: body.plans.map((p) => ({
          ...p,
          id: p.id ?? crypto.randomUUID(),
        })),
        remove: [],
      }),
    });
  const cli = (args, extra = {}) =>
    JSON.parse(
      execFileSync(process.execPath, ["calendar.mjs", ...args], {
        env: { ...env, ...extra },
      }),
    );
  const source = await read(2027);
  const base = { kind: 0, c: 0, a: 0, b: 0 };
  source.plans = [
    {
      ...base,
      name: "День рождения",
      annual: true,
      birthYear: 2021,
      category: 6,
    },
    {
      ...base,
      name: "Спорт",
      category: 5,
      weekdays: [2, 4, 6],
      b: 58,
      skip: ["2027-01-05"],
      people: ["Иван"],
    },
    {
      ...base,
      name: "Поездка",
      category: 3,
      pair: true,
      a: 31,
      b: 33,
      variant: "План Б",
    },
  ];
  assert.equal((await write(2027, source)).status, 200);
  assert.equal((await write(2027, source)).status, 409);
  assert.equal(
    (await read(2027)).plans.find((p) => p.name === "Поездка").pair,
    false,
  );
  assert.equal((await read(2028)).plans.length, 1);
  assert.equal(
    cli(["agenda", "2028-01-01"], { YEAR: "2028" })[0].events[0].age,
    7,
  );
  assert.deepEqual(
    cli(["agenda", "2027-01-02", "2027-01-07"]).map((x) => x.date),
    ["2027-01-02", "2027-01-07"],
  );
  assert.deepEqual(cli(["agenda", "2027-01-02"], { PEOPLE: "Петя" }), []);
  assert.equal(
    cli(["free", "2027-02-01", "2027-02-04"], { SKIP_ROUTINE: "1" })[0].days,
    4,
  );
  assert.equal(
    cli(["free", "2027-02-01", "2027-02-04"], {
      SKIP_ROUTINE: "1",
      VARIANT: "План Б",
    })[0].days,
    1,
  );
  const leap = await read(2028);
  leap.plans.push({ ...base, name: "31 декабря", a: 365, b: 365 });
  assert.equal((await write(2028, leap)).status, 200);
  assert.equal((await read(2027)).plans.length, 3);
  assert.equal(
    (await write(2027, { ...(await read(2027)), plans: leap.plans })).status,
    400,
  );
  const past = await read(2020);
  assert.equal(past.plans.length, 0);
  past.plans.push({ ...base, name: "Зима" });
  assert.equal((await write(2020, past)).status, 200);
  assert.equal((await read(2027)).plans.length, 3);

  const current = cli([]);
  const trip = current.events.find((p) => p.name === "Поездка");
  execFileSync(process.execPath, ["calendar.mjs", "apply"], {
    env,
    input: JSON.stringify({
      revision: current.revision,
      events: [
        {
          id: trip.id,
          name: "Зимняя поездка",
          start: "2027-02-11",
          end: "2027-02-13",
        },
      ],
    }),
  });
  const changed = cli([]);
  assert.deepEqual(
    changed.events.filter((p) => p.id !== trip.id),
    current.events.filter((p) => p.id !== trip.id),
  );
  assert.deepEqual(
    changed.events.find((p) => p.id === trip.id),
    { ...trip, name: "Зимняя поездка", start: "2027-02-11", end: "2027-02-13" },
  );
  assert.equal(changed.events.length, current.events.length);
  assert.equal(
    (
      await fetch(api(2027), {
        headers: { "If-None-Match": '"' + changed.revision + '"' },
      })
    ).status,
    304,
  );
  assert.equal((await fetch(api(2027), { method: "PUT" })).status, 409);
  assert.equal(
    (await fetch("http://127.0.0.1:" + port + "/data/family.sqlite")).status,
    404,
  );

  const apply = (events) =>
    execFileSync(process.execPath, ["calendar.mjs", "apply"], {
      env,
      input: JSON.stringify({ revision: cli([]).revision, events }),
    });
  apply([
    {
      name: "Декабрь",
      category: 3,
      kind: 1,
      start: "2027-12-25",
      end: "2028-01-10",
    },
  ]);
  const before = cli(["history"]);
  const winter = cli(["tentative"]).find((p) => p.name === "Декабрь");
  assert.equal(winter.end, "2028-01-10");
  assert.equal(cli(["agenda", "2027-12-30", "2028-01-02"]).length, 4);
  const preview = cli(["preview", winter.id, "2027-12-28"]);
  assert.equal(preview.after.end, "2028-01-13");
  assert.equal(cli([]).revision, before.revision);
  apply([
    { id: winter.id, name: "После", start: "2027-12-28", end: "2028-01-13" },
  ]);
  const moved = cli(["history"]);
  assert.equal(moved.entries[0].items[0].before.start, "2027-12-25");
  const at = before.entries[0].created;
  assert.equal(cli(["as-of", at, winter.id]).upsert[0].start, "2027-12-25");
  cli(["restore-at", at, String(moved.revision), winter.id]);
  assert.equal(
    cli([]).events.find((p) => p.id === winter.id).start,
    "2027-12-25",
  );
  const previous = cli(["history"]);
  cli([
    "restore",
    String(previous.entries[0].revision),
    String(previous.revision),
    winter.id,
  ]);
  assert.equal(
    cli([]).events.find((p) => p.id === winter.id).start,
    "2027-12-28",
  );
});
