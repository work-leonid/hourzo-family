import assert from "node:assert/strict";
import test from "node:test";
import { withTurnstile } from "../apps/api/turnstile.js";
import { installClearance } from "../apps/web/clearance.js";

const origin = "https://app.example.org";
const env = {
  ORIGIN: origin,
  SITE_ORIGIN: "https://example.org",
  TURNSTILE_SECRET: "test",
};
const auth = "/api/auth/sign-in/social";
function req(path, headers = {}, method = "POST") {
  return new Request(origin + path, {
    method,
    headers: { Origin: origin, ...headers },
  });
}
const server = withTurnstile({
  fetch(req) {
    assert.equal(req.headers.has("X-Hourzo-Turnstile"), false);
    return new Response("handled");
  },
});
test("OAuth requires successful Siteverify on the correct hostname and action", async (t) => {
  const pass = { "X-Hourzo-Turnstile": "example" };
  let data = { success: true, hostname: "example.org", action: "login" };
  const verify = t.mock.method(
    globalThis,
    "fetch",
    async (url, { body, redirect }) => {
      assert.equal(redirect, "manual");
      assert.equal(
        url,
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      );
      assert.equal(body.get("response"), "example");
      return Response.json(data);
    },
  );
  const status = async (path, headers) =>
    (await server.fetch(req(path, headers), env)).status;
  assert.equal(await status(auth), 403);
  assert.equal(
    await status(auth, { ...pass, Origin: "https://untrusted.example" }),
    403,
  );
  assert.equal(verify.mock.callCount(), 0);
  assert.equal(await status(auth, pass), 200);
  assert.equal(await status("/api/providers", pass), 403);
  data.action = "api";
  assert.equal(await status("/api/providers", pass), 204);
  assert.equal(await status(auth, pass), 403);
  data.action = "login";
  data.hostname = "wrong.example";
  assert.equal(await status(auth, pass), 403);
  data.hostname = "example.org";
  data.success = false;
  assert.equal(await status(auth, pass), 403);
});
test("CLI keys reach existing authorization only on calendar routes", async () => {
  for (const key of [
    "a".repeat(80),
    crypto.randomUUID() + crypto.randomUUID(),
  ]) {
    const headers = { Authorization: "Bearer " + key };
    for (const suffix of ["private", "2027", "2027/history"]) {
      const path = "/api/families/" + crypto.randomUUID() + "/" + suffix;
      assert.equal(
        (
          await server.fetch(
            req(path, headers, suffix === "private" ? "POST" : "GET"),
            env,
          )
        ).status,
        200,
      );
    }
    assert.equal(
      (await server.fetch(req("/api/me", headers), env)).status,
      403,
    );
  }
});
test("verification is disabled for local development", async () => {
  assert.equal((await server.fetch(req(auth), {})).status, 200);
  installClearance(undefined);
});
test("only an edge challenge can replay a browser write, once and with the original body", async (t) => {
  const site = env.SITE_ORIGIN;
  let onmessage;
  const calls = [];
  let blocked = false;
  const win = {
    addEventListener(name, cb) {
      onmessage = cb;
    },
    removeEventListener() {
      onmessage = undefined;
    },
    async fetch(input, init) {
      if (input === "/api/providers") {
        assert.equal(init.headers["X-Hourzo-Turnstile"], "valid");
        return new Response(null, { status: 204 });
      }
      calls.push(await input.text());
      if (blocked) return new Response(null, { status: 403 });
      return calls.length === 1
        ? new Response(null, {
            status: 403,
            headers: { "cf-mitigated": "challenge" },
          })
        : new Response(null, { status: 200 });
    },
  };
  const doc = {
    body: { append() {} },
    createElement() {
      return {
        style: {},
        setAttribute() {},
        contentWindow: {},
        append(frame) {
          this.frame = frame;
        },
        remove() {},
        showModal() {
          const source = this.frame.contentWindow;
          onmessage({
            origin: "https://other.example",
            source,
            data: { action: "api", token: "invalid" },
          });
          onmessage({
            origin: site,
            source: {},
            data: { action: "api", token: "invalid" },
          });
          onmessage({
            origin: site,
            source,
            data: { action: "api", token: "valid" },
          });
        },
      };
    },
  };
  Object.assign(globalThis, {
    window: win,
    document: doc,
    location: new URL(origin),
  });
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.location;
  });
  installClearance(site);
  const write = () =>
    win.fetch(origin + "/api/preferences", { method: "POST", body: "prefs" });
  assert.equal((await write()).status, 200);
  assert.deepEqual(calls, ["prefs", "prefs"]);
  blocked = true;
  assert.equal((await write()).status, 403);
  assert.equal(calls.length, 3);
});
