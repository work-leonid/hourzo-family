import { currencies } from "../../shared/currencies.js";
import { withTurnstile } from "./turnstile.js";
import {proof} from "./private";
import { vault } from "./privacy.js";
import { directory, type NameRow } from "./names";
import { familyFiles } from "./files";
import { authentication, isLocal } from "../../packages/auth";
export { FamilyCalendar } from "./calendar";
const json = Response.json;
const reject = (status = 403) => json({ error: status }, { status });
const token = () => crypto.randomUUID() + crypto.randomUUID();
const digest = async (value: string) =>
  Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  ).toString("hex");
const label = (s: unknown): s is string =>
  typeof s === "string" &&
  s === s.trim() &&
  s.length > 0 &&
  s.length <= 40 &&
  !/[\x00-\x1F]/.test(s);
const roles = ["admin", "member", "viewer"];
type Member = {
  id: string;
  name: string;
  role: string;
  userId: string;
  scope?: string;
};
async function connections(env: Env, uid: string) {
  const { results } = await env.DB.prepare(
    "SELECT familyId FROM membership WHERE userId=?",
  )
    .bind(uid)
    .all<{ familyId: string }>();
  return async (tag: string) => {
    await Promise.all(
      results.map(({ familyId }) =>
        env.CALENDARS.getByName(familyId).fetch(
          "https://calendar.internal/disconnect",
          { method: "POST", headers: { "X-Connection": tag } },
        ),
      ),
    );
  };
}
async function route(req: Request, env: Env) {
  const url = new URL(req.url),
    path = url.pathname,
    method = req.method;
  const local = isLocal(env);
  if (
    !local &&
    env.SITE_ORIGIN &&
    url.origin === env.SITE_ORIGIN.replace("https://", "https://www.")
  )
    return Response.redirect(env.SITE_ORIGIN + url.pathname + url.search, 301);
  const landing =
    !local && url.origin === env.SITE_ORIGIN && url.origin !== env.ORIGIN;
  const asset = (file: string) => env.ASSETS.fetch(new URL(file, url.origin));
  if (landing || (url.origin === env.ORIGIN && path === "/welcome")) {
    if (path === "/" || path === "/welcome") {
      const page = await asset("/landing.html");

      return new Response(
        (await page.text()).replaceAll(
          "/open-calendar",
          local ? "/" : env.ORIGIN + "/",
        ),
        { headers: { "Content-Type": "text/html;charset=utf-8" } },
      );
    }
    if (!["/brand.svg", "/landing.css", "/privacy.html"].includes(path))
      return reject(404);
  } else if (url.origin !== env.ORIGIN || (!local && url.protocol !== "https:"))
    return reject();
  if (!path.startsWith("/api/")) {
    if (method !== "GET" && method !== "HEAD") return reject(405);
    return asset(path === "/" ? "/index.html" : path);
  }
  if (
    !/^[a-f0-9]{64}$/.test(env.CALENDAR_KEY) ||
    !env.BETTER_AUTH_SECRET ||
    env.BETTER_AUTH_SECRET.length < 32
  )
    return reject(503);
  if (path === "/api/providers")
    return json({
      google: !!(env.GOOGLE_ID && env.GOOGLE_SECRET),

      email: local,
    });
  const origin = req.headers.get("Origin");
  const bearer = req.headers.get("Authorization");
  if (
    (origin && origin !== url.origin) ||
    (!origin && !bearer && method !== "GET")
  )
    return reject();
  if (path.startsWith("/api/auth/")) {
    const login = path.slice("/api/auth/".length);
    const allowed = [
      "sign-in/social",
      "callback/google",
      "sign-out",
      "get-session",
    ];
    if (local)
      allowed.push("email-otp/send-verification-otp", "sign-in/email-otp");
    if (!allowed.includes(login)) return reject(404);
    const auth = authentication(env);
    if (login === "sign-out" && method === "POST") {
      const current = await auth.api.getSession({ headers: req.headers });
      const response = await auth.handler(req);
      if (current && response.ok)
        await (
          await connections(env, current.user.id)
        )("session:" + current.session.id);
      return response;
    }
    return auth.handler(req);
  }
  const maxBytes=path.endsWith("/private")?12_000_000:1_000_000;
  if (
    method !== "GET" &&
    !path.endsWith("/files") &&
    (!req.headers.get("content-type")?.startsWith("application/json") ||
      Number(req.headers.get("content-length")) > maxBytes)
  )
    return reject(400);
  const sql = (s: string, ...args: unknown[]) =>
    env.DB.prepare(s).bind(...args);
  const match = path.match(/^\/api\/families\/([a-f0-9-]{36})(\/.*)?$/);
  const id = match?.[1] || "",
    action = match?.[2] || "";
  let member: Member | null = null;
  if (bearer) {
    if (
      !match ||
      (action!=="/private" && !/^\/20\d\d(\/history)?$/.test(action)) ||
      !bearer.startsWith("Bearer ")
    )
      return reject();
    member = await sql(
      `SELECT m.role,m.userId,u.name,k.scope FROM api_key k JOIN membership m USING(familyId,userId)
   JOIN user u ON u.id=m.userId WHERE k.familyId=? AND k.digest=? AND k.expires>?`,
      id,
      await digest(bearer.slice(7)),
      Date.now(),
    ).first<Member>();
    if (!member) return reject();
  }
  const session = bearer
    ? null
    : await authentication(env).api.getSession({ headers: req.headers });
  const user = session?.user;
  if (!member && !user?.emailVerified)
    return path === "/api/me" && method === "GET" ? json(null) : reject(401);
  const uid = user?.id ?? member!.userId;
  const post = method === "POST",
    get = method === "GET";
  const data = async () => {
    const body = await req.text();
    if (body.length > maxBytes) throw new SyntaxError();
    return JSON.parse(body) ?? {};
  };
  if(path==="/api/me"&&url.searchParams.get("section")==="logins"&&get&&session&&user?.emailVerified){
    const rows=await sql('SELECT createdAt, expiresAt, id FROM "session" WHERE userId=? ORDER BY createdAt DESC LIMIT 12',uid).all<{createdAt:string;expiresAt:string;id:string}>();
    return json(rows.results.map(row=>({at:row.createdAt,current:row.id===session.session.id})));
  }
  if (path === "/api/me" && get) {
    const [families, prefs] = await Promise.all([
      sql(
        "SELECT f.*,m.role FROM membership m JOIN family f ON m.familyId=f.id WHERE userId=? ORDER BY f.rowid",
        uid,
      ).all<NameRow & { role: string }>(),
      sql("SELECT value FROM preference WHERE userId=?", uid).first<string>("value"),
    ]);
    const box = vault(env.CALENDAR_KEY, "account/" + uid);
    let settings = {};
    if (prefs) {
      if (prefs.startsWith("v1.")) settings = box.open("preferences", prefs);
      else {
        settings = JSON.parse(prefs);
        const sealed = box.seal("preferences", settings);
        box.open("preferences", sealed);
        await sql(
          "UPDATE preference SET value=? WHERE userId=? AND value=?",
          sealed,
          uid,
          prefs,
        ).run();
      }
    }
    return json({
      id: uid,
      email: user!.email,
      name: user!.name,
      families: await Promise.all(
        families.results.map(async (f) => ({
          id: f.id,
          role: f.role,
          name: await directory(env, f.id).familyName(f),
        })),
      ),
      prefs: settings,
    });
  }
  if (path === "/api/preferences" && post) {
    const { lang, zone, firstDay, view, currency } = await data();
    if (
      (currency !== undefined && !currencies.includes(currency)) ||
      !["en", "ru"].includes(lang) ||
      ![0, 1].includes(firstDay) ||
      ![0, 1].includes(view) ||
      typeof zone !== "string"
    )
      return reject(400);
    try {
      if (zone !== "auto") new Intl.DateTimeFormat(lang, { timeZone: zone });
    } catch {
      return reject(400);
    }
    await sql(
      "INSERT OR REPLACE INTO preference VALUES(?,?)",
      uid,
      vault(env.CALENDAR_KEY, "account/" + uid).seal("preferences", {
        lang,
        zone,
        firstDay,
        view,
        currency,
      }),
    ).run();
    return json({});
  }
  if (path === "/api/families" && post) {
    const { name, people } = await data();
    if (
      !label(name) ||
      !Array.isArray(people) ||
      people.length > 20 ||
      new Set(people).size !== people.length ||
      !people.every(label)
    )
      return reject(400);
    const fid = crypto.randomUUID();
    if (
      (await sql(
        "SELECT COUNT(*) AS n FROM membership WHERE userId=? AND role='owner'",
        uid,
      ).first<number>("n"))! >= 10
    )
      return reject(429);
    const names = directory(env, fid);
    await env.DB.batch([
      names.insertFamily(name),
      sql("INSERT INTO membership VALUES(?,?,'owner')", fid, uid),
      ...people.map(names.insertPerson),
    ]);
    return json({ id: fid });
  }
  if (path === "/api/join" && post) {
    const { code } = await data();
    if (typeof code !== "string" || code.length !== 72) return reject(400);
    const recipient = await digest(user!.email.trim().toLowerCase());
    const result = await sql(
      `UPDATE invite SET accepted=? WHERE digest=? AND recipient=? AND expires>? AND accepted IS NULL
    AND NOT EXISTS (SELECT 1 FROM membership m WHERE m.userId=? AND m.familyId=invite.familyId)
    AND EXISTS (SELECT 1 FROM membership m WHERE m.userId=issuer AND m.familyId=invite.familyId AND (m.role='owner' OR (m.role='admin' AND invite.role!='admin'))) RETURNING familyId`,
      uid,
      await digest(code),
      recipient,
      Date.now(),
      uid,
    ).first<string>("familyId");
    return result ? json({ id: result }) : reject(410);
  }
  if (path === "/api/account" && method === "DELETE") {
    for(const row of (await sql("SELECT familyId FROM membership WHERE userId=?",uid).all<{familyId:string}>()).results){
      const store=env.CALENDARS.getByName(row.familyId);
      const probe=(op:string)=>store.fetch("https://calendar.internal/private",{method:"POST",body:JSON.stringify({auth:{uid},body:{op,target:uid}})});
      const status=await probe("status");
      if(!status.ok||((await status.json<{active:boolean}>()).active&&!(await probe("detached")).ok))return reject(409);
    }
    const disconnect = await connections(env, uid);
    const result = await sql(
      "DELETE FROM user WHERE id=? AND NOT EXISTS(SELECT 1 FROM membership WHERE userId=? AND role='owner')",
      uid,
      uid,
    ).run();
    if (!result.meta.changes) return reject(409);
    await disconnect("user:" + uid);
    return json({});
  }
  if (!match) return reject(404);
  member ??= await sql(
    "SELECT role,userId FROM membership WHERE familyId=? AND userId=?",
    id,
    uid,
  ).first<Member>();
  if (!member) return reject();
  const owner = member.role === "owner",
    admin = owner || member.role === "admin",
    write = member.role !== "viewer" && member.scope !== "read";
  if(action==="/joins"){
    if(!admin || !session || bearer)return reject();
    if(get){
      const rows=await sql(
        `SELECT j.id,j.joined,u.name,u.id AS userId FROM join_notice j
        JOIN user u ON u.id=j.newcomer WHERE j.familyId=? AND j.recipient=?
        ORDER BY j.joined DESC,j.rowid DESC LIMIT 1`,id,uid
      ).all();
      return json(rows.results);
    }
    if(!post)return reject(405);
    const {id:notice}=await data();
    if(typeof notice!=="string" || !/^[a-f0-9]{32}$/.test(notice))return reject(400);
    await sql("DELETE FROM join_notice WHERE id=? AND familyId=? AND recipient=?",notice,id,uid).run();
    return json({});
  }
  const calendar = env.CALENDARS.getByName(id);
  const call = (op: string, init?: RequestInit) =>
    calendar.fetch("https://calendar.internal" + op, init);
  const { people, insertPerson, familyName } = directory(env, id);
  async function locked(body:Record<string,unknown>){
    const members=body.op==="approve"||body.op==="requests"||body.op==="guardian"?
       (await sql("SELECT userId FROM membership WHERE familyId=?",id).all<{userId:string}>()).results.map(r=>r.userId):[];
    const auth={uid,fid:id,sid:session?.session.id,role:member!.role,cli:!!bearer,write,members,device:req.headers.get("X-Hourzo-Device")||"",proof:proof(req.headers.get("X-Hourzo-Proof")||"")};
    return call("/private",{method:"POST",body:JSON.stringify({auth,body})});
  }
  async function privateMode(){
    const status=await locked({op:"status"});
    if(!status.ok)throw Error("Calendar status unavailable");
    return (await status.json<{active:boolean}>()).active;
  }
  async function clearLabels(){
    await env.DB.batch([
      sql("UPDATE family SET name='Hourzo',sealed=NULL WHERE id=?",id),
      sql("DELETE FROM person WHERE familyId=?",id)
    ]);
  }
  if(action==="/private"&&post){
    const body=await data();
    const response=await locked(body);
    if(response.ok&&body.op==="activate")await clearLabels();
    return response;
  }
  if(action==="/mac"&&post&&!bearer&&write){
    const {digest:tag}=await data();
    if(typeof tag!=="string"||!/^[a-f0-9]{64}$/.test(tag))return reject(400);
    await sql("INSERT OR IGNORE INTO api_key VALUES(?,?,?,?,?)",tag,id,uid,"write",Date.now()+90*86400000).run();
    return json({});
  }
  if (action.startsWith("/files"))
    return env.FILES && !(await privateMode())
      ? familyFiles(req, env.FILES, id, action, write)
      : reject(404);
  if (!action && get) {
    const members = (
      await sql(
        "SELECT u.name,m.userId,m.role FROM membership m JOIN user u ON u.id=m.userId WHERE m.familyId=?",
        id,
      ).all()
    ).results;
    const active=await privateMode();
    const labels=await people();
    if(active&&labels.length)await clearLabels();
    return json({
      members, people: active ? [] : labels, files: !active && !!env.FILES, active,
    });
  }
  if (!action && owner && method === "DELETE") {
    await sql("DELETE FROM family WHERE id=?", id).run();
    await call("/reset");
    if (!env.FILES) return json({});
    const files = await env.FILES.list({ prefix: id + "/" });
    if (files.objects.length)
      await env.FILES.delete(files.objects.map((x) => x.key));
    return json({});
  }
  if (action === "/export" && owner && get) {
    const response=await call(action);
    if(!response.ok)return response;
    const exported=await response.json<Record<string,unknown>>();
    return json({
      ...exported,
      people: await people(),
      family: await familyName(
        (await sql(
          "SELECT id,name,sealed FROM family WHERE id=?",
          id,
        ).first<NameRow>())!,
      ),
    });
  }
  if (
    action === "/live" &&
    get &&
    origin === url.origin &&
    req.headers.get("Upgrade") === "websocket"
  )
    return call("/live", {
      headers: {
        Upgrade: "websocket",
        "X-User": uid,
        "X-Session": session!.session.id,
        "X-Family": id,
      },
    });
  if (action === "/people" && admin && post) {
    if(await privateMode())return reject(423);
    const { name } = await data();
    if (!label(name) || (await people()).length >= 20) return reject(400);
    const result = await insertPerson(name).run();
    if (!result.meta.changes) return reject(409);
    return call("/refresh");
  }
  if (action === "/invite" && admin && post) {
    const { role, email } = await data();
    if (!roles.includes(role) || (!owner && role === "admin")) return reject();
    const address = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
      return reject(400);
    const code = token();
    // One outstanding grant per family and address. Replacing it invalidates
    // the earlier link in the same transaction, including after a role change.
    const issued = await sql(
      `INSERT INTO invite(digest,familyId,role,expires,issuer,recipient)
       SELECT ?,?,?,?,?,?
       WHERE NOT EXISTS (SELECT 1 FROM membership m JOIN user u ON u.id=m.userId
         WHERE m.familyId=? AND lower(u.email)=?)
       AND EXISTS (SELECT 1 FROM membership WHERE familyId=? AND userId=?
         AND (role='owner' OR (role='admin' AND ?!='admin')))
       ON CONFLICT(familyId,recipient) DO UPDATE SET digest=excluded.digest,
         role=excluded.role,expires=excluded.expires,issuer=excluded.issuer
       WHERE invite.issuer=excluded.issuer OR invite.expires<=? OR ?=1`,
      await digest(code),
      id,
      role,
      Date.now() + 7 * 86400000,
      uid,
      await digest(address),
      id,
      address,
      id,
      uid,
      role,
      Date.now(),
      +owner,
    ).run();
    if (!issued.meta.changes) return reject(409);
    return json({ code });
  }
  if (action === "/invite" && admin && method === "DELETE") {
    await sql(
      "DELETE FROM invite WHERE familyId=? AND (issuer=? OR ?=1)",
      id,
      uid,
      +owner,
    ).run();
    return json({});
  }
  if (action === "/members" && admin && post) {
    const { userId, role } = await data();
    if (
      userId === uid ||
      typeof userId !== "string" ||
      (!roles.includes(role) && role !== "remove") ||
      (!owner && role === "admin")
    )
      return reject();
    if(role==="remove"&&await privateMode()&&!(await locked({op:"detached",target:userId})).ok)return reject(409);
    const where =
      " WHERE familyId=? AND userId=? AND role!='owner' AND (role!='admin' OR ?=1)";
    const result = await (
      role === "remove"
        ? sql("DELETE FROM membership" + where, id, userId, +owner)
        : sql("UPDATE membership SET role=?" + where, role, id, userId, +owner)
    ).run();
    if (!result.meta.changes) return reject();
    return call("/disconnect", {
      method: "POST",
      headers: { "X-Connection": "user:" + userId },
    });
  }
  if (action === "/key" && post) {
    const { scope } = await data();
    if (scope !== "read" && !(scope === "write" && write)) return reject();
    const key = token();
    await sql(
      "INSERT INTO api_key VALUES(?,?,?,?,?)",
      await digest(key),
      id,
      uid,
      scope,
      Date.now() + 90 * 86400000,
    ).run();
    return json({ key });
  }
  if (action === "/key" && method === "DELETE") {
    await sql(
      "DELETE FROM api_key WHERE familyId=? AND userId=?",
      id,
      uid,
    ).run();
    return json({});
  }
  if (/^\/20\d\d(\/history)?$/.test(action)) {
    if (get)
      return call(action + url.search, {
        headers: { "If-None-Match": req.headers.get("If-None-Match") || "" },
      });
    if (write && method === "PATCH" && action.length === 5) {
      const actor = bearer ? "Codex · " + member.name : user!.name;
      return call(action, {
        method,
        body: JSON.stringify({
          patch: await data(),
          people: await people(),
          actor,
        }),
      });
    }
  }
  return reject();
}
const worker = {
  async fetch(req: Request, env: Env) {
    try {
      const res = await route(req, env);
      if (res.status === 101) return res;
      const out = new Response(res.body, res);
      out.headers.set(
        "Permissions-Policy",
        "camera=(), microphone=(), geolocation=()",
      );
      out.headers.set("Cache-Control", "private, no-store");
      if (req.url.startsWith("https://"))
        out.headers.set("Strict-Transport-Security", "max-age=31536000");
      out.headers.set("X-Content-Type-Options", "nosniff");
      out.headers.set("Referrer-Policy", "no-referrer");
      out.headers.set(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' " +
          env.ORIGIN.replace(/^http/, "ws") +
          "; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
      );
      return out;
    } catch (e) {
      if (e instanceof SyntaxError) return reject(400);
      console.error(e instanceof Error ? e.name : "Internal error");
      return reject(500);
    }
  },
} satisfies ExportedHandler<Env>;

export default withTurnstile(worker);
