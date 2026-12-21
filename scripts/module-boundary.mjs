import { realpathSync, lstatSync } from "node:fs";
import { relative, sep } from "node:path";

export function checkSource(path) {
  const file = relative(process.cwd(), realpathSync(path));
  if (file.split(sep)[0].toLowerCase() === "private")
    throw Error("Server-only module in shared code");
}

export const sharedOnly = {
  name: "shared-only",
  setup(build) {
    build.onLoad({ filter: /.*/, namespace: "file" }, ({ path }) => {
      checkSource(path);
    });
  },
};

export function checkAsset(path) {
  if (lstatSync(path).isSymbolicLink()) throw Error("Linked static asset");
  checkSource(path);
  return true;
}
