import { read } from "./keychain.mjs";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const family = process.argv[2];
const backup = read(family, "recovery");
if (!backup || JSON.parse(backup).family !== family)
  throw Error("No emergency key in Keychain");
const path = join(
  homedir(),
  "Downloads",
  "Hourzo-recovery-" + family + ".json",
);
writeFileSync(path, backup, { mode: 0o600, flag: "wx" });
console.log("Private emergency key. Keep offline or delete after use.", path);
