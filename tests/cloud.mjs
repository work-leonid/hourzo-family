import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
const origin = "http://127.0.0.1:8788";
export async function localCode(previous) {
  for (let n = 0; n < 80; n++) {
    const s = readFileSync(process.env.TEST_OTP_LOG, "utf8").slice(previous);
    const m = /Hourzo local code (\d{6})/.exec(s);
    if (m) return m[1];
    await delay(50);
  }
  throw Error("Local OTP delivery failed");
}
export async function account(name) {
  let cookie = "";
  async function request(
    path,
    body,
    status = 200,
    method = body ? "POST" : "GET",
    key,
  ) {
    const r = await fetch(origin + "/api" + path, {
      method,
      headers: {
        origin,
        ...(key ? { Authorization: "Bearer " + key } : { cookie }),
        "Content-Type": "application/json",
      },
      body: body && JSON.stringify(body),
    });
    if (r.headers.has("set-cookie"))
      cookie = r.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; ");
    const data = await r.text();
    assert.equal(r.status, status, method + " " + path + " " + r.status);
    return data && JSON.parse(data);
  }
  const email = name + crypto.randomUUID() + "@example.org";
  assert.equal(await request("/me"), null);
  const previous = readFileSync(process.env.TEST_OTP_LOG, "utf8").length;
  await request("/auth/email-otp/send-verification-otp", {
    email,
    type: "sign-in",
  });
  const otp = await localCode(previous);
  await request("/auth/sign-in/email-otp", { email, otp, name });
  request.file = async (path, method = "GET") =>
    fetch(origin + "/api" + path, {
      method,
      headers: { cookie, origin, "Content-Type": "application/pdf" },
      body: method === "POST" ? "%PDF-test" : undefined,
    });
  request.transport=(url,options)=>{
    assert.ok(url.startsWith(origin+"/api/"));
    return fetch(url,{...options,headers:{...options.headers,cookie,origin}});
  };
  request.email = email;
  request.id = (await request("/me")).id;
  request.socket = async (path) => {
    const { WebSocket } = await import("ws");
    const ws = new WebSocket(origin.replace("http", "ws") + "/api" + path, {
      headers: { cookie, origin },
      // Bound the TCP teardown wait after receiving the server close frame.
      closeTimeout: 1000,
    });
    await once(ws, "open");
    return ws;
  };
  return request;
}
if (import.meta.main) {
  const a = await account("Ada"),
    b = await account("Ben"),
    c = await account("Cam");
  const make = async (who) =>
    "/families/" +
    (await who("/families", { name: "Home", people: ["Ana", "Max"] })).id;
  const one = await make(a),
    two = await make(c);
  const y = one + "/2027";
  await c(y, null, 403);
  const upload = await a.file(one + "/files?name=test.pdf", "POST");
  assert.equal(upload.status, 200);
  const file = one + "/files/" + (await upload.json()).id;
  assert.equal((await c.file(file)).status, 403);
  assert.equal(await (await a.file(file)).text(), "%PDF-test");
  await c(one + "/export", null, 403);
  const invite = await a(one + "/invite", { role: "member", email: b.email });
  await b("/join", invite);
  await c("/join", invite, 410);
  await b(one + "/invite", { role: "admin" }, 403);
  await a(one + "/members", { userId: b.id, role: "admin" });
  const delegated = await b(one + "/invite", {
    role: "viewer",
    email: c.email,
  });
  await b(one + "/members", { userId: a.id, role: "remove" }, 403);
  await a(one + "/members", { userId: b.id, role: "member" });
  await c("/join", delegated, 410);
  const view = await a(one + "/invite", { role: "viewer", email: c.email });
  await c("/join", view);
  const event = {
    id: crypto.randomUUID(),
    name: "School",
    a: 20,
    b: 34,
    kind: 0,
    c: 2,
    people: ["Ana"],
  };
  const patch = { format: 3, revision: 0, remove: [], upsert: [event] };
  await c(y, patch, 403, "PATCH");
  assert.equal((await c.file(one + "/files?name=x.pdf", "POST")).status, 403);
  assert.equal((await c.file(file)).status, 200);
  const ws = await a.socket(one + "/live");
  const msg = once(ws, "message", { signal: AbortSignal.timeout(5000) });
  assert.equal((await b(y, patch, 200, "PATCH")).revision, 1);
  assert.equal(String((await msg)[0]), "changed");
  ws.terminate();
  assert.equal((await a(y)).plans[0].name, "School");
  assert.equal((await c(two + "/2027")).plans.length, 0);
  assert.equal((await a(y + "/history")).entries[0].actor, "Ben");
  const data = await a(one + "/export");
  assert.equal(data.plans[0].title, "School");
  assert.deepEqual(data.people, ["Ana", "Max"]);
  await a(y, patch, 409, "PATCH");
  await b(
    y,
    { ...patch, revision: 1, upsert: [{ ...event, people: ["Unknown"] }] },
    400,
    "PATCH",
  );
  assert.equal((await a(y)).revision, 1);
  await b(
    y,
    { ...patch, revision: 1, remove: [crypto.randomUUID()] },
    409,
    "PATCH",
  );
  assert.equal((await a(y)).revision, 1);
  const writeKey = await b(one + "/key", { scope: "write" });
  const birthday = {
    ...event,
    annual: true,
    name: "Birthday",
    a: 12,
    b: 12,
    category: 6,
    id: crypto.randomUUID(),
  };
  await b(
    y,
    { ...patch, revision: 1, upsert: [birthday] },
    200,
    "PATCH",
    writeKey.key,
  );
  assert.equal((await b(one + "/2028")).plans[0].name, "Birthday");
  assert.equal((await a(y + "/history")).entries[0].actor, "Codex · Ben");
  const { key } = await b(one + "/key", { scope: "read" });
  await b(y, null, 200, "GET", key);
  await b(y, patch, 403, "PATCH", key);
  await b(two + "/2027", null, 403, "GET", key);
  await a(one + "/members", { userId: b.id, role: "remove" });
  await b(y, null, 403);
  await b(y, null, 403, "GET", key);
  await a(one, {}, 200, "DELETE");
  await c(y, null, 403);
  await c(two, {}, 200, "DELETE");
  for (const who of [a, b, c]) await who("/account", {}, 200, "DELETE");
  console.log(
    "Hourzo accounts, invites, family isolation, roles, sync, conflict, history, keys and deletion passed",
  );
}
