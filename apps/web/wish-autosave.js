// A single writer per open wish. Resample after each acknowledgement, so
// edits made during a slow request never use the old revision or vanish.
export function autosave(read, persist, report) {
  let timer,
    pending,
    stopped = false;
  async function drain() {
    report("saving");
    try {
      while (!stopped) {
        const next = read();
        if (!next) break;
        await persist(next);
      }
      report("saved");
      return true;
    } catch (error) {
      report("error", error);
      return false;
    }
  }
  function flush() {
    clearTimeout(timer);
    if (pending) return pending;
    if (stopped || !read()) return Promise.resolve(true);
    pending = drain().finally(() => (pending = null));
    return pending;
  }
  function schedule() {
    clearTimeout(timer);
    if (stopped || pending) return;
    if (!read()) return report("idle");
    report("waiting");
    timer = setTimeout(flush, 650);
  }
  return {
    flush,
    schedule,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
