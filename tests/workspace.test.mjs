import { symbols } from "../apps/web/wish-icons.js";
import test from "node:test";
import assert from "node:assert/strict";
import { layout, dividers, icons, suggest } from "../apps/web/wish-layout.js";
import {
  connect,
  removeItem,
  workspace,
  workspaceIndex,
} from "../shared/workspace.js";

test("English and Russian suggestions share deployable icons", () => {
  for (const [en, ru, key] of [
    ["Visit the Maldives", "На Мальдивы", "coral-atoll"],
    ["Get a driver's license", "Получить права", "steering-wheel"],
    ["Find a job", "Найти работу", "briefcase"],
    ["Buy a car", "Купить машину", "car"],
    ["Play guitar", "Играть на гитаре", "guitar"],
  ]) {
    assert.equal(suggest(en), key);
    assert.equal(suggest(ru), key);
  }
  for (const key of Object.keys(icons))
    assert.ok(Object.hasOwn(symbols, key));
});
test("Resizing leaves all wishes on the board without overlaps", () => {
  for (const [w, h] of [
    [284, 380],
    [370, 620],
    [1000, 630],
  ])
    for (const count of [1, 2, 3, 4, 7, 16, 30]) {
      const items = Array.from({ length: count }, (_, id) => ({
        id,
        size: (id % 6) + 1,
      }));
      const boxes = layout(items, w, h);
      assert.equal(boxes.length, count);
      assert.equal(
        boxes.reduce((s, b) => s + b.width * b.height, 0),
        w * h,
      );
      for (const a of boxes) {
        assert.ok(
          a.x >= 0 && a.y >= 0 && a.x + a.width <= w && a.y + a.height <= h,
        );
        for (const b of boxes)
          if (a !== b)
            assert.ok(
              a.x + a.width <= b.x ||
                b.x + b.width <= a.x ||
                a.y + a.height <= b.y ||
                b.y + b.height <= a.y,
            );
      }
    }
});
test("One wish can lead to a project, multiple events, and an undated task without changing calendar records", () => {
  const records = ["out", "back"].map((id) => ({
    year: 2027,
    plan: { id, name: id, a: 5, b: 5 },
  }));
  let space = {
    ...workspace(),
    items: [
      { id: "island", type: "wish" },
      { id: "trip", type: "project" },
      { id: "pack", type: "task" },
    ],
  };
  space = connect(space, "trip", "island", "derivedFrom");
  space = connect(space, "pack", "trip", "partOf");
  for (const r of records)
    space = connect(space, "trip", r.plan.id, "scheduled");
  assert.equal(connect(space, "trip", "back", "scheduled"), space);
  const index = workspaceIndex(records, space);
  assert.equal(index.related("trip").length, 4);
  assert.equal(index.related("island", "project")[0].item.id, "trip");
  assert.equal(index.related("trip", "task")[0].item.id, "pack");
  assert.equal(
    workspaceIndex(records.slice(1), space).related("trip", "event").length,
    1,
  );
  assert.equal(
    workspaceIndex(records, space).related("trip", "event").length,
    2,
  );
  const reduced = workspaceIndex(records, removeItem(space, "island"));
  assert.equal(reduced.related("trip").length, 3);
  assert.equal(reduced.get("out").plan, records[0].plan);
  assert.throws(() => workspace({ version: 2 }));
});

test("Three priorities stay distinct without narrow strips in both orientations", () => {
  for (const [width, height] of [[1670,810], [375,630], [768,768], [320,420]]) {
    for (const sizes of [[6,3,1], [1,3,6], [3,1,6], [6,6,1]]) {
      const items = sizes.map((size, id) => ({size,id}));
      const boxes = layout(items,width,height);
      for (const a of boxes) {
        assert.ok(Math.min(a.width,a.height) >= Math.min(width,height)*.24);
        for (const b of boxes)
          if (sizes[a.id] > sizes[b.id]) assert.ok(a.width*a.height > b.width*b.height);
      }
    }
  }
});

test("Wish colours ignore shadows and transparent margins, with a neutral fallback", async () => {
  const { wishTones } = await import("../apps/web/wish-colors.js");
  const red = [210, 30, 30, 255];
  assert.deepEqual(wishTones([...red, 0, 255, 0, 0, 0, 0, 0, 95]), wishTones(red));
  assert.notDeepEqual(wishTones(red), wishTones([0, 120, 200, 255]));
  assert.deepEqual(wishTones([20, 20, 20, 255]), wishTones([240, 240, 240, 255]));
});

test("dragging a divider redistributes only adjacent space without gaps or overlaps", () => {
  for (const count of [2,3,4,7,12,20]) {
    const items = Array.from({length:count},(_,id) => ({id,size:6-id%6}));
    for (const [width,height] of [[1640,812],[385,670]]) {
      const boxes = layout(items,width,height);
      const cuts = dividers(boxes);
      assert.ok(cuts.length);
      for (const cut of cuts) {
        for (const target of [0,cut.position+60,10000]) {
          cut.move(target);
          assert.equal(boxes.reduce((sum,b)=>sum+b.width*b.height,0),width*height);
          for (const b of boxes) {
            assert.ok(b.width>0 && b.height>0);
            for (const a of boxes) if (a !== b)
              assert.ok(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y);
          }
        }
      }
    }
  }
});
