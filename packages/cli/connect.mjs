import { randomBytes, createHash } from "node:crypto";
import {
  seal,
  unseal,
  makeDevice,
  saveDevice,
  loadDevice,
  pairingCode,
} from "../private/device.js";
import { read, store } from "./keychain.mjs";
const [family, uid, mode] = process.argv.slice(2);
if (!/^[0-9a-f-]{36}$/.test(family) || !uid || !/^[\w-]{1,128}$/.test(uid))
  throw Error("Use the command in Hourzo settings");
async function device(kind) {
  if (!read(family, kind))
    store(
      family,
      kind,
      await saveDevice(await makeDevice(family, uid, kind, true)),
    );
  return loadDevice(read(family, kind), family, uid, kind);
}
const codex = await device("codex"),
  recovery = await device("recovery");
const test = await seal(family, {
  revision: 1,
  devices: [codex.info, recovery.info],
  guardians: [],
});
await Promise.all([codex, recovery].map((d) => unseal(test, d)));
let token = read(family, "authorization");
if (!token || mode === "renew") {
  token = randomBytes(40).toString("hex");
  store(family, "authorization", token, mode === "renew");
}
const digest = createHash("sha256").update(token).digest("hex");
console.log(
  await pairingCode(family, codex.info),
  await pairingCode(family, recovery.info),
);
console.log(
  Buffer.from(
    JSON.stringify({
      family,
      uid,
      digest,
      codex: codex.info,
      recovery: recovery.info,
    }),
  ).toString("base64"),
);
