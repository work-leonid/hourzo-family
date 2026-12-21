// Cloudflare validates cf_clearance at the edge. Verify the one-use token
// independently before starting OAuth or acknowledging a browser challenge.
export function withTurnstile(worker) {
  return {
    async fetch(req, env, ctx) {
      const url = new URL(req.url);
      const path = url.pathname;
      if (
        !env.TURNSTILE_SECRET ||
        url.origin !== env.ORIGIN ||
        !path.startsWith("/api/")
      )
        return worker.fetch(req, env, ctx);
      const reply = (status) =>
        new Response(null, {
          status,
          headers: { "Cache-Control": "private, no-store" },
        });
      const auth = req.headers.get("Authorization");
      if (
        auth &&
        (!/^Bearer (?:[a-f0-9-]{72}|[a-f0-9]{80})$/.test(auth) ||
          !/^\/api\/families\/[a-f0-9-]{36}\/(?:private|20\d\d(?:\/history)?)$/.test(
            path,
          ))
      )
        return reply(403);
      const login = path === "/api/auth/sign-in/social";
      const check = path === "/api/providers" && req.method === "POST";
      if (login || check) {
        if (req.method !== "POST" || req.headers.get("Origin") !== env.ORIGIN)
          return reply(403);
        const token = req.headers.get("X-Hourzo-Turnstile");
        if (!token || token.length > 2048) return reply(403);
        const body = new FormData();
        body.set("secret", env.TURNSTILE_SECRET);
        body.set("response", token);
        const ip = req.headers.get("CF-Connecting-IP");
        if (ip) body.set("remoteip", ip);
        try {
          const response = await fetch(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
            {
              method: "POST",
              body,
              redirect: "manual",
              signal: AbortSignal.timeout(8000),
            },
          );
          if (!response.ok) return reply(503);
          const result = await response.json();
          if (
            result.success !== true ||
            result.hostname !== new URL(env.SITE_ORIGIN).hostname ||
            result.action !== (login ? "login" : "api")
          )
            return reply(403);
        } catch {
          return reply(503);
        }
        if (check) return reply(204);
        const headers = new Headers(req.headers);
        headers.delete("X-Hourzo-Turnstile");
        req = new Request(req, { headers });
      }
      return worker.fetch(req, env, ctx);
    },
  };
}
