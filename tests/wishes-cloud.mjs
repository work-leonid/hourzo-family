import { wishStore } from "../packages/private/wishes.js";
import { makeDevice, saveDevice, seal, unseal } from "../packages/private/device.js";
import assert from "node:assert/strict";
export async function checkWishes(o, f, owner, friend, cli, recovery) {
  const a = wishStore(o),
    b = wishStore(f);
  const first = {
    type: "wish",
    id: crypto.randomUUID(),
    owner: owner.id,
    visibility: "private",
    title: "Personal only",
    year: 2027,
    icon: "house",
    createdAt: 1,
    updatedAt: 1,
    size: 2,
    doneAt: null,
  };
  await a.change(undefined, first);
  assert.deepEqual((await a.load()).personal, [first]);
  // Simulate a previously created personal-only recovery file, then
  // upgrade it from a trusted browser without editing any wish.
  const legacy = await makeDevice(o.device.family, owner.id, "recovery", true);
  const original = await unseal((await a.load()).packet, o.device);
  const personal = await seal(o.device.family, {
    ...original, revision: original.revision + 1,
    devices: [...original.devices.filter(d => d.kind !== "recovery"), legacy.info],
  });
  await o.call({op:"saveWishes", personal});
  await a.syncDevices();
  const upgraded = await a.load();
  assert.deepEqual(upgraded.personal, [first]);
  assert.equal(upgraded.packet.devices.at(-1).id, recovery.info.id);
  await a.syncDevices();
  assert.equal((await a.load()).packet.revision, upgraded.packet.revision);
  assert.equal((await b.load()).packet, null);
  assert.deepEqual((await unseal((await a.load()).packet, recovery)).space.items, [first]);
  assert.equal(await f.call({ op: "readWishes", target: owner.id }), null);
  assert.doesNotMatch(JSON.stringify(await f.load()), /Personal only/);
  await assert.rejects(cli.call({ op: "readWishes" }), { status: 403 });
  const common = { ...first, visibility: "family" };
  await a.change(first, common);
  assert.deepEqual((await b.load()).shared, [common]);
  assert.deepEqual((await a.load()).personal, []);
  await assert.rejects(a.change(first, null), { status: 409 });
  await assert.rejects(b.change(common, null));
  await assert.rejects(a.respond(common.id, "support", true));
  await assert.rejects(wishStore(f,true).respond(common.id, "support", true));
  await assert.rejects(b.respond(common.id, "fake", true));
  await assert.rejects(b.respond(common.id, "help", true, "a".repeat(121)));
  await b.respond(common.id,"support",true);
  await b.respond(common.id,"join",true);
  await b.respond(common.id,"help",true,"Book flights");
  assert.deepEqual((await a.load()).family.responses.map(r=>[r.by,r.kind,r.note]),
    [[friend.id,"support",""],[friend.id,"join",""],[friend.id,"help","Book flights"]]);
  await b.respond(common.id,"join",false);
  assert.equal((await a.load()).family.responses.length,2);
  const flight = { name: "Flight", a: 360, b: 365, kind: 1, c: 0, category: 3 };
  await a.change(common, common, { plan: flight });
  const [outbound] = (await b.load()).index.related(common.id, "event");
  assert.equal(outbound.item.plan.name, "Flight");
  await a.change(common, common, {
    plan: { ...flight, name: "Return", a: 364, b: 364 },
  });
  assert.equal((await b.load()).index.related(common.id).length, 2);
  assert.equal(
    (await b.load()).index.related(outbound.item.id)[0].item.id,
    common.id,
  );
  assert.equal((await a.load()).family.responses.length,2);
  await a.change(common, first);
  await assert.rejects(b.respond(common.id,"support",true));
  assert.deepEqual((await b.load()).family.responses,[]);
  const memory = {...first, doneAt:Date.now(), photo:"data:image/jpeg;base64,/9j/2Q=="};
  await a.change(first,memory);
  assert.equal((await a.load()).personal[0].photo,memory.photo);
  assert.ok(!JSON.stringify((await b.load()).doc).includes(memory.photo));
  await a.change(memory,first);
  assert.deepEqual((await b.load()).shared, []);
  assert.equal((await b.load()).index.related(outbound.item.id).length, 0);
  assert.equal((await a.load()).index.related(outbound.item.id).length, 1);
  await assert.rejects(a.change(first, first, { plan: flight }));
  const privateWish = { ...first, id:crypto.randomUUID(), title:"Private wish test" };
  await a.change(undefined, privateWish);
  await a.change(privateWish, privateWish, {
    familyEvent:true, plan:{...flight, name:"Driving lesson", a:100, b:100},
  });
  const [lesson] = (await a.load()).index.related(privateWish.id, "event");
  const other = await b.load();
  assert.equal(other.index.get(lesson.item.id).plan.name, "Driving lesson");
  assert.equal(other.index.related(lesson.item.id).length, 0);
  assert.ok(!JSON.stringify(other.doc).includes(privateWish.title));
  assert.ok(!JSON.stringify(other.doc).includes(privateWish.id));
  await a.change(privateWish, null);
  await a.change(first, null);
  assert.equal(
    (await a.load()).index.get(outbound.item.id).plan.name,
    "Flight",
  );
  const item = { ...first, owner: friend.id };
  await b.change(undefined, item);
  assert.ok(!(await b.load()).packet.devices.some(d => d.id === recovery.info.id));
  const key = await saveDevice(await makeDevice(f.device.family, friend.id, "recovery", true));
  await b.replaceRecovery(key, false);
  await b.recover(key);
  assert.deepEqual((await b.load()).personal, [item]);
  await assert.rejects(a.recover(key));
  const next = await makeDevice(o.device.family, owner.id, "recovery", true);
  await assert.rejects(o.change("replace", next.info), {status:409});
  await a.replaceRecovery(await saveDevice(next), true);
  const changed = await a.load();
  assert.equal(changed.doc.devices.at(-1).id, next.info.id);
  await unseal(changed.packet, next);
  await assert.rejects(unseal(changed.packet, recovery));
  await assert.rejects(unseal((await b.load()).packet, next));
}
