import { hierarchy, treemap, treemapBinary } from "d3-hierarchy";

// Temper the ratio so the smallest tile still has space for a title.
const weight = item => 1 + .6 * Math.max(1, Math.min(6, item.size || 1));

function trio(items, width, height) {
  const wide = width >= height;
  const [length, depth] = wide ? [width, height] : [height, width];
  const [a, b, c] = [...items].sort((a, b) => weight(b) - weight(a));
  const total = weight(a) + weight(b) + weight(c);
  const box = (item, x, y, w, h) => wide
    ? {id:item.id, x, y, width:w, height:h}
    : {id:item.id, x:y, y:x, width:h, height:w};
  // Only use three parallel strips if even the smallest will be broad.
  if (length * weight(c) / total >= depth * .55) {
    const left = Math.round(length * weight(items[0]) / total);
    const right = length - Math.round(length * weight(items[2]) / total);
    return [box(items[0], 0, 0, left, depth), box(items[1], left, 0, right - left, depth),
      box(items[2], right, 0, length - right, depth)];
  }
  const split = Math.round(length * weight(a) / total);
  // Reserve room for both titles in the phone's lower row.
  const ratio = weight(b) / (weight(b) + weight(c));
  const middle = Math.round(depth * (depth < 480 ? .5 + (ratio - .5) * .55 : ratio));
  return [box(a, 0, 0, split, depth), box(b, split, 0, length - split, middle),
    box(c, split, middle, length - split, depth - middle)];
}

// Size is a relative area, independent of screen dimensions. IDs remain
// stable across years, visibility changes and future wish -> project links.
export function layout(items, width, height) {
  if (!items.length || !width || !height) return [];
  if (items.length === 3) return trio(items, width, height);
  const root = hierarchy({ children: items.map((item) => ({ item })) }).sum(
    (d) => (d.item ? weight(d.item) : 0),
  );
  return treemap()
    .tile(treemapBinary)
    .size([width, height])
    .round(true)(root)
    .leaves()
    .map((n) => ({
      id: n.data.item.id,
      x: n.x0,
      y: n.y0,
      width: n.x1 - n.x0,
      height: n.y1 - n.y0,
    }));
}
export const icons = {
  "steering-wheel": /driv|licen[cs]e|права|вожден|водит|автошкол/,
  "electric-car": /tesla|тесл|электромоб|electric car/,
  car: /\bcar\b|automobile|машин|автомоб|купить авто/,
  "coral-atoll": /maldiv|мальдив|атолл|atoll/,
  island: /beach|island|tropic|пляж|остров|море/,
  briefcase: /\bwork\b|job|career|бизнес|работ|карьер/,
  laptop: /laptop|code|computer|компьютер|ноутбук|программи/,
  house: /house|home|apartment|дом|квартир/,
  guitar: /guitar|гитар/,
  bicycle: /bik|cycl|велос/,
  camera: /photo|camera|фото/,
  dog: /dog|puppy|собак|щен/,
  sailboat: /sail|boat|яхт|парус/,
  mountain: /hik[ei]|mountain|поход|горы/,
  "hot-air-balloon": /balloon|воздушн/,
  airplane: /fly|flight|trip|travel|visit|летет|путеш|поехат/,
  "id-card": /passport|паспорт/,
  star: /./,
};
export const suggest = (title) =>
  Object.keys(icons).find((k) => icons[k].test(title.toLowerCase())) || "star";

// Join edges only where they overlap. Two rows sharing an x coordinate
// can still have independent dividers when they meet at a four-way corner.
export function dividers(boxes) {
  const result = [];
  for (const [axis, span, cross, depth] of [["x","width","y","height"],["y","height","x","width"]]) {
    const pending = boxes.filter(b => b[axis] > 0);
    while (pending.length) {
      const first = pending.pop();
      const at = first[axis];
      let start = first[cross], end = start + first[depth];
      const before = [], after = [];
      for (let changed = true; changed;) {
        changed = false;
        for (const b of boxes) {
          if (b[cross] >= end || b[cross] + b[depth] <= start) continue;
          const group = b[axis] === at ? after : b[axis] + b[span] === at ? before : null;
          if (!group || group.includes(b)) continue;
          group.push(b);
          start = Math.min(start, b[cross]);
          end = Math.max(end, b[cross] + b[depth]);
          const index = pending.indexOf(b);
          if (index >= 0) pending.splice(index, 1);
          changed = true;
        }
      }
      if (!before.length) continue;
      const floor = axis === "x" ? 112 : 100;
      const minimum = new Map([...before,...after].map(b => [b, Math.min(floor,b[span])]));
      result.push({
        axis, before, after,
        get start() { return Math.min(...after.map(b => b[cross])); },
        get end() { return Math.max(...after.map(b => b[cross] + b[depth])); },
        get position() { return first[axis]; },
        get min() { return Math.max(...before.map(b => b[axis] + minimum.get(b))); },
        get max() { return Math.min(...after.map(b => b[axis] + b[span] - minimum.get(b))); },
        move(position) {
          const delta = Math.max(this.min, Math.min(this.max, Math.round(position))) - this.position;
          for (const b of before) b[span] += delta;
          for (const b of after) { b[axis] += delta; b[span] -= delta; }
        },
      });
    }
  }
  return result;
}
