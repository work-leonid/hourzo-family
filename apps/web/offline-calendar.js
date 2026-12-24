import { changes, conflictingIds, sameEvent } from "../../shared/events.js";

// Replay only the original edits. A new remote event must never be interpreted
// as a local deletion, including when the previous response was lost.
export function pendingPatch(draft, remote) {
  const local = changes(draft.saved, draft.plans);
  const base = new Map(draft.saved.map((p) => [p.id, p]));
  const updates = new Map(local.upsert.map((p) => [p.id, p]));
  if (conflictingIds(base, updates, local.remove, remote.plans).length)
    return null;
  const current = new Map(remote.plans.map((p) => [p.id, p]));
  return {
    format: 3,
    revision: remote.revision,
    upsert: local.upsert.filter((p) => !sameEvent(current.get(p.id), p)),
    remove: local.remove.filter((id) => current.has(id)),
  };
}

export async function replayYear(cache, session, base, year, active) {
  const draft = await cache.draft(year);
  if (!draft || year === active()) return;
  const { transport } = session;
  const url = base + year;
  const response = await transport(url);
  if (!response.ok) return "pending";
  const patch = pendingPatch(draft, await response.json());
  if (!patch) return "conflict";
  if (year === active()) return;
  if (patch.upsert.length || patch.remove.length) {
    const result = await transport(url, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (!result.ok) return "pending";
  }
  // archive.draft uses the encrypted packet tag read above, so a newer
  // draft from a second tab survives even if it appeared during the request.
  await cache.draft(year, null);
  return "saved";
}

export function resumeCalendar(cache, session, base, active, notify) {
  let running = false;
  async function replay() {
    if (running || !navigator.onLine || !active()) return;
    running = true;
    try {
      const unresolved = [];
      for (const year of await cache.queuedYears()) {
        if (year === active()) continue;
        const result = await replayYear(
          cache,
          session,
          base,
          year,
          active,
        ).catch(() => "pending");
        if (result === "saved") {
          if (year !== active())
            window.dispatchEvent(
              new CustomEvent("hourzo-calendar", {
                detail: { year, plans: session.calendarYear(year).plans },
              }),
            );
          window.dispatchEvent(new Event("hourzo-sync"));
        } else if (result) unresolved.push(year);
      }
      notify(unresolved);
    } finally {
      running = false;
    }
  }
  const retry = () => replay().catch(() => {});
  window.addEventListener("online", retry);
  window.addEventListener("hourzo-ready", retry);
  setInterval(retry, 30000);
  retry();
}
