const assets = [
  "/",
  "/app.js",
  "/app.css",
  "/calendar.css",
  "/en.js",
  "/ru.js",
  "/en.html",
  "/ru.html",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/brand.svg",
];
const shell = "hourzo-shell-v1";
const key = "hourzo.offline";

export async function prepareShell() {
  await navigator.serviceWorker.register("/app.js", { type: "module" });
  await navigator.serviceWorker.ready;
  const cache = await caches.open(shell);
  await cache.addAll(
    assets.map(
      (path) =>
        new Request(path, {
          credentials: "omit",
          cache: "reload",
          redirect: "error",
        }),
    ),
  );
}
export function offlineWorker() {
  self.addEventListener("activate", (event) =>
    event.waitUntil(self.clients.claim()),
  );
  self.addEventListener("fetch", (event) => {
    const req = event.request;
    const url = new URL(req.url);
    if (
      req.method !== "GET" ||
      url.origin !== self.location.origin ||
      !assets.includes(url.pathname)
    )
      return;
    if (url.pathname === "/" && req.mode !== "navigate") return;
    event.respondWith(
      fetch(req).catch(async (error) => {
        const cached = await caches.match(url.pathname, { cacheName: shell });
        if (!cached) throw error;
        return cached;
      }),
    );
  });
}
export function forgetOffline() {
  localStorage.removeItem(key);
}
export function offlineIdentity() {
  const raw = localStorage.getItem(key);
  if (!raw) return;
  const identity = JSON.parse(raw);
  if (identity.until > Date.now()) return identity;
  forgetOffline();
}
export function offlineEnabled(device) {
  return offlineIdentity()?.device === device.info.id;
}
export async function rememberOffline(session, me, f, details) {
  const until = Date.now() + 7 * 86400000;
  const previous = localStorage.getItem(key);
  const id = offlineEnabled(session.device)
    ? offlineIdentity().id
    : crypto.randomUUID();
  await session.draft("identity");
  await session.draft("identity", {
    id,
    revision: 1,
    until,
    me: { id: me.id, name: me.name, prefs: me.prefs, families: [f] },
    details: {
      active: true,
      people: details.people,
      members: details.members,
      files: false,
    },
  });
  // A logout, family switch or opt-out may have happened during encryption.
  if (localStorage.getItem(key) !== previous) return;
  localStorage.setItem(
    key,
    JSON.stringify({
      uid: me.id,
      family: f.id,
      device: session.device.info.id,
      id,
      until,
    }),
  );
}
