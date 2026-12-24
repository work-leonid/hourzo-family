import { seal, unseal, headers, pairingCode } from "./device.js";
import { modify, readYear, readHistory } from "./document.js";

export function privateSession(
  base,
  device,
  actor,
  send = globalThis.fetch,
  onVerified,
  initialDocument,
) {
  let doc = initialDocument;
  async function call(body) {
    const res = await send(base + "private", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", ...headers(device) },
      body: JSON.stringify(body),
    });
    if (!res.ok)
      throw Object.assign(Error("Hourzo (" + res.status + ")"), {
        status: res.status,
      });
    return res.json();
  }
  async function load() {
    const packet = await call({ op: "read", known: doc?.revision });
    if (!packet.unchanged && (!doc || packet.revision > doc.revision)) {
      const next = await unseal(packet, device);
      if (!doc || next.revision > doc.revision) {
        doc = next;
        onVerified?.(packet);
      }
    }
    return doc;
  }
  async function store(op, next, target, personal) {
    const packet = await seal(device.family, next);
    const verified = await unseal(packet, device);
    if (
      JSON.stringify({ family: device.family, ...next }) !==
      JSON.stringify(verified)
    )
      throw Error("Verification failed");
    const result = await call({ op, packet, target, personal });
    if (result.revision !== next.revision) throw Error("Revision mismatch");
    if (!doc || doc.revision < result.revision) doc = verified;
    onVerified?.(packet);
    return result;
  }
  async function change(op, target) {
    const old = await load();
    const next = { ...old, revision: old.revision + 1 };
    let id = target;
    if (op === "approve") {
      id = target.id;
      next.devices = [...old.devices, target];
    } else if (op === "remove")
      next.devices = old.devices.filter((d) => d.id !== target);
    else if (op === "exclude") {
      next.devices = old.devices.filter((d) => d.uid !== target);
      next.guardians = old.guardians.filter((uid) => uid !== target);
    } else if (op === "replace") {
      next.devices = [
        ...old.devices.filter((d) => d.kind !== "recovery"),
        target,
      ];
      id = target.id;
    } else if (op === "guardian") {
      next.guardians = old.guardians.includes(target)
        ? old.guardians.filter((x) => x !== target)
        : [...old.guardians, target];
    } else if (op === "people") {
      if (
        !target ||
        target.length > 40 ||
        old.people.includes(target) ||
        old.people.length >= 20
      )
        throw Error("Invalid name");
      next.people = [...old.people, target];
      id = undefined;
    } else throw Error("Unknown change");
    return store(op, next, id);
  }
  async function approve(code) {
    const requests = await call({ op: "requests" });
    for (const d of requests)
      if ((await pairingCode(device.family, d)) === code.trim().toUpperCase())
        return change("approve", d);
    throw Error("Invalid or expired code");
  }
  async function transport(url, options = {}) {
    if (!url.startsWith(base)) throw Error("Unexpected destination");
    const path = url.slice(base.length);
    const parts = /^(20\d\d)(\/history)?(?:\?before=(\d+))?$/.exec(path);
    if (!parts) throw Error("Unknown operation");
    const y = +parts[1];
    try {
      if (options.method === "PATCH") {
        const patch = JSON.parse(options.body);
        if (!doc || doc.revision !== patch.revision)
          return new Response(null, { status: 409 });
        const next = modify(doc, y, patch, actor);
        return Response.json(await store("save", next));
      }
      const data = await load();
      if (options.headers?.["If-None-Match"] === '"' + data.revision + '"')
        return new Response(null, { status: 304 });
      return Response.json(
        parts[2]
          ? readHistory(data, y, parts[3] ? +parts[3] : Infinity)
          : readYear(data, y),
      );
    } catch (e) {
      if (e.status) return new Response(null, { status: e.status });
      throw e;
    }
  }
  // The authenticated document already contains every year. Keep the editor
  // isolated from it and leave network reads to synchronization and writes.
  function calendarYear(year) {
    return structuredClone(readYear(doc, year));
  }
  return { call, load, change, approve, store, transport, device, calendarYear, current: () => doc };
}
