export const household = ["Иван", "Анна", "Маша", "Петя"];
export const demo = (D) => [
  { name: "Школа", a: 0, b: D(5, 22), kind: 2, c: 2 },
  { name: "Выходные", a: D(2, 8), b: D(2, 9), kind: 0, c: 0 },
  {
    name: "Поход",
    a: D(6, 1),
    b: D(6, 7),
    kind: 1,
    c: 1,
    trip: true,
  },
  {
    name: "Море",
    a: D(7, 1),
    b: D(7, 14),
    kind: 1,
    c: 3,
    trip: true,
  },
];
export function legacyTopic(p) {
  if (!p.note?.includes("Example School")) return 4;
  if (p.c === 0 || p.c === 1) return 0;
  return p.c === 4 ? 2 : 1;
}
