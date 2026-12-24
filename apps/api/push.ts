import {
  buildPushPayload,
  type PushSubscription,
} from "@block65/webcrypto-web-push";
import type { vault } from "./privacy.js";

type Box = ReturnType<typeof vault>;
type Identity = { uid: string; device: string; sid: string; fid: string };
type Tick = { at: number; token: string };
type Queue = Identity & {
  subscription: PushSubscription;
  ticks: Tick[];
  watches?: { token: string; sender: string }[];
  attempts: number;
};
type Keys = { publicKey: string; privateKey: string };

const minute = 60000;
const lifetime = 15 * minute;
const endpoints = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);
// Only send to known browser push services. Never follow an endpoint redirect.
function subscriptionOf(raw: any): PushSubscription | null {
  const { endpoint, keys } = raw ?? {};
  if (
    typeof endpoint !== "string" ||
    endpoint.length > 2048 ||
    !/^https:\/\/[a-z0-9.-]+\/[a-zA-Z0-9_:.\/-]+$/.test(endpoint) ||
    !endpoints.has(endpoint.split("/")[2]) ||
    typeof keys?.auth !== "string" ||
    !/^[\w-]{22}$/.test(keys.auth) ||
    typeof keys.p256dh !== "string" ||
    !/^B[\w-]{86}$/.test(keys.p256dh)
  )
    return null;
  return {
    endpoint,
    keys: { auth: keys.auth, p256dh: keys.p256dh },
    expirationTime: null,
  };
}

export function parseSchedule(body: any, now: number) {
  const subscription = subscriptionOf(body?.subscription);
  if (!subscription || !Array.isArray(body.ticks) || body.ticks.length > 1024)
    return null;
  const ticks: Tick[] = [];
  let last = now - minute;
  for (const row of body.ticks) {
    if (
      !Number.isSafeInteger(row?.at) ||
      row.at % minute ||
      row.at <= last ||
      row.at > now + 32 * 86400000 ||
      typeof row.token !== "string" ||
      !/^[a-f0-9]{32}$/.test(row.token)
    )
      return null;
    last = row.at;
    ticks.push({ at: last, token: row.token });
  }
  return { subscription, ticks };
}

