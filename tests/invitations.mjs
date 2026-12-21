import { once } from "node:events";
import assert from "node:assert/strict";
import { account } from "./cloud.mjs";

const owner = await account("Owner");
const editor = await account("Editor");
const reader = await account("Reader");
const family =
  "/families/" + (await owner("/families", { name: "Test", people: [] })).id;
const invite = (role, who = editor) =>
  owner(family + "/invite", { role, email: who.email.toUpperCase() });
const watchClose = async (who) => {
  const ws = await who.socket(family + "/live");
  const notice = once(ws, "message", { signal: AbortSignal.timeout(3000) });
  const closed = once(ws, "close", { signal: AbortSignal.timeout(5000) });
  return async () => {
    assert.equal(String((await notice)[0]), "access");
    assert.equal((await closed)[0], 4003);
  };
};
await owner(family + "/invite", { role: "member" }, 400);
await owner(family + "/invite", { role: "viewer", email: "invalid" }, 400);
const join = (who, link, status = 200) => who("/join", link, status);
const role = async (who) =>
  (await who("/me")).families.find((f) => family === "/families/" + f.id)?.role;
const revoked = await invite("member");
const second = await invite("viewer", reader);
await owner(family + "/invite", {}, 200, "DELETE");
await join(editor, revoked, 410);
await join(reader, second, 410);
assert.equal(await role(editor), undefined);
const initial = await invite("admin");
const live = await invite("member");
await join(editor, initial, 410);
await join(reader, live, 410);
assert.equal(await role(reader), undefined);
await join(owner, live, 410);
assert.deepEqual(await owner(family+"/joins"),[]);
await join(editor, live);
const [notice]=await owner(family+"/joins");
assert.equal(notice.userId,editor.id);
assert.ok(notice.joined);
await editor(family+"/joins",undefined,403);
await editor(family+"/joins",{id:notice.id},403);
await owner(family+"/joins",{id:notice.id});
assert.deepEqual(await owner(family+"/joins"),[]);
assert.equal(await role(editor), "member");
await join(reader, live, 410);
await owner(family + "/invite", { role: "admin", email: editor.email }, 409);
const downgraded = await watchClose(editor);
const key = await editor(family + "/key", { scope: "write" });
await owner(family + "/members", { userId: editor.id, role: "viewer" });
console.log("Checking downgrade");
await downgraded();
await editor(family + "/2027", null, 403, "GET", key.key);
await editor(family + "/key", { scope: "write" }, 403);
await editor(family + "/invite", { role: "viewer" }, 403);
const removed = await watchClose(editor),
  removed2 = await watchClose(editor);
const ownerSocket = await owner.socket(family + "/live");
await owner(family + "/members", { userId: editor.id, role: "remove" });
console.log("Checking removal");
await Promise.all([removed(), removed2()]);
assert.equal(ownerSocket.readyState, 1);
ownerSocket.terminate();
await editor(family + "/2027/history", null, 403);
const shared = await invite("viewer", reader);
const results = await Promise.allSettled([
  join(reader, shared),
  join(reader, shared),
]);
assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
assert.equal(results.find((r) => r.status === "rejected").reason.actual, 410);
assert.deepEqual([await role(reader), await role(editor)].sort(), [
  "viewer",
  undefined,
]);
await owner(family + "/invite", {}, 200, "DELETE");
assert.equal((await owner(family)).members.length, 2);
const loggedOut = await watchClose(reader);
await reader("/auth/sign-out", {});
console.log("Checking logout");
await loggedOut();
await owner(family, {}, 200, "DELETE");
for (const who of [owner, editor]) await who("/account", {}, 200, "DELETE");
console.log(
  "Email binding, role replacement, socket closure on logout/removal/downgrade, invite revocation, single use, simultaneous acceptance, downgrade, removal and key expiry on role change passed",
);
