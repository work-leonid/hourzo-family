import { build } from "esbuild";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const page =
  () => `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hourzo · Локально</title>
<link rel="icon" href="data:,"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/calendar.css">
<body>${readFileSync("dist/ru.html", "utf8")}
<script type="module" src="/preview.js"></script></body></html>`;
export const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const path = req.url.split("?")[0];
  if (path === "/task-focused" && req.method === "POST" &&
      req.headers.origin === "http://127.0.0.1:" + server.address().port &&
      server.listenerCount("task-focused")) {
    server.emit("task-focused");
    return res.writeHead(204).end();
  }
  if (["/ru.js", "/calendar.css", "/app.css"].includes(path)) {
    res.setHeader(
      "Content-Type",
      path.endsWith(".js") ? "text/javascript" : "text/css",
    );
    res.end(readFileSync("dist" + path));
  } else if (path === "/preview.js") {
    try {
      const result = await build({
        entryPoints: ["scripts/planner-fixture.js"],
        bundle: true,
        format: "esm",
        external: ["/ru.js"],
        write: false,
        plugins: [
          {
            name: "no-local-data",
            setup(b) {
              b.onLoad({ filter: /shared[/]local\.js$/ }, () => ({
                contents: "export const legacyTopic=()=>4",
              }));
            },
          },
        ],
      });
      res.setHeader("Content-Type", "text/javascript");
      res.write(result.outputFiles[0].contents);
      if (server.listenerCount("task-focused")) {
        // Only acknowledge focus. No task content or keyboard events are read.
        res.write(`
          if (document.querySelector("[data-planner-root]")?.shadowRoot
              ?.querySelector(".quickTask .message:focus")) {
            await fetch("/task-focused", {method:"POST"});
          }
        `);
      }
      res.end();
    } catch {
      res.writeHead(500).end();
    }
  } else if (path === "/") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(page());
  } else res.writeHead(404).end();
}).listen(Number(process.env.PLANNER_PORT || 4319), "127.0.0.1");
