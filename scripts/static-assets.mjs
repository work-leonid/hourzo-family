import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function prepareAssets(config, dir = "dist") {
  const { ORIGIN: app } = config.vars;
  config.assets.run_worker_first = ["/api/*"];
  const redirects = [
    "/welcome /landing.html 200",
    "/favicon.ico /brand.svg 200",
    "/apple-touch-icon.png /icon-192.png 200",
  ];
  const page = join(dir, "landing.html");
  writeFileSync(
    page,
    readFileSync("apps/landing/landing.html", "utf8").replaceAll(
      "/open-calendar",
      app + "/",
    ),
  );
  writeFileSync(join(dir, "_redirects"), redirects.join("\n") + "\n");
  writeFileSync(
    join(dir, "_headers"),
    `/*
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${app.replace(/^http/, "ws")}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'
  Cache-Control: public, max-age=0, must-revalidate
`,
  );
  writeFileSync(join(dir, "robots.txt"), "User-agent: *\nDisallow: /api/\n");
}
