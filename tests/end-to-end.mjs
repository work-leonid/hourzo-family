import {checkWishes} from "./wishes-cloud.mjs";
import assert from "node:assert/strict";
import { account } from "./cloud.mjs";
import {
  makeDevice,
  saveDevice,
  loadDevice,
  seal,
  unseal,
  pairingCode,
} from "../packages/private/device.js";
import { privateSession } from "../packages/private/session.js";
import { fromExport } from "../packages/private/document.js";
import { createHash, randomUUID, randomBytes } from "node:crypto";
const owner = await account("TestOwner"),
  friend = await account("TestFriend");
const { id } = await owner("/families", {
  name: "Secret family",
  people: ["Secret member"],
});
const path = "/families/" + id;
const base = "http://127.0.0.1:8788/api" + path + "/";
const p = {
  id: randomUUID(),
  name: "Secret lesson",
  kind: 1,
  c: 0,
  a: 362,
  b: 370,
  note: "Secret note",
  time: "15:00",
  timeZone: "Asia/Baku",
};
const b = {
  id: randomUUID(),
  name: "Secret birthday",
  kind: 0,
  c: 0,
  a: 1,
  b: 1,
  annual: true,
};
await owner(
  path + "/2027",
  { format: 3, revision: 0, upsert: [p, b], remove: [] },
  200,
  "PATCH",
);
const raw = await owner(path + "/export");
const O = await makeDevice(id, owner.id, "browser");
const R = await makeDevice(id, owner.id, "recovery", true);
const C = await makeDevice(id, owner.id, "codex", true);
const F = await makeDevice(id, friend.id, "phone");
const M = await makeDevice(id, owner.id, "phone");
const T = await makeDevice(id, owner.id, "browser");
const V = await makeDevice(id, owner.id, "browser");
const next = fromExport(raw, [O.info, R.info, C.info]);
const packet = await seal(id, next);
assert.doesNotMatch(JSON.stringify(packet), /Secret|Baku|2027-12/);
assert.equal((await unseal(packet, R)).records.length, 2);
await assert.rejects(unseal(packet, F));
await assert.rejects(unseal({ ...packet, revision: 1000 }, O));
const connect = (who, d) => privateSession(base, d, who.id, who.transport);
const o = connect(owner, O),
  f = connect(friend, F),
  m = connect(owner, M),
  t = connect(owner, T),
  v = connect(owner, V);
