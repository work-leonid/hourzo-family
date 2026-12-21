import {
  makeDevice,
  loadDevice,
  saveDevice,
  pairingCode,
  unseal,
  seal,
  fingerprint,
} from "../../packages/private/device.js";
import { privateSession } from "../../packages/private/session.js";
import { fromExport } from "../../packages/private/document.js";

function database() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("hourzo-devices", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function localDevice(family, uid) {
  const db = await database();
  try {
    const key = family + "/" + uid;
    const candidate = await makeDevice(
      family,
      uid,
      matchMedia("(pointer:coarse)").matches ? "phone" : "browser",
    );
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("keys", "readwrite");
      const store = tx.objectStore("keys");
      const req = store.get(key);
      req.onsuccess = () => {
        if (!req.result) store.put(candidate, key);
      };
      tx.oncomplete = () => resolve(req.result || candidate);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function trusted(f, me) {
  const base = "/api/families/" + f.id + "/";
  const device = await localDevice(f.id, me.id);
  const session = privateSession(base, device, me.name);
  const code = await pairingCode(f.id, device.info);
  async function request() {
    await session.call({ op: "request", request: device.info });
    return code;
  }
  async function prepare() {
    const recovery = await makeDevice(f.id, me.id, "recovery", true);
    return saveDevice(recovery);
  }
  const file = (source) => loadDevice(source, f.id, me.id, "recovery");
  async function restore(source) {
    const key = await file(source);
    const old = privateSession(base, key, me.name);
    await old.load();
    await request();
    await old.approve(code);
    await session.load();
  }
  async function activate(raw, backup, mac) {
    const recovery = mac ? null : await file(backup);
    const roster = mac
      ? [device.info, mac.recovery, mac.codex]
      : [device.info, recovery.info];
    for (const d of roster)
      if (d.uid !== me.id || d.id !== (await fingerprint(f.id, d)))
        throw Error("Check your account");
    const next = fromExport(raw, roster);
    const packet = await seal(f.id, next);
    const verified = await unseal(packet, device);
    if (recovery) await unseal(packet, recovery);
    if (JSON.stringify(verified) !== JSON.stringify({ family: f.id, ...next }))
      throw Error("Migration check");
    await session.call({ op: "activate", packet });
    await session.load();
  }
  return { ...session, request, prepare, restore, activate, file, code };
}
