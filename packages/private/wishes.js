import {
  workspace,
  workspaceIndex,
  connect,
  removeItem,
} from "../../shared/workspace.js";
import { modify, readYear } from "./document.js";
import { seal, unseal, loadDevice } from "./device.js";

// Shared wishes travel with the encrypted family document. Personal wishes
// have their own revision and recipients, outside family exports and history.
export function wishStore(
  session,
  viewer = false,
  actor = session.device.info.uid,
  photos,
) {
  const { device } = session;
  const uid = device.info.uid;
  const conflict = () => Object.assign(Error("Wish changed"), { status: 409 });
  const roster = (doc) =>
    doc.devices.filter(
      (d) => d.uid === uid && ["browser", "phone"].includes(d.kind),
    );
  // A family recovery device belongs to one account. Never grant that
  // device access to another member's personal workspace.
  const ownRecovery = doc => doc.devices.find(d => d.uid === uid && d.kind === "recovery");
  const read = () => session.call({ op: "readWishes" });
  async function wrap(
    doc,
    previous,
    space,
    recovery = ownRecovery(doc) ?? previous?.devices.find((d) => d.kind === "recovery"),
  ) {
    const devices = roster(doc);
    if (recovery) devices.push(recovery);
    const packet = await seal(device.family, {
      revision: (previous?.revision || 0) + 1,
      devices,
      guardians: [],
      type: "personal-wishes",
      uid,
      space,
    });
    await unseal(packet, device);
    return packet;
  }
  async function open(packet, key = device) {
    if (!packet) return workspace();
    const data = await unseal(packet, key);
    if (data.type !== "personal-wishes" || data.uid !== uid || !data.space)
      throw Error("Invalid wish data");
    return workspace(data.space);
  }
  const write = (personal) => session.call({ op: "saveWishes", personal });
  // Only the current device session may reuse a verified planner. A late
  // read must not replace a more recent save or unlock a locked snapshot.
  let planner, plannerRevision = -1;
  function rememberPlanner(packet, mine, locked = false) {
    const revision = packet?.revision ?? 0;
    if (revision < plannerRevision) return;
    plannerRevision = revision;
    planner = locked ? null : { planner: mine.planner };
  }
  function cachedPlanner() {
    const doc = session.current?.();
    return doc && planner ? { doc, mine: planner } : null;
  }
  async function load() {
    return loadWithDocument(session.load());
  }
  async function loadWithDocument(documentPromise) {
    const [doc, packet] = await Promise.all([documentPromise, read()]);
    const locked =
      !!packet && !packet.devices.some((d) => d.id === device.info.id);
    const mine = locked ? workspace() : await open(packet);
    const family = workspace(doc.workspace);
    const wishes = (space) => space.items.filter((w) => w.type === "wish");
    const index = workspaceIndex(doc.records, family, mine);
    rememberPlanner(packet, mine, locked);
    return {
      doc,
      packet,
      locked,
      mine,
      family,
      index,
      personal: wishes(mine),
      shared: wishes(family),
    };
  }
  async function syncDevices(initial) {
    const state = initial ?? await load();
    const { doc, packet, mine, locked } = state;
    if (viewer || !packet || locked) return state;
    const recovery = ownRecovery(doc);
    const recipients = packet.devices.filter((d) => d.kind !== "recovery");
    if ((recovery && packet.devices.at(-1)?.id !== recovery.id) ||
        JSON.stringify(recipients) !== JSON.stringify(roster(doc)))
    {
      const updated = await wrap(doc, packet, mine);
      await write(updated);
      state.packet = updated;
    }
    return state;
  }
  async function replaceRecovery(text, includeCalendar) {
    if (viewer) throw Error("Read only");
    const { doc, packet, mine, locked } = await load();
    if (locked) throw Error("Unlock personal data before replacing the key");
    const key = await loadDevice(text, device.family, uid, "recovery");
    const envelope = await wrap(doc, packet, mine, key.info);
    await open(envelope, key);
    if (!includeCalendar) {
      if (ownRecovery(doc)) throw Error("Use the calendar recovery key");
      return write(envelope);
    }
    const next = {
      ...doc, revision: doc.revision + 1,
      devices: [...doc.devices.filter(d => d.kind !== "recovery"), key.info],
    };
    // Both revisions must advance together, including when no wishes exist.
    return session.store("replace", next, key.info.id, envelope);
  }
  async function recover(text) {
    if (viewer) throw Error("Read only");
    const { doc, packet } = await load();
    if (!packet) throw Error("Missing wishes");
    const key = await loadDevice(text, device.family, uid, "recovery");
    await write(await wrap(doc, packet, await open(packet, key)));
  }
  // An offer belongs to its author, independently of edits to the wish.
  async function respond(id, kind, enabled, note = "") {
    if (viewer) throw Error("Read only");
    if (!["support", "join", "help"].includes(kind) || typeof enabled !== "boolean" ||
        typeof note !== "string" || note.length > 120 || (kind !== "help" && note))
      throw Error("Invalid response");
    const doc = await session.load();
    const family = workspace(doc.workspace);
    const wish = family.items.find(w => w.id === id && w.type === "wish");
    if (!wish || wish.owner === uid || wish.visibility !== "family" ||
        (wish.doneAt && enabled && kind !== "support")) throw conflict();
    const responses = (family.responses || []).filter(r =>
      r.wish !== id || r.by !== uid || r.kind !== kind);
    if (enabled) responses.push({wish:id, by:uid, kind, note:note.trim()});
    await session.store("save", {...doc, revision:doc.revision+1, workspace:{...family,responses}});
  }
  async function change(before, after, relation) {
    if (viewer) throw Error("Read only");
    const id = before?.id || after.id;
    const { doc, packet, locked, mine, family, index } = await load();
    const current = index.get(id);
    if (JSON.stringify(current) !== JSON.stringify(before)) throw conflict();
    if (
      (before && before.owner !== uid) ||
      (after && (after.id !== id || after.owner !== uid))
    )
      throw Error("Not your wish");
    if (
      after &&
      (after.type !== "wish" ||
        !["family", "private"].includes(after.visibility) ||
        !after.title.trim() ||
        after.title.length > 100 ||
        !Number.isInteger(after.year) ||
        !Number.isInteger(after.size) ||
        after.size < 1 ||
        after.size > 6)
    )
      throw Error("Invalid wish");
    if (after?.photo != null && (typeof after.photo !== "string" ||
        after.photo.length > 32000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(after.photo)))
      throw Error("Invalid wish photo");
    const touched = (visibility) =>
      before?.visibility === visibility || after?.visibility === visibility;
    if (locked && touched("private")) throw Error("Locked");
    let nextDoc = { ...doc, revision: doc.revision + 1 };
    const existing = before?.visibility === "private" ? mine : family;
    function updated(space, visibility) {
      if (after?.visibility !== visibility) return removeItem(space, id);
      if (before?.visibility === visibility)
        return {
          ...space,
          items: space.items.map((w) => (w.id === id ? after : w)),
        };
      // Only links to family calendar records can follow a change of scope.
      const links = existing.links.filter(
        (l) => l.source === id && index.get(l.target)?.type === "event",
      );
      return {
        ...space,
        items: [...space.items, after],
        links: [...space.links, ...links],
      };
    }
    let shared = updated(family, "family"),
      personal = updated(mine, "private");
    if (before?.visibility === "family" && after?.visibility !== "family" && shared.responses)
      shared.responses = shared.responses.filter(r => r.wish !== id);
    if (relation) {
      if (!after) throw Error("Missing wish");
      let target = relation.eventId;
      if (relation.plan) {
        // The event is always shared. A private wish requires an explicit
        // family event name supplied independently of the wish title.
        if (after.visibility === "private" && relation.familyEvent !== true)
          throw Error("Confirm the family event");
        target = crypto.randomUUID();
        const plan = { ...relation.plan, id: target };
        nextDoc = modify(
          doc,
          after.year,
          { format: 3, revision: doc.revision, upsert: [plan], remove: [] },
          actor,
        );
      } else if (index.get(target)?.type !== "event") throw conflict();
      const link = (space) =>
        relation.unlink
          ? {
              ...space,
              links: space.links.filter(
                (l) => l.source !== id || l.target !== target,
              ),
            }
          : connect(space, id, target, "scheduled");
      if (after.visibility === "private") personal = link(personal);
      else shared = link(shared);
    }
    const envelope = touched("private")
      ? await wrap(doc, packet, personal)
      : undefined;
    if (touched("family") || relation?.plan) {
      await session.store(
        "save",
        { ...nextDoc, workspace: shared },
        undefined,
        envelope,
      );
    } else if (envelope) await write(envelope);
  }
  // Compare only the planner snapshot so independent wish edits can coexist.
  async function savePlanner(previous, next) {
    if (viewer) throw Error("Read only");
    const { doc, packet, locked, mine } = await load();
    if (locked) throw Error("Locked");
    if (JSON.stringify(mine.planner) !== JSON.stringify(previous)) throw conflict();
    if (next.version !== 1 || (previous && previous.version !== 1))
      throw Error("Unsupported planner");
    const updated = { ...mine, planner: next };
    const sealed = await wrap(doc, packet, updated);
    const changes = await photos?.prepare(previous,next);
    if (changes && (changes.added.length || changes.removed.length)) {
      await session.call({op:"saveWishes",personal:sealed,photos:changes});
      photos.committed(changes);
    } else await write(sealed);
    rememberPlanner(sealed, updated);
  }
  // Share only an explicit assignment snapshot. Never spread a personal task
  // into the family envelope (notes, amounts and project links stay private).
  async function assignTask(id, before, change) {
    if (viewer) throw Error("Read only");
    const doc = await session.load();
    const assignments = [...(doc.assignments || [])];
    const at = assignments.findIndex(a => a.id === id);
    const prior = assignments[at];
    if (!id || JSON.stringify(prior) !== JSON.stringify(before)) throw conflict();
    if (prior && prior.to === uid && prior.from !== uid) {
      if (typeof change?.done !== "boolean") throw conflict();
      assignments[at] = {...prior, done: change.done};
    } else {
      if (prior && prior.from !== uid) throw conflict();
      if (!change && prior) assignments.splice(at,1);
      else {
        const { to, title, slot, time } = change;
        if (to === uid || !doc.devices.some(d=>d.uid===to && ["browser","phone"].includes(d.kind)) ||
            !title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(slot) ||
            (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw conflict();
        const next = {id, from:uid, to, title, slot, time:time || "", done:false,
          signal:crypto.randomUUID().replaceAll("-","")};
        if (prior) assignments[at] = next;
        else assignments.push(next);
      }
    }
    const next = {...doc, assignments, revision:doc.revision+1};
    await session.store("save",next);
    if(prior?.signal && prior.to===uid && change?.done && !prior.done)
      await session.call({op:"pushSignal",token:prior.signal}).catch(()=>{});
    return next;
  }
  async function addFamilyEvent(year, plan) {
    if (viewer) throw Error("Read only");
    const doc = await session.load();
    const next = modify(doc, year, {
      format: 3, revision: doc.revision, remove: [],
      upsert: [{ ...plan, id: crypto.randomUUID() }],
    }, actor);
    await session.store("save", next);
    return next;
  }
  async function editFamilyEvent(year, previous, name, time) {
    if (viewer) throw Error("Read only");
    const doc = await session.load();
    const plan = readYear(doc, year).plans.find((p) => p.id === previous.id);
    // Keep independent edits to notes and participants. Never recreate a deleted plan.
    if (!plan || ["name","time","timeZone","a","b","annual","weekdays"].some(
      key => JSON.stringify(plan[key]) !== JSON.stringify(previous[key])
    )) throw conflict();
    const updated = { ...plan, name };
    if (time) updated.time = time;
    else {
      delete updated.time;
      delete updated.timeZone;
    }
    const next = modify(doc, year, {
      format: 3, revision: doc.revision, remove: [], upsert: [updated],
    }, actor);
    await session.store("save", next);
    return next;
  }
  return { photos, load, assignTask, current:session.current, loadWithDocument, cachedPlanner, change, respond, syncDevices, recover, replaceRecovery, savePlanner, addFamilyEvent, editFamilyEvent };
}