await o.call({ op: "activate", packet });
await assert.rejects(m.call({op:"pushKey"}), {status:403});
await assert.rejects(connect(owner, R).call({op:"pushKey"}), {status:403});
const pushKey = await o.call({op:"pushKey"});
assert.deepEqual(Object.keys(pushKey), ["publicKey"]);
assert.match(pushKey.publicKey, /^B[\w-]{86}$/);
assert.deepEqual(await o.call({op:"pushKey"}), pushKey);
const registration = {
  op:"pushSchedule",
  subscription: {
    endpoint:"https://web.push.apple.com/Q/test",
    keys:{auth:randomBytes(16).toString("base64url"),p256dh:pushKey.publicKey},
  },
  ticks:[{at:Math.ceil(Date.now()/60000)*60000+86400000,token:randomBytes(16).toString("hex")}],
};
await assert.rejects(m.call(registration), {status:403});
await assert.rejects(o.call({...registration, ticks:[{at:1}]}), {status:400});
await o.call(registration);
await o.call({op:"pushOff"});
await owner(path + "/export", null, 423);
await owner(path + "/2027", null, 423);
await owner(path + "/2027/history", null, 423);
await owner(
  path + "/2027",
  { format: 3, revision: 2, upsert: [b], remove: [] },
  423,
  "PATCH",
);
assert.deepEqual((await owner(path)).people, []);
await assert.rejects(m.load(), { status: 403 });
const qr=crypto.randomUUID().replaceAll("-","");
await m.call({ op: "request", request: M.info, qr });
assert.deepEqual(await o.call({op:"requests",qr:"0".repeat(32)}),[]);
assert.equal((await o.call({op:"requests",qr})).length,1);
await assert.rejects(o.approve("AAAA-BBBB-1234"));
await o.approve(await pairingCode(id, M.info));
assert.equal((await m.load()).records.length, 2);
const invite = await owner(path + "/invite", {
  role: "member",
  email: friend.email,
});
await friend("/join", invite);
await f.call({ op: "request", request: F.info });
await o.approve(await pairingCode(id, F.info));
await t.call({ op: "request", request: T.info });
await assert.rejects(f.approve(await pairingCode(id, T.info)));
await o.change("guardian", friend.id);
await f.approve(await pairingCode(id, T.info));
assert.equal((await t.load()).name, "Secret family");
// A trusted family admin and the owner can each recover the other.
await owner(path + "/members", { userId: friend.id, role: "admin" });
const newPhone = await makeDevice(id, friend.id, "phone");
const phone = connect(friend, newPhone);
await phone.call({ op: "request", request: newPhone.info });
await o.approve(await pairingCode(id, newPhone.info));
assert.equal((await phone.load()).name, "Secret family");
const newBrowser = await makeDevice(id, owner.id, "browser");
const browser = connect(owner, newBrowser);
await browser.call({ op: "request", request: newBrowser.info });
await phone.approve(await pairingCode(id, newBrowser.info));
assert.equal((await browser.load()).records.length, 2);
await browser.change("guardian", friend.id);
const other = await makeDevice(id, owner.id, "phone");
await connect(owner, other).call({ op: "request", request: other.info });
await assert.rejects(phone.change("approve", other.info), { status: 403 });
assert.equal((await phone.load()).records.length, 2);
await o.change("remove", M.info.id);
await assert.rejects(m.load(), { status: 403 });
const emergency = connect(
  owner,
  await loadDevice(await saveDevice(R), id, owner.id, "recovery"),
);
await v.call({ op: "request", request: V.info });
await emergency.approve(await pairingCode(id, V.info));
assert.equal((await v.load()).people[0], "Secret member");
const token = randomBytes(40).toString("hex");
await owner(path + "/mac", {
  digest: createHash("sha256").update(token).digest("hex"),
});
const cli = privateSession(
  base,
  await loadDevice(await saveDevice(C), id, owner.id, "codex"),
  "Codex",
  (url, options) =>
    fetch(url, {
      ...options,
      headers: { ...options.headers, Authorization: "Bearer " + token },
    }),
);
const get = async (s, year) => (await s.transport(base + year)).json();
const current = await get(cli, 2027);
assert.equal(current.plans.length, 2);
assert.equal((await get(cli, 2028)).plans[0].a, -3);
const history = await get(cli, "2027/history");
assert.equal(history.entries[0].items[0].after.note, p.note);
const change = {
  method: "PATCH",
  body: JSON.stringify({
    format: 3,
    revision: current.revision,
    remove: [],
    upsert: [{ ...p, name: "Updated" }],
  }),
};
await o.load();
assert.equal((await cli.transport(base + "2027", change)).status, 200);
assert.equal((await o.transport(base + "2027", change)).status, 409);
assert.equal((await get(o, 2027)).plans[0].name, "Updated");
await checkWishes(o,f,owner,friend,cli,R);
await owner(path + "/members", { userId: friend.id, role: "remove" }, 409);
await o.change("exclude", friend.id);
await owner(path + "/members", { userId: friend.id, role: "remove" });
await assert.rejects(f.load(), { status: 403 });
await o.change("remove", C.info.id);
await assert.rejects(cli.load(), { status: 403 });
await owner(path, {}, 200, "DELETE");
console.log(
  "Encrypted migration, history, pairing, guardian recovery, emergency restore, Codex, conflict and revocation passed",
);
