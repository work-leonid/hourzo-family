import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { vault } from "../apps/api/privacy.js";
import { PushQueue, parseSchedule } from "../apps/api/push.ts";

const now = Date.UTC(2027, 2, 28, 11);
const id = {
  uid: "user",
  fid: "family",
  device: "test-browser-identifier",
  sid: "session",
};
const ticks = [0, 1].map((i) => ({
  at: now + i * 60000,
  token: randomBytes(16).toString("hex"),
}));
async function setup(t) {
  t.mock.timers.enable({ apis: ["Date"], now });
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const storage = {
    sql: {
      exec(statement, ...args) {
        const rows = db.prepare(statement).all(...args);
        return { toArray: () => rows, one: () => rows[0] };
      },
    },
    setAlarm(at) {
      this.next = at;
    },
    deleteAlarm() {
      this.next = null;
    },
  };
  const queue = new PushQueue(
    storage,
    vault(randomBytes(32).toString("hex"), "test"),
  );
  const { publicKey } = await (
    await queue.configure(id, { op: "pushKey" })
  ).json();
  const subscription = {
    endpoint: "https://web.push.apple.com/Q/push-test",
    keys: { auth: randomBytes(16).toString("base64url"), p256dh: publicKey },
  };
  const body = { op: "pushSchedule", subscription, ticks };
  await queue.configure(id, body);
  return { queue, storage, body, db };
}

test("only known HTTPS push endpoints, bounded future times and opaque tokens", async (t) => {
  const { body } = await setup(t);
  for (const endpoint of [
    "https://web.push.apple.com.fake/path",
    "http://web.push.apple.com/path",
    "https://web.push.apple.com@host/path",
    "https://0.0.0.0/path",
  ]) {
    assert.equal(
      parseSchedule(
        { ...body, subscription: { ...body.subscription, endpoint } },
        now,
      ),
      null,
    );
  }
  for (const invalid of [
    [...ticks, ...ticks],
    [{ ...ticks[0], token: "a title" }],
    [{ ...ticks[0], at: now + 33 * 86400000 }],
    [null],
  ]) {
    assert.equal(parseSchedule({ ...body, ticks: invalid }, now), null);
  }
});

test("encrypted queue, real VAPID and encrypted request, one delivery per tick", async (t) => {
  const { queue, storage, db, body } = await setup(t);
  const row = db.prepare("SELECT * FROM push_queue").get();
  assert.equal(storage.next, now);
  for (const value of [
    id.uid,
    id.device,
    body.subscription.endpoint,
    ticks[0].token,
  ])
    assert(!JSON.stringify(row).includes('"' + value + '"'));
  const sent = [];
  async function send(endpoint, req) {
    sent.push({ endpoint, req });
    return new Response(null, { status: 201 });
  }
  await queue.fire(() => true, send);
  await queue.fire(() => true, send);
  assert.equal(sent.length, 1);
  const { endpoint, req } = sent[0];
  assert.equal(endpoint, body.subscription.endpoint);
  assert.equal(req.redirect, "manual");
  assert.match(req.headers.authorization, /^vapid t=/);
  assert.equal(req.headers["content-encoding"], "aes128gcm");
  assert(!Buffer.from(req.body).includes(ticks[0].token));
  assert.equal(storage.next, now + 60000);
  t.mock.timers.tick(60000);
  await queue.fire(() => false, send);
  assert.equal(sent.length, 1);
  assert.equal(storage.next, null);
});

test("short backoff on service failures, permanent removal on expiration", async (t) => {
  const { queue, storage } = await setup(t);
  await queue.fire(
    () => true,
    async () => new Response(null, { status: 503 }),
  );
  assert.equal(storage.next, now + 15000);
  t.mock.timers.tick(15000);
  await queue.fire(
    () => true,
    async () => new Response(null, { status: 410 }),
  );
  assert.equal(storage.next, null);
});

test("a concurrent opt-out cannot be undone by an in-flight response", async (t) => {
  const { queue, storage } = await setup(t);
  let calls = 0;
  await queue.fire(
    () => true,
    async () => {
      calls++;
      await queue.configure(id, { op: "pushOff" });
      return new Response(null, { status: 201 });
    },
  );
  assert.equal(calls, 1);
  assert.equal(storage.next, null);
});

test("two members have independent schedules and disabling one preserves the other", async (t) => {
  const { queue, body, storage } = await setup(t);
  const other = {
    ...id,
    uid: "second",
    sid: "second-session",
    device: "second-browser",
  };
  const subscription = {
    ...body.subscription,
    endpoint: "https://web.push.apple.com/Q/second",
  };
  const token = randomBytes(16).toString("hex");
  const saved = await queue.configure(other, {
    op: "pushSchedule",
    subscription,
    ticks: [{ at: now + 120000, token }],
  });
  assert.equal(saved.status, 200);
  assert.equal(storage.next, now);
  await queue.configure(id, { op: "pushOff" });
  assert.equal(storage.next, now + 120000);
  t.mock.timers.tick(120000);
  const deliveries = [];
  await queue.fire(
    (identity) =>
      identity.uid === other.uid &&
      identity.sid === other.sid &&
      identity.device === other.device,
    async (endpoint) => {
      deliveries.push(endpoint);
      return new Response(null, { status: 201 });
    },
  );
  assert.deepEqual(deliveries, [subscription.endpoint]);
  assert.equal(storage.next, null);
});

test("assignment completion only wakes the sender once for the intended family member", async (t) => {
  const { queue, body } = await setup(t);
  const token = ticks[0].token;
  const signal = { op: "pushSignal", token };
  await queue.configure(id, {
    ...body,
    ticks: [],
    watches: [{ sender: "actor", token }],
  });
  let count = 0;
  const fire = () =>
    queue.fire(
      () => true,
      async () => {
        count++;
        return new Response(null, { status: 201 });
      },
    );
  await queue.configure({ ...id, uid: "other" }, signal);
  await queue.configure({ ...id, uid: "actor", fid: "other" }, signal);
  await fire();
  assert.equal(count, 0);
  for (let i = 0; i < 2; i++) {
    await queue.configure({ ...id, uid: "actor" }, signal);
    await fire();
    assert.equal(count, 1);
  }
});
