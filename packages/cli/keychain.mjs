import { spawnSync } from "node:child_process";
import { Buffer } from "node:buffer";
const service = "com.hourzo.calendar";
function account(id, kind) {
  if (
    !/^[a-f0-9-]{36}$/.test(id) ||
    !["recovery", "codex", "authorization"].includes(kind)
  )
    throw Error("Invalid device");
  return id + "." + kind;
}
export function read(id, kind) {
  const r = spawnSync(
    "/usr/bin/security",
    ["find-generic-password", "-s", service, "-a", account(id, kind), "-w"],
    { encoding: "utf8" },
  );
  if (r.status === 44) return null;
  if (r.status !== 0) throw Error("Keychain unavailable");
  return Buffer.from(r.stdout.trim(), "base64url").toString("utf8");
}
export function store(id, kind, value, replace = false) {
  const encoded = Buffer.from(value).toString("base64url");
  // The key is never part of a command line, an environment variable or a log.
  const r = spawnSync("/usr/bin/security", ["-i"], {
    input:
      "add-generic-password " +
      (replace ? "-U " : "") +
      "-s " +
      service +
      " -a " +
      account(id, kind) +
      " -w " +
      encoded +
      "\n",
  });
  if (r.status !== 0 || read(id, kind) !== value)
    throw Error("Keychain write failed");
}
