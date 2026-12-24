import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
import assert from "node:assert/strict";
import test from "node:test";

// Exercise workerd's real fetch validation. A Node mock alone can accept
// redirect modes that the deployed runtime rejects before contacting FCM.
test("Worker sends Web Push once and never follows a redirect", async () => {
  const bundle = await build({
    stdin: {
      contents: `
import {PushQueue} from "./apps/api/push.ts";
import {vault} from "./apps/api/privacy.js";
import {DurableObject} from "cloudflare:workers";
export class TestQueue extends DurableObject {
 async fetch(){
  const queue=new PushQueue(this.ctx.storage, vault("1".repeat(64),"test"));
  const id={uid:"member",device:"test",sid:"test",fid:"test"};
  const {publicKey}=await (await queue.configure(id,{op:"pushKey"})).json();
  const sub={endpoint:"https://fcm.googleapis.com/test",keys:{auth:"A".repeat(22),p256dh:publicKey}};
  const res=await queue.configure(id,{op:"pushSchedule",subscription:sub,ticks:[{token:"1".repeat(32),at:Math.floor(Date.now()/60000)*60000}]});
  if (!res.ok) return res;
  await queue.fire(()=>true);
  return Response.json({ok:true})
 }
 async alarm(){}
}
export default {fetch(req,env){return env.TEST.getByName("test").fetch(req)}}
`,
      resolveDir: process.cwd(),
    },
    platform: "node",
    target: "esnext",
    format: "esm",
    external: ["cloudflare:workers", "node:*"],
    bundle: true,
    write: false,
  });
  const sent = [];
  const worker = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "test",
          modules: true,
          script: bundle.outputFiles[0].text,
          compatibilityDate: "2026-12-01",
          compatibilityFlags: ["nodejs_compat"],
          durableObjects: { TEST: { className: "TestQueue", useSQLite: true } },
          outboundService: async (req) => {
            sent.push([
              req.method,
              req.url,
              req.headers.get("content-encoding"),
            ]);
            return new Response(null, {
              status: 307,
              headers: { location: "https://redirect.invalid/other" },
            });
          },
        },
      ],
    }),
  );
  try {
    const res = await worker.dispatchFetch("http://localhost/");
    assert.equal(res.status, 200);
    assert.deepEqual(sent, [
      ["POST", "https://fcm.googleapis.com/test", "aes128gcm"],
    ]);
  } finally {
    await worker.dispose();
  }
});
