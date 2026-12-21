// A workspace belongs to exactly one encrypted scope. Calendar events are
// indexed in place, not copied. Each relation is stored once in its source scope.
export function workspace(value) {
  if (value == null) return { version: 1, items: [], links: [] };
  if (
    value.version !== 1 ||
    !Array.isArray(value.items) ||
    !Array.isArray(value.links)
  )
    throw Error("Unsupported workspace");
  return value;
}

export function workspaceIndex(records, ...spaces) {
  const objects = new Map(),
    edges = new Map();
  function add(item) {
    if (!item.id || objects.has(item.id)) throw Error("Duplicate workspace id");
    objects.set(item.id, item);
  }
  for (const { year, plan } of records)
    add({ id: plan.id, type: "event", year, plan });
  for (const space of spaces) for (const item of space.items) add(item);
  for (const space of spaces)
    for (const link of space.links) {
      const { source, target } = link;
      // Missing endpoints can be temporarily absent, e.g. calendar trash/undo.
      if (!objects.has(source) || !objects.has(target)) continue;
      for (const id of [source, target]) {
        if (!edges.has(id)) edges.set(id, []);
        edges
          .get(id)
          .push({ link, item: objects.get(id === source ? target : source) });
      }
    }
  return {
    get: (id) => objects.get(id),
    related: (id, type) =>
      (edges.get(id) || []).filter((x) => !type || x.item.type === type),
  };
}

export function connect(space, source, target, kind = "related") {
  if (source === target || !space.items.some((item) => item.id === source))
    throw Error("Invalid relation");
  if (
    space.links.some(
      (l) => l.kind === kind && l.source === source && l.target === target,
    )
  )
    return space;
  return { ...space, links: [...space.links, { source, target, kind }] };
}

export function removeItem(space, id) {
  return {
    ...space,
    items: space.items.filter((i) => i.id !== id),
    links: space.links.filter((l) => l.source !== id && l.target !== id),
  };
}
