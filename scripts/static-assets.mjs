import { readFileSync, writeFileSync } from "node:fs";
import { verificationPage } from "./verification-page.mjs";
import { join } from "node:path";

export function prepareAssets(config, dir = "dist", key) {
  const { ORIGIN: app } = config.vars;
  const site = config.vars.SITE_ORIGIN;
  if (key) {
    if (!site || site === app || !/^https:\/\/[a-z0-9.-]+$/.test(site))
      throw Error("Turnstile needs a separate public site");
    const index = join(dir, "index.html");
    const html = readFileSync(index, "utf8").replace(
      /<meta name="hourzo-site"[^>]*>/g,
      "",
    );
    writeFileSync(
      index,
      html.replace(
        "</head>",
        `<meta name="hourzo-site" content="${site}"></head>`,
      ),
    );
  }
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
  Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${app.replace(/^http/, "ws")}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'${key ? "; frame-src " + site : ""}
  Cache-Control: public, max-age=0, must-revalidate
${key ? verificationPage(dir, app, key) : ""}`,
  );
  writeFileSync(join(dir, "robots.txt"), "User-agent: *\nDisallow: /api/\n");
}

export function verifyAssets(config, key) {
  if (!key) return;
  const { ORIGIN: app, SITE_ORIGIN: site } = config.vars;
  const read = (file) =>
    readFileSync(join(config.assets.directory, file), "utf8");
  const headers = read("_headers");
  const page = read("verify.html");
  if (
    !read("index.html").includes(
      `<meta name="hourzo-site" content="${site}">`,
    ) ||
    !page.includes(`turnstile.render("#check",{sitekey:"${key}"`) ||
    !headers.includes("frame-src " + site) ||
    !headers.includes("frame-ancestors " + app)
  )
    throw Error("Incomplete Turnstile deployment");
}
