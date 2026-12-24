// The server only knows random handles. Even the counts and local notification
// text stay inside a device-local, encrypted snapshot.
async function store(action) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("hourzo-alerts", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("plans");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("plans", "readwrite");
      const req = action(tx.objectStore("plans"));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export const clearAlerts = () => store((s) => s.clear());
export async function readAlerts() {
  const record = await store((s) => s.get("active"));
  if (!record) return null;
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: record.iv },
    record.key,
    record.data,
  );
  return JSON.parse(new TextDecoder().decode(data));
}
export async function writeAlerts(plan) {
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(plan)),
  );
  await store((s) => s.put({ key, iv, data }, "active"));
}

// A URL alone must never authorize a mutation. Only a native notification
// button creates a short-lived, single-use handoff to the unlocked app.
// Several banners can be tapped before the first window finishes unlocking.
// Update the small collection in a single read/write transaction per tap.
async function clicks(change) {
  let result;
  await store((s) => {
    const req = s.get("click");
    req.onsuccess = () => {
      const now = Date.now();
      // The previous worker stored one record at this key.
      const live = [req.result].flat().filter((item) => item?.expires > now);
      result = change(live, now);
      if (live.length) s.put(live.slice(-32), "click");
      else s.delete("click");
    };
    return req;
  });
  return result;
}
export async function recordClick(token, action) {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  await clicks((live, now) => {
    live.push({ token, action, nonce, expires: now + 60000 });
  });
  return nonce;
}
export async function consumeClick(token, nonce) {
  if (!nonce) return;
  return clicks((live) => {
    const index = live.findIndex(
      (item) => item.token === token && item.nonce === nonce,
    );
    if (index >= 0) return live.splice(index, 1)[0].action;
  });
}
