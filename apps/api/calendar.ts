import { PushQueue } from "./push";
import { PrivateStore } from "./private";
import { vault, calendarCodec, protectExisting } from "./privacy.js";
import { DurableObject } from "cloudflare:workers";
import { repository } from "../../packages/database/calendar.js";
import { validPatch } from "../../server/validate.mjs";

const json = Response.json;
const conflict = new Error("Calendar changed");
export class FamilyCalendar extends DurableObject<Env> {
  private calendar;
  private locked: PrivateStore;
  private codec;
  private push: PushQueue;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec(`
    CREATE TABLE IF NOT EXISTS calendars(year INTEGER PRIMARY KEY, revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO calendars VALUES(2027,0);
    CREATE TABLE IF NOT EXISTS plans(
      year INTEGER, position INTEGER, id TEXT PRIMARY KEY,
      title TEXT NOT NULL,start_date TEXT NOT NULL,end_date TEXT NOT NULL,
      kind INTEGER,color INTEGER,trip INTEGER,linked INTEGER,note TEXT NOT NULL,
      category INTEGER,weekdays TEXT NOT NULL,meta TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS plan_range ON plans(end_date,start_date);
    CREATE TABLE IF NOT EXISTS annual(id TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS history(revision INTEGER PRIMARY KEY,year INTEGER,created TEXT,items TEXT,actor TEXT);
    CREATE TABLE IF NOT EXISTS history_start(singleton INTEGER PRIMARY KEY,created TEXT);
    INSERT OR IGNORE INTO history_start VALUES(1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
    `);
    this.locked=new PrivateStore(sql);
    const box = vault(env.CALENDAR_KEY, "calendar/" + ctx.id.toString());
    this.push = new PushQueue(ctx.storage, box);
    this.codec = calendarCodec(box);
    ctx.storage.transactionSync(() => protectExisting(sql, box, this.codec));
    this.calendar = repository(
      {
        exec: (query: string) => sql.exec(query),
        prepare(query: string) {
          const run = (...args: SqlStorageValue[]) => sql.exec(query, ...args);
          return {
            run,
            get: (...args: SqlStorageValue[]) => run(...args).toArray()[0],
            all: (...args: SqlStorageValue[]) => run(...args).toArray(),
            iterate: run,
          };
        },
      },
      this.codec,
    );
  }
  async alarm() {
    await this.push.fire(async ({ uid, fid, sid, device }) => {
      const session = await this.env.DB.prepare(
        "SELECT s.expiresAt FROM membership m JOIN session s ON m.userId=s.userId WHERE m.familyId=? AND m.userId=? AND s.id=?",
      ).bind(fid, uid, sid).first<{ expiresAt: string | number }>();
      return !!session && new Date(session.expiresAt).getTime() > Date.now() &&
        this.locked.canNotify(uid, device);
    });
  }
  notify(message: string) {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(message);
      } catch {
        ws.close(1011);
      }
    }
  }
  async fetch(req: Request) {
    const { pathname, searchParams } = new URL(req.url);
    const db = this.calendar;
    if (pathname === "/live") {
      const uid = req.headers.get("X-User"),
        sid = req.headers.get("X-Session"),
        fid = req.headers.get("X-Family");
      if (!uid || !sid || !fid) return new Response(null, { status: 403 });
      // Serialize the last membership check with disconnects during a handshake.
      return this.ctx.blockConcurrencyWhile(async () => {
        const active = await this.env.DB.prepare(
          "SELECT 1 FROM membership m JOIN session s ON m.userId=s.userId WHERE m.familyId=? AND m.userId=? AND s.id=?",
        )
          .bind(fid, uid, sid)
          .first();
        if (!active) return new Response(null, { status: 403 });
        const [client, server] = Object.values(new WebSocketPair());
        this.ctx.acceptWebSocket(server, ["user:" + uid, "session:" + sid]);
        return new Response(null, { status: 101, webSocket: client });
      });
    }
    if (pathname === "/disconnect") {
      const tag = req.headers.get("X-Connection");
      if (!tag) return new Response(null, { status: 400 });
      for (const ws of this.ctx.getWebSockets()) {
        if (ws.readyState !== WebSocket.OPEN) continue;
        const tags = this.ctx.getTags(ws);
        if (!tags.length || tags.includes(tag)) {
          // The UI can clear the calendar before the transport finishes closing.
          try {
            ws.send("access");
          } catch {
            /* Peer already left. */
          }
          ws.close(4003, "Access changed");
        }
      }
      return json({});
    }
    if (pathname === "/reset") {
      for (const s of this.ctx.getWebSockets())
        s.close(4003, "Membership updated");
      await this.ctx.storage.deleteAll();
      return json({});
    }
    if (pathname === "/refresh") {
      this.notify("refresh");
      return json({});
    }
    if(pathname==="/private"){
      const {auth,body}=await req.json<{auth:Parameters<PrivateStore["handle"]>[0] & {fid:string;sid:string};body:Parameters<PrivateStore["handle"]>[1]}>();
      const res=this.ctx.storage.transactionSync(()=>this.locked.handle(auth,body,db.revision.get().revision));
      if (res.ok && ["pushSignal","pushKey", "pushSchedule", "pushOff"].includes(body.op))
        return this.push.configure(auth, body);
      if(res.ok && body.packet && ["activate","save","guardian","remove","replace","people","approve"].includes(body.op)) this.notify(body.op==="save"?"changed":"refresh");
      return res;
    }
    if(this.locked.active)return json({error:"Device required"},{status:423});
    if (pathname === "/export") {
      const rows = (table: string) =>
        this.ctx.storage.sql
          .exec("SELECT * FROM " + table)
          .toArray()
          .map((row) =>
            table === "history_start" ? row : this.codec.decode(table, row),
          );
      return json({
        version: 1,
        plans: rows("plans"),
        annual: rows("annual"),
        history: rows("history"),
        since: rows("history_start"),
        revision: db.revision.get().revision,
      });
    }
    const year = Number(pathname.split("/")[1]);
    if (req.method === "GET") {
      if (pathname.endsWith("/history")) {
        const before = searchParams.get("before");
        if (before !== null && !/^\d+$/.test(before))
          return json({}, { status: 400 });
        return json(db.history(year, before ? Number(before) : undefined));
      }
      const tag = '"' + db.revision.get().revision + '"';
      if (req.headers.get("If-None-Match") === tag)
        return new Response(null, { status: 304 });
      return json(db.read(year), { headers: { ETag: tag } });
    }
    const { patch, actor, people } = await req.json<{
      patch: any;
      actor: string;
      people: string[];
    }>();
    if (
      !validPatch(patch, year, people) ||
      patch.format !== 3 ||
      patch.upsert.some(
        (p: any) =>
          (p.time != null && typeof p.time !== "string") ||
          (p.variant != null && typeof p.variant !== "string") ||
          (p.url != null && typeof p.url !== "string") ||
          p.people?.length > 32 ||
          p.skip?.length > 366,
      )
    )
      return json({ error: "Invalid plan" }, { status: 400 });
    try {
      if(this.locked.active) return json({},{status:423});
      const revision = this.ctx.storage.transactionSync(() => {
        if (
          db.revision.get().revision !== patch.revision ||
          !db.write(year, patch, actor)
        )
          throw conflict;
        return db.revision.get().revision;
      });
      this.notify("changed");
      return json({ revision });
    } catch (e) {
      if (e === conflict) return json({}, { status: 409 });
      throw e;
    }
  }
  webSocketClose(ws: WebSocket, code: number) {
    if (code !== 1006) ws.close(1000);
  }
  webSocketMessage(ws: WebSocket) {
    ws.close(1008, "Receive only");
  }
}
