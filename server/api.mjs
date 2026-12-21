import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { validPatch } from "./validate.mjs";

export function calendarServer(calendar, host) {
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    function send(status, data = {}) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    }
    try {
      if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== "http://" + host)
      )
        return send(403);
      const path = req.url.split("?")[0];
      if (
        req.method === "GET" &&
        (path === "/" ||
          /^\/(?:client|shared)\/[\w-]+\.js$/.test(path) ||
          /^\/client\/styles\/[\w-]+\.css$/.test(path))
      ) {
        const file = path === "/" ? "/client/index.html" : path;
        const mime = file.endsWith(".js")
          ? "text/javascript"
          : file.endsWith(".css")
            ? "text/css"
            : "text/html";
        const body = readFileSync(new URL(".." + file, import.meta.url));
        res.writeHead(200, { "Content-Type": mime + "; charset=utf-8" });
        return res.end(body);
      }
      const journal = path.match(/^\/api\/(20\d\d)\/history$/);
      if (journal && req.method === "GET") {
        const before = new URL(req.url, "http://" + host).searchParams.get(
          "before",
        );
        if (before !== null && !/^\d+$/.test(before)) return send(400);
        return send(
          200,
          calendar.history(
            Number(journal[1]),
            before ? Number(before) : undefined,
          ),
        );
      }
      const match = path.match(/^\/api\/(20\d\d)$/);
      if (!match) return send(404);
      const y = Number(match[1]);
      if (req.method === "GET") {
        const tag = '"' + calendar.version() + '"';
        res.setHeader("ETag", tag);
        if (req.headers["if-none-match"] === tag) {
          res.writeHead(304);
          return res.end();
        }
        return send(200, calendar.read(y));
      }
      if (req.method === "PUT") return send(409);
      if (
        req.method !== "PATCH" ||
        req.headers["content-type"] !== "application/json"
      )
        return send(400);
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1000000) return send(413);
      }
      const data = JSON.parse(body);
      if (!validPatch(data, y)) return send(400);
      const version = calendar.patch(y, data);
      return version ? send(200, version) : send(409);
    } catch (err) {
      if (err.code === "ENOENT") return send(404);
      if (err instanceof SyntaxError) return send(400);
      console.error(err);
      send(500);
    }
  });
}
