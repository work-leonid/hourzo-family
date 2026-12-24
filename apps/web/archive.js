import { seal, unseal } from "../../packages/private/device.js";
import { readYear } from "../../packages/private/document.js";

// Snapshots use the already verified encrypted packet. Drafts are sealed only
// to this browser. No account tokens, key material or event text in the index.
export function archive(device) {
  const scope = device.family + "/" + device.info.id + "/";
  async function access(key, change, list = false) {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("hourzo-archive", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("copies");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("copies", change ? "readwrite" : "readonly");
        const store = tx.objectStore("copies");
        const req = list
          ? store.getAllKeys(
              IDBKeyRange.bound(scope + key + "2000", scope + key + "2099"),
            )
          : store.get(scope + key);
        let result;
        req.onsuccess = () => {
          result = req.result;
          if (change) {
            result = change(result);
            if (result == null) store.delete(scope + key);
            else store.put(result, scope + key);
          }
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
  async function save(packet) {
    await access("verified", (old = []) =>
      old.some((x) => x.packet.revision === packet.revision)
        ? old
        : [{ at: Date.now(), packet }, ...old]
            .sort((a, b) => b.packet.revision - a.packet.revision)
            .slice(0, 3),
    );
  }
  async function snapshots() {
    const copies = (await access("verified")) || [];
    return copies.map(({ at, packet }) => ({
      at,
      revision: packet.revision,
      read: async (y) => readYear(await unseal(packet, device), y).plans,
    }));
  }
  async function queuedYears() {
    const keys = await access("draft/", undefined, true);
    return keys
      .map((key) => key.slice((scope + "draft/").length))
      .filter((key) => /^20[0-9]{2}$/.test(key))
      .map(Number);
  }
  const versions = new Map();
  async function draft(y, data) {
    const key = "draft/" + y;
    if (data === null) {
      if (!versions.has(key)) return;
      await access(key, (old) =>
        old?.jwe.tag === versions.get(key) ? null : old,
      );
      versions.delete(key);
      return;
    }
    if (data) {
      const packet = await seal(device.family, {
        devices: [device.info],
        guardians: [],
        revision: data.revision,
        data,
      });
      await unseal(packet, device);
      const stored = await access(key, (old) =>
        old?.jwe.tag === versions.get(key) ? packet : old,
      );
      if (stored?.jwe.tag !== packet.jwe.tag)
        throw Error("Another tab has pending changes");
      versions.set(key, packet.jwe.tag);
      return;
    }
    const packet = await access(key);
    if (!packet) return null;
    const verified = await unseal(packet, device);
    versions.set(key, packet.jwe.tag);
    return verified.data;
  }
  async function latest() {
    const [copy] = (await access("verified")) || [];
    if (!copy) throw Error("Missing calendar snapshot");
    return unseal(copy.packet, device);
  }
  function photo(id, data) {
    return access("photo/" + id, data === undefined ? undefined : () => data);
  }
  return { save, snapshots, draft, latest, queuedYears, photo };
}