export class PushQueue {
  private sql: SqlStorage;
  constructor(privateStorage: DurableObjectStorage, box: Box) {
    this.storage = privateStorage;
    this.box = box;
    this.sql = privateStorage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS push_keys(id INTEGER PRIMARY KEY, data TEXT)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS push_queue(device TEXT PRIMARY KEY, due INTEGER, data TEXT)",
    );
  }
  private storage: DurableObjectStorage;
  private box: Box;

  private async keys(): Promise<Keys> {
    const read = () =>
      this.sql.exec("SELECT data FROM push_keys WHERE id=1").toArray()[0]?.data;
    let data = read();
    if (!data) {
      const pair = (await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        true,
        ["sign", "verify"],
      )) as CryptoKeyPair;
      const publicKey = Buffer.from(
        await crypto.subtle.exportKey("raw", pair.publicKey),
      ).toString("base64url");
      const privateKey = (await crypto.subtle.exportKey("jwk", pair.privateKey))
        .d;
      this.sql.exec(
        "INSERT OR IGNORE INTO push_keys VALUES(1,?)",
        this.box.seal("vapid", { publicKey, privateKey }),
      );
      data = read();
    }
    return this.box.open("vapid", data);
  }

  private async arm() {
    const due = this.sql
      .exec("SELECT MIN(due) AS next FROM push_queue")
      .one().next;
    if (typeof due === "number") await this.storage.setAlarm(due);
    else await this.storage.deleteAlarm();
  }

  private save(device: string, queue: Queue, retry?: number) {
    if (!queue.ticks.length && !queue.watches?.length)
      this.sql.exec("DELETE FROM push_queue WHERE device=?", device);
    else
      this.sql.exec(
        "INSERT OR REPLACE INTO push_queue VALUES(?,?,?)",
        device,
        retry ?? queue.ticks[0]?.at ?? null,
        this.box.seal("push/" + device, queue),
      );
  }

  async configure(identity: Identity, body: any) {
    if (!identity.sid || !identity.fid)
      return new Response(null, { status: 403 });
    if (body.op === "pushSignal") {
      // A device opts into a one-shot opaque signal from one family member.
      if (typeof body.token !== "string" || !/^[a-f0-9]{32}$/.test(body.token))
        return new Response(null, { status: 400 });
      const now = Date.now();
      for (const row of this.sql
        .exec("SELECT device,data FROM push_queue")
        .toArray()) {
        const device = String(row.device);
        const queue: Queue = this.box.open("push/" + device, row.data);
        if (
          queue.fid !== identity.fid ||
          queue.uid === identity.uid ||
          !queue.watches?.some(
            (w) => w.token === body.token && w.sender === identity.uid,
          )
        )
          continue;
        queue.watches = queue.watches.filter((w) => w.token !== body.token);
        queue.ticks.unshift({ at: now, token: body.token });
        queue.ticks.sort((a, b) => a.at - b.at);
        this.save(device, queue);
      }
      await this.arm();
      return Response.json({});
    }
    if (body.op === "pushKey")
      return Response.json({ publicKey: (await this.keys()).publicKey });
    const device = this.box.tag(identity.device);
    if (body.op === "pushOff") {
      this.sql.exec("DELETE FROM push_queue WHERE device=?", device);
    } else {
      const schedule = parseSchedule(body, Date.now());
      if (!schedule) return new Response(null, { status: 400 });
      const watches = body.watches ?? [];
      if (
        !Array.isArray(watches) ||
        watches.length > 128 ||
        watches.some(
          (w) =>
            typeof w?.token !== "string" ||
            !/^[a-f0-9]{32}$/.test(w.token) ||
            typeof w.sender !== "string" ||
            !w.sender ||
            w.sender.length > 128,
        )
      )
        return new Response(null, { status: 400 });
      const { uid, sid, fid } = identity;
      this.save(device, {
        uid,
        sid,
        fid,
        device: identity.device,
        ...schedule,
        watches: watches.map(
          ({ token, sender }: { token: string; sender: string }) => ({
            token,
            sender,
          }),
        ),
        attempts: 0,
      });
    }
    await this.arm();
    return Response.json({});
  }

  async fire(allowed: (identity: Identity) => Promise<boolean>, send = fetch) {
    const rows = this.sql
      .exec(
        "SELECT device,data FROM push_queue WHERE due<=? ORDER BY due LIMIT 8",
        Date.now(),
      )
      .toArray();
    const keys = await this.keys();
    for (const row of rows) {
      const device = String(row.device);
      const queue: Queue = this.box.open("push/" + device, row.data);
      const current = () =>
        this.sql
          .exec("SELECT data FROM push_queue WHERE device=?", device)
          .toArray()[0]?.data === row.data;
      if (!current()) continue;
      while (queue.ticks.length && queue.ticks[0].at + lifetime <= Date.now())
        queue.ticks.shift();
      const tick = queue.ticks[0];
      if (!tick || tick.at > Date.now()) {
        queue.attempts = 0;
        this.save(device, queue);
        continue;
      }
      let status = 0;
      try {
        const payload = await buildPushPayload(
          {
            data: tick.token,
            options: {
              ttl: Math.max(
                1,
                Math.ceil((tick.at + lifetime - Date.now()) / 1000),
              ),
              topic: tick.token,
              urgency: "high",
            },
          },
          queue.subscription,
          { ...keys, subject: "https://hourzo.com" },
        );
        if (!(await allowed(queue))) {
          if (current())
            this.sql.exec("DELETE FROM push_queue WHERE device=?", device);
          continue;
        }
        if (!current()) continue;
        const response = await send(queue.subscription.endpoint, {
          ...payload,
          redirect: "manual",
          signal: AbortSignal.timeout(8000),
        });
        status = response.status;
        await response.body?.cancel();
      } catch {
        // Back off transient transport and membership lookup failures without logging credentials.
      }
      if (!current()) continue;
      if (status === 404 || status === 410) {
        queue.ticks.length = 0;
        queue.watches = [];
      } else if (
        (!status || status === 429 || status >= 500) &&
        queue.attempts < 4
      ) {
        const retry = Date.now() + 15000 * 2 ** queue.attempts++;
        this.save(device, queue, Math.min(retry, queue.ticks[1]?.at ?? retry));
        continue;
      } else {
        queue.ticks.shift();
        queue.attempts = 0;
      }
      this.save(device, queue);
    }
    await this.arm();
  }
}
