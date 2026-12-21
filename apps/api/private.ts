// The Worker never receives the recovery file, private keys, or a plaintext
// update for an activated calendar. A session or API key alone cannot write.
import { createHash } from "node:crypto";
type Device = {
  id: string;
  uid: string;
  kind: string;
  check: string;
  pub: { x: string; y: string; kty: string; crv: string };
};
type Packet = {
  revision: number;
  devices: Device[];
  guardians: string[];
  jwe: { ciphertext: string; recipients: { header: { kid: string } }[] };
};
type Auth = {
  uid: string;
  role: string;
  cli: boolean;
  write: boolean;
  device: string;
  proof: string;
  members: string[];
};
const hash = (s: string) => createHash("sha256").update(s).digest("base64url");
const valid = (s: string) => typeof s === "string" && /^[\w-]{43}$/.test(s);
function device(d: Device) {
  return (
    d &&
    valid(d.id) &&
    valid(d.check) &&
    typeof d.uid === "string" &&
    d.pub?.kty === "EC" &&
    d.pub.crv === "P-256" &&
    valid(d.pub.x) &&
    valid(d.pub.y) &&
    ["browser", "phone", "codex", "recovery"].includes(d.kind) &&
    JSON.stringify(d).length < 600
  );
}
function packet(p: Packet) {
  return (
    p &&
    Number.isSafeInteger(p.revision) &&
    Array.isArray(p.devices) &&
    p.devices.length >= 2 &&
    p.devices.length <= 64 &&
    p.devices.every(device) &&
    new Set(p.devices.map((d) => d.id)).size === p.devices.length &&
    Array.isArray(p.guardians) &&
    p.guardians.length <= 32 &&
    p.guardians.every((v) => typeof v === "string") &&
    typeof p.jwe?.ciphertext === "string" &&
    p.jwe.ciphertext.length > 32 &&
    Array.isArray(p.jwe.recipients) &&
    p.jwe.recipients.length === p.devices.length &&
    p.devices.every((d, i) => p.jwe.recipients[i]?.header?.kid === d.id)
  );
}
const denied = (status = 403) => Response.json({ error: status }, { status });
const json = Response.json;
export class PrivateStore {
  constructor(private sql: SqlStorage) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS locked (part INTEGER PRIMARY KEY, data TEXT NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS pending_devices (id TEXT PRIMARY KEY, uid TEXT, value TEXT, until INTEGER)",
    );
  }
  get active() {
    return this.sql.exec("SELECT 1 FROM locked LIMIT 1").toArray().length > 0;
  }
  private read(): Packet {
    return JSON.parse(
      this.sql
        .exec("SELECT data FROM locked ORDER BY part")
        .toArray()
        .map((r) => r.data)
        .join(""),
    );
  }
  private save(p: Packet) {
    const text = JSON.stringify(p);
    this.sql.exec("DELETE FROM locked");
    for (let i = 0; i < text.length; i += 256000)
      this.sql.exec(
        "INSERT INTO locked VALUES(?,?)",
        i,
        text.slice(i, i + 256000),
      );
    this.sql.exec(
      "UPDATE calendars SET revision=? WHERE year=2027",
      p.revision,
    );
  }
  handle(
    a: Auth,
    body: {
      op: string;
      packet: Packet;
      request: Device;
      target: string;
      known: number;
    },
    revision: number,
  ) {
    const { op, packet: next, request, target } = body;
    const owner = a.role === "owner" && !a.cli;
    if (!this.active) {
      if (op === "status") return json({ active: false, uid: a.uid });
      if (
        op !== "activate" ||
        !owner ||
        !packet(next) ||
        (next.devices.length !== 2 &&
          !(
            next.devices.length === 3 &&
            next.devices.some((d) => d.kind === "codex")
          )) ||
        next.guardians.length ||
        !next.devices.every((d) => d.uid === a.uid) ||
        !next.devices.some((d) => d.kind === "recovery") ||
        !next.devices.some((d) => d.kind === "browser" || d.kind === "phone")
      )
        return denied();
      if (next.revision !== revision + 1) return denied(409);
      this.save(next);
      this.sql.exec("DELETE FROM plans");
      this.sql.exec("DELETE FROM annual");
      this.sql.exec("DELETE FROM history");
      return json({ revision: next.revision });
    }
    if (op === "status") return json({ active: true, uid: a.uid });
    if (op === "activate") return denied(409);
    const old = this.read();
    if (op === "detached")
      return old.devices.some((d) => d.uid === target) ||
        old.guardians.includes(target)
        ? denied(409)
        : json({});
    const self = old.devices.find(
      (d) =>
        d.id === a.device &&
        d.uid === a.uid &&
        d.check === a.proof &&
        (d.kind === "codex") === a.cli,
    );
    if (op === "request") {
      if (
        !device(request) ||
        request.uid !== a.uid ||
        request.kind === "recovery" ||
        (request.kind === "codex") !== a.cli ||
        old.devices.some((d) => d.id === request.id)
      )
        return denied();
      this.sql.exec("DELETE FROM pending_devices WHERE until<=?", Date.now());
      if (
        (this.sql
          .exec(
            "SELECT count(*) n FROM pending_devices WHERE uid=? AND id<>?",
            a.uid,
            request.id,
          )
          .one().n as number) >= 8
      )
        return denied(429);
      this.sql.exec(
        "INSERT OR REPLACE INTO pending_devices VALUES(?,?,?,?)",
        request.id,
        a.uid,
        JSON.stringify(request),
        Date.now() + 900000,
      );
      return json({ pending: true });
    }
    if (!self) return denied();
    if (op === "read")
      return body.known === revision ? json({ unchanged: true }) : json(old);
    if (a.cli && op !== "save") return denied();
    const eligible = (uid: string) =>
      owner || (a.write && (uid === a.uid || old.guardians.includes(a.uid)));
    if (op === "requests") {
      return json(
        this.sql
          .exec("SELECT value FROM pending_devices WHERE until>?", Date.now())
          .toArray()
          .map((x) => JSON.parse(String(x.value)))
          .filter((d) => eligible(d.uid) && a.members.includes(d.uid)),
      );
    }
    if (!a.write || !packet(next)) return denied();
    if (next.revision !== revision + 1) return denied(409);
    const same = (x: unknown, y: unknown) =>
      JSON.stringify(x) === JSON.stringify(y);
    let devices = old.devices,
      guardians = old.guardians;
    if (op === "approve") {
      const row = this.sql
        .exec(
          "SELECT value FROM pending_devices WHERE id=? AND until>?",
          target,
          Date.now(),
        )
        .toArray()[0];
      if (!row) return denied(410);
      const d = JSON.parse(String(row.value));
      if (!eligible(d.uid) || !a.members.includes(d.uid)) return denied();
      devices = [...devices, d];
    } else if (op === "guardian") {
      if (!owner || target === a.uid || !a.members.includes(target))
        return denied();
      guardians = guardians.includes(target)
        ? guardians.filter((x) => x !== target)
        : [...guardians, target];
    } else if (op === "remove") {
      const d = devices.find((d) => d.id === target);
      if (
        !d ||
        d.kind === "recovery" ||
        target === self.id ||
        (!owner && d.uid !== a.uid)
      )
        return denied();
      devices = devices.filter((d) => d.id !== target);
    } else if (op === "replace") {
      if (!owner) return denied();
      const replacement = next.devices.at(-1)!;
      if (replacement.kind !== "recovery" || replacement.uid !== a.uid)
        return denied();
      devices = [...devices.filter((d) => d.kind !== "recovery"), replacement];
    } else if (op === "exclude") {
      if (!owner || target === a.uid) return denied();
      devices = devices.filter((d) => d.uid !== target);
      guardians = guardians.filter((uid) => uid !== target);
    } else if (
      op !== "save" &&
      !(op === "people" && !a.cli && (owner || a.role === "admin"))
    )
      return denied();
    if (!same(devices, next.devices) || !same(guardians, next.guardians))
      return denied();
    if (op === "approve")
      this.sql.exec("DELETE FROM pending_devices WHERE id=?", target);
    this.save(next);
    return json({ revision: next.revision });
  }
}
export function proof(value: string) {
  return valid(value) ? hash(value) : "";
}
