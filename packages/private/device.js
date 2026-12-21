// Only used by end clients. No endpoint accepts a private key or a clear calendar.
import {
  GeneralEncrypt,
  generalDecrypt,
  generateKeyPair,
  exportJWK,
  importJWK,
  base64url,
} from "jose";
const alg = "ECDH-ES+A256KW",
  enc = "A256GCM";
const utf8 = new TextEncoder();
const digest = async (text) =>
  base64url.encode(
    new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text))),
  );
export async function fingerprint(family, d) {
  const { x, y } = d.pub;
  return digest(
    JSON.stringify(["hourzo-1", family, d.uid, d.kind, d.check, x, y]),
  );
}
export async function pairingCode(family, d) {
  const id = await fingerprint(family, d);
  if (id !== d.id) throw Error("Invalid pairing");
  return Array.from(base64url.decode(id).slice(0, 6), (x) =>
    x.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase()
    .match(/.{4}/g)
    .join("-");
}
export async function makeDevice(family, uid, kind, portable = false) {
  const pair = await generateKeyPair(alg, {
    crv: "P-256",
    extractable: portable,
  });
  const proof = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
  const pub = await exportJWK(pair.publicKey);
  const info = { pub, uid, kind, check: await digest(proof) };
  return {
    family,
    proof,
    info: { ...info, id: await fingerprint(family, info) },
    key: pair.privateKey,
  };
}
export async function saveDevice(d) {
  return JSON.stringify({ ...d, key: await exportJWK(d.key) });
}
export async function loadDevice(text, family, uid, kind) {
  const d = JSON.parse(text);
  if (
    d.family !== family ||
    d.info.uid !== uid ||
    d.info.kind !== kind ||
    d.info.check !== (await digest(d.proof)) ||
    d.info.id !== (await fingerprint(family, d.info)) ||
    !d.key.d
  )
    throw Error("Wrong recovery file");
  d.key = await importJWK(d.key, alg, { extractable: false });
  return d;
}
export function headers(device) {
  return { "X-Hourzo-Device": device.info.id, "X-Hourzo-Proof": device.proof };
}
export async function seal(family, doc) {
  const body = utf8.encode(JSON.stringify({ family, ...doc }));
  const zipped = await new Response(
    new Blob([body]).stream().pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer();
  const jwe = new GeneralEncrypt(new Uint8Array(zipped)).setProtectedHeader({
    alg,
    enc,
    typ: "hourzo-v1",
  });
  for (const d of doc.devices) {
    if (d.id !== (await fingerprint(family, d))) throw Error("Wrong device");
    const key = await importJWK(
      { kty: "EC", crv: "P-256", x: d.pub.x, y: d.pub.y },
      alg,
    );
    jwe.addRecipient(key).setUnprotectedHeader({ kid: d.id });
  }
  return {
    revision: doc.revision,
    devices: doc.devices,
    guardians: doc.guardians,
    jwe: await jwe.encrypt(),
  };
}
export async function unseal(packet, device) {
  const { jwe } = packet;
  const recipients = jwe.recipients.filter(
    (r) => r.header.kid === device.info.id,
  );
  const { plaintext, protectedHeader } = await generalDecrypt(
    { ...jwe, recipients },
    device.key,
    { keyManagementAlgorithms: [alg], contentEncryptionAlgorithms: [enc] },
  );
  if (protectedHeader.typ !== "hourzo-v1") throw Error("Invalid content");
  const doc = await new Response(
    new Blob([plaintext]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).json();
  if (
    doc.family !== device.family ||
    doc.revision !== packet.revision ||
    JSON.stringify(doc.devices) !== JSON.stringify(packet.devices) ||
    JSON.stringify(doc.guardians) !== JSON.stringify(packet.guardians) ||
    !doc.devices.some((d) => d.id === device.info.id)
  )
    throw Error("Invalid calendar");
  return doc;
}
