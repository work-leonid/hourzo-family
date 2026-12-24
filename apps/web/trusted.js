import { taskPhotos } from "../../packages/private/task-photos.js";
import { resumeCalendar } from "./offline-calendar.js";
import { offlinePlanner } from "./offline-planner.js";
import { offlineEnabled, forgetOffline } from "./offline.js";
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
import { archive } from "./archive.js";
import { wishStore } from "../../packages/private/wishes.js";
import { fromExport } from "../../packages/private/document.js";

function database() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("hourzo-devices", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("keys");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function localDevice(family, uid, existingOnly = false) {
  const db = await database();
  try {
    const key = family + "/" + uid;
    const existing = await new Promise((resolve, reject) => {
      const req = db.transaction("keys").objectStore("keys").get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (existing || existingOnly) return existing;
    // Check again inside the write transaction in case another tab paired.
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
export async function restoreOffline(identity) {
  const device = await localDevice(identity.family,identity.uid);
  if(!offlineEnabled(device)) throw Error("Offline access unavailable");
  const cache = archive(device);
  const data = await cache.draft("identity");
  if (!data || data.id!==identity.id || data.until<=Date.now() || data.me.id!==identity.uid ||
      data.me.families[0].id!==identity.family) throw Error("Offline access expired");
  const doc = await cache.latest();
  const f=data.me.families[0];
  data.details.people=doc.people;
  f.name=doc.name;
  return {...data,session:await trusted(f,data.me,doc)};
}
// Only warm an already paired browser for the authenticated family. Both
// envelopes still require independent server authorization and verification.
export async function warmSession(f, me) {
  const device = await localDevice(f.id, me.id, true);
  if (!device) return;
  // A local revision is just a hint. load() must still see a successful
  // authenticated read before the document is handed to the UI.
  const snapshot = offlineEnabled(device) ? await archive(device).latest().catch(()=>undefined) : undefined;
  const session = await trusted(f, me, snapshot, device);
  const document = session.load();
  document.catch(() => {});
  const planner = f.role !== "viewer"
    ? session.wishes.loadWithDocument(document).catch(() => null) : null;
  return {session, document, planner};
}
export async function trusted(f, me, initialDocument = undefined, existing = undefined) {
  const base = "/api/families/" + f.id + "/";
  const device = existing ?? await localDevice(f.id, me.id);
  const cache = archive(device);
  const session = privateSession(
    base,
    device,
    me.name,
    async (...args) => {
      const res = await globalThis.fetch(...args);
      if ([401,403].includes(res.status) && offlineEnabled(device)) forgetOffline();
      return res;
    },
    (packet) =>
      cache
        .save(packet)
        .catch(() => window.dispatchEvent(new Event("hourzo-backup-error"))),
    initialDocument,
  );
  async function ideas(change) {
    const doc = await session.load();
    let items = doc.ideas || [];
    if (!change) return items;
    if (f.role === "viewer") throw Error("Read only");
    if (change.remove) items = items.filter((i) => i.id !== change.remove);
    else {
      if (
        !change.text?.trim() ||
        change.text.length > 120 ||
        items.length >= 500
      )
        throw Error("Invalid idea");
      items = [
        { id: crypto.randomUUID(), text: change.text, by: me.name },
        ...items,
      ];
    }
    await session.store("save", {
      ...doc,
      ideas: items,
      revision: doc.revision + 1,
    });
    return items;
  }
  const code = await pairingCode(f.id, device.info);
  async function request(qr) {
    await session.call({ op: "request", request: device.info, qr });
    return code;
  }
  async function prepare() {
    const recovery = await makeDevice(f.id, me.id, "recovery", true);
    return saveDevice(recovery);
  }
  const file = (source) => loadDevice(source, f.id, me.id, "recovery");
  const photos = taskPhotos(session.call, cache.photo, () => offlineEnabled(device));
  const wishes = wishStore(session, f.role === "viewer", me.name, photos);
  wishes.composerDraft = cache.draft;
  const resume = navigator.locks && offlinePlanner(wishes, session, cache, f.role === "viewer", () => offlineEnabled(device),
      (state, useServer) => window.dispatchEvent(new CustomEvent("hourzo-planner-sync",{detail:{state,useServer}})));
  async function restore(source) {
    const key = await file(source);
    const old = privateSession(base, key, me.name);
    await old.load();
    await request();
    await old.approve(code);
    await session.load();
    // A legacy personal packet may still require its original file.
    const { packet, locked } = await wishes.load();
    if (locked && packet.devices.some(d => d.id === key.info.id))
      await wishes.recover(source);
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
  return {
    ...session,
    wishes,
    resume,
    resumeCalendar(notify) {
      if (f.role !== "viewer")
        resumeCalendar(
          archive(device),
          session,
          base,
          () => globalThis.planimo?.activeYear?.(),
          notify,
        );
    },
    ideas,
    snapshots: cache.snapshots,
    draft: cache.draft,
    request,
    prepare,
    restore,
    activate,
    file,
    code,
  };
}
