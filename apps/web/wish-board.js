// Swap the contents of two slots without moving the splitters. Only slot
// numbers are saved. The caller supplies a key specific to the current board.
export function arrange(
  boxes,
  nodes,
  storageKey,
  draw,
  setDragging,
  description,
) {
  const ids = boxes.map((box) => box.id);
  try {
    const order = JSON.parse(localStorage.getItem(storageKey));
    if (
      Array.isArray(order) &&
      order.length === ids.length &&
      new Set(order).size === ids.length &&
      order.every((i) => Number.isInteger(i) && ids[i])
    ) {
      boxes.forEach((b, i) => (b.id = ids[order[i]]));
    }
  } catch {}
  function swap(a, b) {
    [a.id, b.id] = [b.id, a.id];
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify(boxes.map((b) => ids.indexOf(b.id))),
      );
    } catch {}
    draw();
  }
  for (const id of ids) {
    const cell = nodes.get(id);
    const button = cell.querySelector(".open");
    const slot = () => boxes.find((b) => b.id === id);
    button.title = description;
    button.classList.add("movable");
    button.setAttribute(
      "aria-keyshortcuts",
      "Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown",
    );
    button.onkeydown = (event) => {
      if (!event.altKey || !event.key.startsWith("Arrow")) return;
      event.preventDefault();
      const a = slot();
      const horizontal = /Right|Left/.test(event.key);
      const axis = horizontal ? "x" : "y",
        size = horizontal ? "width" : "height";
      const cross = horizontal ? "y" : "x",
        depth = horizontal ? "height" : "width";
      const target = boxes.find(
        (b) =>
          (/Right|Down/.test(event.key)
            ? b[axis] === a[axis] + a[size]
            : a[axis] === b[axis] + b[size]) &&
          b[cross] < a[cross] + a[depth] &&
          b[cross] + b[depth] > a[cross],
      );
      if (target) swap(a, target);
    };
    button.onpointerdown = (down) => {
      if (down.button || !down.isPrimary || !setDragging(true)) return;
      button.setPointerCapture(down.pointerId);
      let moved = false,
        target;
      const point = (e) => {
        const area = cell.parentElement.getBoundingClientRect();
        const x = e.clientX - area.left,
          y = e.clientY - area.top;
        return boxes.find(
          (b) =>
            b.id !== id &&
            x >= b.x &&
            x < b.x + b.width &&
            y >= b.y &&
            y < b.y + b.height,
        );
      };
      button.onpointermove = (e) => {
        if (e.pointerId !== down.pointerId) return;
        const dx = e.clientX - down.clientX,
          dy = e.clientY - down.clientY;
        if (
          !moved &&
          Math.hypot(dx, dy) < (down.pointerType === "touch" ? 12 : 6)
        )
          return;
        moved = true;
        cell.classList.add("lifting");
        cell.style.transformOrigin =
          down.clientX -
          cell.parentElement.getBoundingClientRect().left -
          slot().x +
          "px " +
          (down.clientY -
            cell.parentElement.getBoundingClientRect().top -
            slot().y) +
          "px";
        cell.style.transform =
          "translate(" + dx + "px," + dy + "px) scale(.78)";
        if (target) nodes.get(target.id).classList.remove("drop");
        target = point(e);
        if (target) nodes.get(target.id).classList.add("drop");
      };
      function finish(e) {
        if (e.pointerId !== down.pointerId) return;
        button.onpointerup =
          button.onpointermove =
          button.onlostpointercapture =
          button.onpointercancel =
            null;
        cell.classList.remove("lifting");
        cell.style.transform = cell.style.transformOrigin = "";
        if (target) nodes.get(target.id).classList.remove("drop");
        if (moved) {
          button.dataset.dragged = "true";
          setTimeout(() => delete button.dataset.dragged, 350);
          if (e.type === "pointerup" && point(e)) swap(slot(), point(e));
        } else delete button.dataset.dragged;
        setDragging(false);
      }
      button.onpointerup =
        button.onlostpointercapture =
        button.onpointercancel =
          finish;
    };
  }
  return (first, second) => {
    const a = boxes.find((box) => box.id === first);
    const b = boxes.find((box) => box.id === second);
    if (a && b && a !== b) swap(a, b);
  };
}
