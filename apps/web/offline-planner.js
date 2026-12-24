// Serialize draft reads and replay across tabs. The server independently checks
// both the planner baseline and the personal packet revision on every write.
export function offlinePlanner(store, session, cache, viewer, enabled, notify) {
  const { load, savePlanner, cachedPlanner } = store;
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const run = (fn) =>
    navigator.locks.request("hourzo-planner-" + session.device.info.id, fn);
  const conflict = () =>
    Object.assign(Error("Planner changed"), { status: 409 });
  let pending = false;
  function useServer(draft) {
    return () =>
      run(async () => {
        // The user may have edited the draft in a second tab while deciding.
        if (!equal(draft, await cache.draft("planner"))) throw conflict();
        const fresh = await load();
        if (fresh.locked) throw Error("Locked");
        await snapshot(fresh.mine.planner);
        await cache.draft("planner", null);
        report("");
      });
  }
  function report(state, draft) {
    pending = !!state;
    notify(state, draft && useServer(draft));
  }
  async function snapshot(planner) {
    if (!enabled()) return;
    store.photos?.warm(planner);
    const old = await cache.draft("planner-copy");
    if (old && equal(old.planner, planner)) return;
    await cache.draft("planner-copy", { revision: 1, planner });
  }
  async function replay(draft, remote) {
    if (!equal(remote, draft.next)) {
      if (!equal(remote, draft.base)) throw conflict();
      await savePlanner(remote, draft.next);
    }
    await snapshot(draft.next);
    await cache.draft("planner", null);
    report("");
    window.dispatchEvent(new Event("hourzo-planner-saved"));
  }
  async function readPlanner(initial = null) {
    const draft = await cache.draft("planner");
    let fresh;
    try {
      // A pending replay must compare against a fresh read inside the lock.
      fresh = (!draft && initial && await initial) || await load();
    } catch (e) {
      if (!(e instanceof TypeError) || !enabled()) throw e;
      const copy = draft || (await cache.draft("planner-copy"));
      if (!copy) throw e;
      if (draft) report("pending");
      return {
        doc: session.current(),
        mine: { planner: draft ? draft.next : copy.planner },
      };
    }
    if (fresh.locked) return fresh;
    if (draft) {
      try {
        await replay(draft, fresh.mine.planner);
      } catch (error) {
        if ([401, 403].includes(error.status)) throw error;
        if (error.status === 409) report("conflict", draft);
        else report("pending");
      }
      return { ...fresh, mine: { ...fresh.mine, planner: draft.next } };
    }
    await snapshot(fresh.mine.planner);
    report("");
    return fresh;
  }
  store.loadPlanner = () => run(() => readPlanner());
  store.cachedPlanner = () => (pending ? null : cachedPlanner());
  store.savePlanner = (before, next) =>
    run(async () => {
      if (viewer) throw Error("Read only");
      const draft = await cache.draft("planner");
      if (draft && !equal(before, draft.next)) throw conflict();
      if (!draft) {
        try {
          await savePlanner(before, next);
          await snapshot(next).catch(() => notify("backup"));
          window.dispatchEvent(new Event("hourzo-planner-saved"));
          return;
        } catch (error) {
          if (!(error instanceof TypeError) || !enabled()) throw error;
        }
      }
      await cache.draft("planner", {
        revision: 1,
        base: draft ? draft.base : before,
        next,
      });
      report("pending");
      if (navigator.onLine) await readPlanner().catch(() => {});
    });
  const retry = () => {
    if (pending && navigator.onLine) store.loadPlanner().catch(() => {});
  };
  window.addEventListener("online", retry);
  setInterval(retry, 30000);
  return (initial = null) =>
    run(async () => {
      if (viewer) return;
      if (await cache.draft("planner")) report("pending");
      if (pending || enabled()) return readPlanner(initial);
      return initial;
    });
}
