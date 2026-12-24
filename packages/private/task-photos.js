import { CompactEncrypt, compactDecrypt, base64url } from "jose";

// The key travels only inside the personal planner envelope. The server and
// the device cache hold the same opaque, immutable attachment ciphertext.
const digest = async (text) =>
  base64url.encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
  );
const ids = (planner) =>
  new Set(
    (planner?.items || []).flatMap((item) =>
      [item, ...(item.entries || [])]
        .flatMap((owner) => [
          ...(owner.photos || []),
          ...(owner.files || []).flatMap((file) => file.parts),
        ])
        .map((part) => part.id),
    ),
  );

export function taskPhotos(call, cache, enabled) {
  const loading = new Map();
  const synced = new Map();
  const ready = new Set();
  async function fetchPhoto(id) {
    const local = await cache(id).catch(() => null);
    if (local && (await digest(local)) === id)
      return { data: local, cached: true };
    const data = await call({ op: "readTaskPhoto", id });
    if (typeof data !== "string" || (await digest(data)) !== id)
      throw Error("Invalid photo");
    const cached = await cache(id, data).then(
      () => true,
      () => false,
    );
    return { data, cached };
  }
  function get(id) {
    if (!loading.has(id))
      loading.set(
        id,
        fetchPhoto(id).finally(() => loading.delete(id)),
      );
    return loading.get(id).then((result) => {
      if (result.cached) ready.add(id);
      return result;
    });
  }
  async function create(bytes) {
    const key = crypto.getRandomValues(new Uint8Array(32));
    const data = await new CompactEncrypt(bytes)
      .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
      .encrypt(key);
    const id = await digest(data);
    await cache(id, data);
    ready.add(id);
    return { id, key: base64url.encode(key) };
  }
  async function bytes(photo) {
    const { data, cached } = await get(photo.id);
    const { plaintext } = await compactDecrypt(
      data,
      base64url.decode(photo.key),
      {
        keyManagementAlgorithms: ["dir"],
        contentEncryptionAlgorithms: ["A256GCM"],
      },
    );
    return { plaintext, cached };
  }
  async function createFile(file) {
    if (!file.size || file.size > 10000000) throw Error("File limit");
    const parts = [];
    for (let i = 0; i < file.size; i += 400000)
      parts.push(
        await create(
          new Uint8Array(await file.slice(i, i + 400000).arrayBuffer()),
        ),
      );
    return { name: file.name, size: file.size, parts };
  }
  async function readFile(file) {
    const chunks = [];
    for (const part of file.parts) chunks.push((await bytes(part)).plaintext);
    const blob = new Blob(chunks, {
      type: /\.pdf$/i.test(file.name)
        ? "application/pdf"
        : "application/octet-stream",
    });
    if (blob.size !== file.size) throw Error("Incomplete attachment");
    return blob;
  }
  async function read(photo) {
    const { plaintext, cached } = await bytes(photo);
    return {
      src:
        "data:image/jpeg;base64," +
        base64url.encode(plaintext).replaceAll("-", "+").replaceAll("_", "/"),
      cached: cached && enabled(),
    };
  }
  async function prepare(before, after) {
    const old = ids(before),
      current = ids(after);
    const added = [...current].filter((id) => !old.has(id));
    const removed = [...old].filter((id) => !current.has(id));
    for (const id of added) {
      if (synced.get(id) > Date.now() - 86400000) continue;
      const data = await cache(id);
      if (!data || (await digest(data)) !== id)
        throw Error("Missing local photo");
      await call({ op: "putTaskPhoto", id, data });
      synced.set(id, Date.now());
    }
    return { added, removed };
  }
  function committed({ added, removed }) {
    for (const id of added) synced.delete(id);
    for (const id of removed) {
      ready.delete(id);
      cache(id, null).catch(() => {});
    }
  }
  // Only prefetch when the owner has opted into offline access.
  let queue = new Set(),
    warming = false;
  async function warm(planner) {
    if (!enabled()) return;
    queue = ids(planner);
    if (warming) return;
    warming = true;
    try {
      while (queue.size && enabled()) {
        const id = queue.values().next().value;
        queue.delete(id);
        if (ready.has(id)) continue;
        try {
          await get(id);
        } catch (e) {
          if (e instanceof TypeError) break;
        }
      }
    } finally {
      warming = false;
    }
  }
  return {
    create,
    read,
    createFile,
    readFile,
    prepare,
    committed,
    warm,
    enabled,
  };
}
