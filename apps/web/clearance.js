// The widget runs on the public site, isolated from calendar data and keys.
export function installClearance(site) {
  if (!site) return;
  const send = window.fetch.bind(window);
  const failure = (code) =>
    Error(
      (navigator.language.startsWith("ru")
        ? "Не удалось пройти проверку Cloudflare. Разрешите cookies и повторите попытку."
        : "Cloudflare verification failed. Enable cookies and try again.") +
        " (" +
        code +
        ")",
    );
  function token(action) {
    return new Promise((resolve, reject) => {
      const box = document.createElement("dialog");
      const frame = document.createElement("iframe");
      frame.title = "Cloudflare Turnstile";
      frame.width = "300";
      frame.height = "82";
      frame.style.cssText = "display:block;border:0;max-width:100%";
      box.style.cssText =
        "padding:8px;border:0;border-radius:12px;background:white";
      const stop = () => finish(null);
      const timer = setTimeout(stop, 90000);
      function finish(value, code) {
        clearTimeout(timer);
        window.removeEventListener("message", message);
        box.remove();
        if (value) resolve(value);
        else reject(failure(code || "cancel"));
      }
      function message(event) {
        if (
          event.origin !== site ||
          event.source !== frame.contentWindow ||
          event.data?.action !== action
        )
          return;
        finish(
          typeof event.data.token === "string" ? event.data.token : null,
          event.data.code,
        );
      }
      window.addEventListener("message", message);
      box.setAttribute("aria-label", "Cloudflare Turnstile");
      box.oncancel = stop;
      frame.src = site + "/verify.html#" + action;
      box.append(frame);
      document.body.append(box);
      box.showModal();
    });
  }
  let pending;
  function verify() {
    return (pending ??= (async () => {
      const value = await token("api");
      const res = await send("/api/providers", {
        method: "POST",
        headers: { "X-Hourzo-Turnstile": value },
      });
      if (res.status !== 204)
        throw failure(
          res.headers.has("cf-mitigated")
            ? "clearance"
            : "siteverify-" + res.status,
        );
    })().finally(() => {
      pending = undefined;
    }));
  }
  window.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : input,
      location.href,
    );
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/"))
      return send(input, init);
    const request = new Request(input, init);
    if (request.headers.has("Authorization")) return send(request);
    const login = url.pathname === "/api/auth/sign-in/social";
    if (login) request.headers.set("X-Hourzo-Turnstile", await token("login"));
    const result = await send(request.clone());
    if (result.headers.get("cf-mitigated") !== "challenge") return result;
    // Only retry a challenge intercepted before the Worker, never an API failure.
    await verify();
    const retry = await send(request);
    if (retry.headers.get("cf-mitigated") === "challenge")
      throw failure("retry");
    return retry;
  };
}
