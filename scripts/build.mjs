import { checkAsset, sharedOnly } from "./module-boundary.mjs";
import { build } from "esbuild";
import {
  readFileSync as read,
  writeFileSync as write,
  cpSync,
  rmSync,
  mkdirSync,
} from "node:fs";
import { english } from "../packages/i18n/en.mjs";
mkdirSync("dist", { recursive: true });
for (const file of ["reminders.js","_redirects", "_headers", "robots.txt", "verify.html"])
  rmSync("dist/" + file, { force: true });
cpSync("apps/web/public", "dist", { recursive: true, filter: checkAsset });
checkAsset("client/styles/controls.css");
write("dist/app.css", read("client/styles/controls.css","utf8") + read("apps/web/public/app.css","utf8"));
cpSync("apps/landing", "dist", { recursive: true, filter: checkAsset });
cpSync("client/styles/calendar.css", "dist/calendar.css", { filter: checkAsset });
const html = read("client/index.html", "utf8")
  .split("<header>")[1]
  .split("<script")[0]
  .replace("<h1>Наш год</h1>", "<h1>Hourzo</h1>")
  .replace(
    '<div id="options" hidden>',
    '<div id="options" hidden><button id="account">Семья и настройки</button><hr />',
  );
english["Семья и настройки"] = "Family settings";
for (const lang of ["ru", "en"]) {
  const fragment = "<header>" + html;
  write(
    "dist/" + lang + ".html",
    lang === "ru"
      ? fragment
      : fragment
          .replace(
            /Пропускать каникулы и\s+праздники/,
            "Пропускать каникулы и праздники",
          )
          .replace(/(?<=>)[^<>]+(?=<)|"[^"]*"/g, (t) => {
            const key = t.startsWith('"') ? t.slice(1, -1) : t.trim();
            return english[key] ? t.replace(key, english[key]) : t;
          }),
  );
  await build({
    entryPoints: ["client/main.js"],
    outfile: "dist/" + lang + ".js",
    bundle: true,
    charset: "utf8",
    format: "esm",
    plugins: [
      sharedOnly,
      {
        name: "calendar-locale",
        setup(b) {
          b.onLoad({ filter: /\/(client|shared)\/.*\.js$/ }, ({ path }) => {
            let contents = read(path, "utf8");
            if (path.endsWith("/shared/local.js"))
              return {
                contents:
                  "export const household=[], demo=()=>[], legacyTopic=()=>4;",
              };
            if (lang === "en")
              contents = contents.replace(/"([^"\n]*)"/g, (s, key) =>
                key === "ru"
                  ? '"en"'
                  : Object.hasOwn(english, key)
                    ? JSON.stringify(english[key])
                    : s,
              );
            return { contents };
          });
        },
      },
    ],
  });
}
// The production static allowlist includes app.js. Bundle the board into it.
rmSync("dist/wishes.js", {force: true});
await build({
  plugins: [sharedOnly, {
    name: "web-calendar-defaults",
    setup(b) {
      b.onLoad({filter: /[/]shared[/]local\.js$/}, () => ({
        contents: "export const household=[], demo=()=>[], legacyTopic=()=>4;",
      }));
    },
  }],
  entryPoints: ["apps/web/entry.js"],
  outfile: "dist/app.js",
  minify: true,
  bundle: true,
  format: "esm",
});

for (const lang of ["ru", "en"]) {
  const bundle = read("dist/" + lang + ".js", "utf8");
  if (/Example School|Иван|Анна|Маша|Петя/.test(bundle))
    throw Error("Local-only data in cloud bundle");
}
