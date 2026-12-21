// Preserve the standalone file:// version without loading modules over HTTP.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const { outputFiles } = await build({
  entryPoints: ["client/main.js"],
  bundle: true,
  write: false,
  format: "iife",
});
const html = readFileSync("client/index.html", "utf8")
  .replace(
    /<link [^>]*(controls|calendar)\.css"\s*\/?\s*>/g,
    (_, name) =>
      "<style>" +
      readFileSync(`client/styles/${name}.css`, "utf8") +
      "</style>",
  )
  .replace(
    /<script type="module" src="\/client\/main.js"><\/script>/,
    () => "<script>" + outputFiles[0].text + "</script>",
  );
writeFileSync(process.argv[2] ?? "index.html", html);
