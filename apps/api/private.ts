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
function packet(p: Packet, minimum = 2) {
  return (
    p &&
    Number.isSafeInteger(p.revision) &&
    Array.isArray(p.devices) &&
    p.devices.length >= minimum &&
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
      "CREATE TABLE IF NOT EXISTS personal_wishes (uid TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL)",
    );
    sql.exec("CREATE TABLE IF NOT EXISTS task_photos (uid TEXT, id TEXT, data TEXT NOT NULL, staged INTEGER, PRIMARY KEY(uid,id))");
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
  canNotify(uid: string, device: string) {
    return this.active && this.read().devices.some(d =>
      d.uid === uid && d.id === device && ["browser", "phone"].includes(d.kind));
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
      personal?: Packet;
      id?: string;
      data?: string;
      photos?: {added:string[]; removed:string[]};
      qr?: string;
    },
    revision: number,
  ) {
    const { op, packet: next, request, target } = body;
    const qr = body.qr;
    if (
      qr !== undefined &&
      (typeof qr !== "string" ||
        !/^[a-f0-9]{32}$/.test(qr) ||
        a.cli ||
        !["request", "requests"].includes(op))
    )
      return denied(400);
    const pending = (text: string): { device: Device; qr?: string } => {
      const item = JSON.parse(text);
      return item.id ? { device: item } : item;
    };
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
        JSON.stringify(qr ? { device: request, qr } : request),
        Date.now() + 900000,
      );
      return json({ pending: true });
    }
    if (!self) return denied();
    if (op==="pushSignal" && !a.write) return denied();
    if (["pushSignal","pushKey", "pushSchedule", "pushOff"].includes(op))
      return !a.cli && ["browser", "phone"].includes(self.kind) ? json({}) : denied();
    if (op === "read")
      return body.known === revision ? json({ unchanged: true }) : json(old);
    if (a.cli && op !== "save") return denied();
    if (op === "readTaskPhoto" || op === "putTaskPhoto") {
      const {id,data} = body;
      if (!["browser","phone"].includes(self.kind) || !id || !valid(id)) return denied();
      const row = this.sql.exec("SELECT data FROM personal_wishes WHERE uid=?",a.uid).toArray()[0];
      if (row && !(JSON.parse(String(row.data)) as Packet).devices.some(d=>d.id===self.id)) return denied();
      if (op === "readTaskPhoto") {
        const photo = this.sql.exec("SELECT data FROM task_photos WHERE uid=? AND id=?",a.uid,id).toArray()[0];
        return photo ? json(photo.data) : denied(404);
      }
      if (!a.write) return denied();
      if (typeof data !== "string" || data.length > 600000 || data.length < 100 ||
          !/^[A-Za-z0-9_.-]+$/.test(data) || hash(data) !== id) return denied(400);
      // Uncommitted uploads may be retried after an interrupted batch.
      this.sql.exec("DELETE FROM task_photos WHERE uid=? AND staged<?",a.uid,Date.now()-7*86400000);
      if (this.sql.exec("SELECT 1 FROM task_photos WHERE uid=? AND id=?",a.uid,id).toArray().length) return json({});
      if (Number(this.sql.exec("SELECT count(*) AS n FROM task_photos WHERE uid=?",a.uid).one().n)>=500) return denied(413);
      this.sql.exec("INSERT INTO task_photos VALUES(?,?,?,?)",a.uid,id,data,Date.now());
      return json({});
    }
    // Scope by authenticated user, never a caller-supplied target. Visibility
    // changes write both envelopes in the surrounding DO transaction.
    if (op === "readWishes" || op === "saveWishes" || body.personal !== undefined) {
      if (a.cli || !["browser", "phone"].includes(self.kind)) return denied();
      const row = this.sql.exec(
        "SELECT revision,data FROM personal_wishes WHERE uid=?", a.uid,
      ).toArray()[0];
      if (op === "readWishes") return json(row ? JSON.parse(String(row.data)) : null);
      const personal = body.personal;
      if (!a.write || !personal || !packet(personal, 1) || personal.guardians.length)
        return denied();
      const roster = old.devices.filter(d => d.uid === a.uid && ["browser","phone"].includes(d.kind));
      const recovery = personal.devices.at(-1);
      if (recovery?.kind === "recovery" && recovery.uid === a.uid) roster.push(recovery);
      if (JSON.stringify(personal.devices) !== JSON.stringify(roster) ||
          personal.revision !== Number(row?.revision ?? 0) + 1) return denied(409);
      if (JSON.stringify(personal).length > 512000) return denied(413);
      if (op === "saveWishes") {
        if (body.photos) {
          const {added,removed} = body.photos;
          if (![added,removed].every(list => Array.isArray(list) && list.length<=500 && list.every(valid))) return denied(400);
          const available = new Set(this.sql.exec("SELECT id FROM task_photos WHERE uid=?",a.uid).toArray().map(r=>r.id));
          if (added.some(id=>!available.has(id) || removed.includes(id))) return denied(409);
          for (const id of added) this.sql.exec("UPDATE task_photos SET staged=NULL WHERE uid=? AND id=?",a.uid,id);
          for (const id of removed) this.sql.exec("DELETE FROM task_photos WHERE uid=? AND id=?",a.uid,id);
        }
        this.saveWishes(a.uid, personal);
        return json({revision:personal.revision});
      }
      if (op !== "save" && op !== "replace") return denied();
    }
    const eligible = (uid: string) =>
      owner || (a.write && (uid === a.uid || old.guardians.includes(a.uid)));
    if (op === "requests") {
      return json(
        this.sql
          .exec("SELECT value FROM pending_devices WHERE until>?", Date.now())
          .toArray()
          .map((x) => pending(String(x.value)))
          .filter((item) => !qr || item.qr === qr)
          .map((item) => item.device)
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
      const d = pending(String(row.value)).device;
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
      if (body.personal) {
        if (!same(body.personal.devices.at(-1), replacement)) return denied();
      } else if (this.sql.exec("SELECT 1 FROM personal_wishes WHERE uid=?", a.uid).toArray().length) {
        return denied(409);
      }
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
    if (body.personal) this.saveWishes(a.uid, body.personal);
    if (op === "exclude") this.sql.exec("DELETE FROM personal_wishes WHERE uid=?",target);
    this.save(next);
    return json({ revision: next.revision });
  }
  private saveWishes(uid: string, personal: Packet) {
    this.sql.exec("INSERT OR REPLACE INTO personal_wishes VALUES(?,?,?)",
      uid, personal.revision, JSON.stringify(personal));
  }
}
export function proof(value: string) {
  return valid(value) ? hash(value) : "";
}
