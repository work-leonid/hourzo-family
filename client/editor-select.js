// One floating list for all the editor's selects. Native options remain the
// source of truth for values, translations and the existing change handlers.
export function createEditorSelects(form, panel, { empty, mobile }) {
  const search = panel.querySelector("input") || document.createElement("input");
  const list = panel.querySelector("#choiceList, [data-choice-list]");
  let active;
  const controller = new AbortController();
  const { signal } = controller;

  function close(restoreFocus = false) {
    if (!active) return;
    const { button } = active;
    active = null;
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (restoreFocus) button.focus({ preventScroll: true });
  }

  function position() {
    if (!active || form.hidden) return;
    const { button, wide } = active;
    const anchor = (wide ? button.parentElement : button).getBoundingClientRect();
    const view = window.visualViewport;
    const top = (view?.offsetTop ?? 0) + 8;
    const bottom = top + (view?.height ?? innerHeight) - 16;
    const above = anchor.top - top - 5;
    const below = bottom - anchor.bottom - 5;
    const width = wide ? anchor.width : Math.max(170, anchor.width);
    const left = wide ? anchor.left : Math.max(form.getBoundingClientRect().left + 6, anchor.right - width);
    panel.style.width = width + "px";
    panel.style.left = Math.min(left, innerWidth - width - 6) + "px";
    const up = below < panel.offsetHeight + list.scrollHeight - list.clientHeight && above > below;
    panel.style.maxHeight = Math.max(0, up ? above : below) + "px";
    panel.style.top = (up ? anchor.top - panel.offsetHeight - 5 : anchor.bottom + 5) + "px";
  }

  function icon(symbol) {
    const node = document.createElement("span");
    node.className = "choiceIcon";
    node.setAttribute("aria-hidden", "true");
    node.textContent = symbol;
    return node;
  }

  function render() {
    const { select, sync, icons } = active;
    const query = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const option of select.options) {
      if (option.hidden || !option.text.toLowerCase().includes(query)) continue;
      const item = document.createElement("button");
      item.type = "button";
      item.textContent = option.text;
      if (icons) {
        item.prepend(icon(icons[option.value]));
        if (option.value === active.fullRow) item.classList.add("longChoice");
      }
      item.disabled = option.disabled;
      item.setAttribute("aria-pressed", String(option.selected));
      item.onclick = () => {
        if (option.selected) return close(true);
        select.value = option.value;
        close(true);
        select.dispatchEvent(new Event("change", { bubbles: true }));
        sync();
      };
      list.append(item);
    }
    if (!list.childElementCount) list.textContent = empty;
    list.scrollTop = 0;
    if (!query) position();
  }

  function attach(select, { placeholder, compact = false, icons, fullRow, id = select.id + "Button" } = {}) {
    if (placeholder && !search.parentNode) {
      search.type = "search";
      search.autocomplete = "off";
      panel.prepend(search);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.id = id;
    button.className = compact ? "editorSelect compact" : "editorField editorSelect";
    button.setAttribute("aria-controls", panel.id);
    button.setAttribute("aria-expanded", "false");
    const value = document.createElement("span");
    const symbol = icons && icon("");
    if (symbol) button.append(symbol);
    button.append(value);
    select.hidden = true;
    select.before(button);
    function sync() {
      const text = select.selectedOptions[0]?.textContent || "";
      if (symbol) symbol.textContent = icons[select.value] || "";
      if (value.textContent !== text) value.textContent = text;
      button.title = text;
      button.setAttribute("aria-label", select.getAttribute("aria-label") + " · " + text);
    }
    button.onclick = () => {
      const same = active?.button === button;
      close();
      if (same) return;
      active = { button, select, sync, icons, fullRow, wide: !!placeholder };
      list.classList.toggle("illustrated", !!icons);
      button.setAttribute("aria-expanded", "true");
      panel.setAttribute("aria-labelledby", id);
      search.value = "";
      search.hidden = !placeholder;
      search.placeholder = placeholder || "";
      search.setAttribute("aria-label", search.placeholder);
      panel.hidden = false;
      render();
      if (placeholder && !mobile.matches) search.focus({ preventScroll: true });
      else if (!placeholder) {
        const item = list.querySelector('[aria-pressed="true"]') || list.firstElementChild;
        item?.focus({ preventScroll: true });
        if (item) list.scrollTop = item.offsetTop - list.offsetTop - list.clientHeight / 2;
      }
    };
    sync();
    return sync;
  }

  search.oninput = render;
  panel.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter" && event.target === search) {
      event.preventDefault();
      list.querySelector("button:enabled")?.click();
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = [...list.querySelectorAll("button:enabled")];
      const index = items.indexOf(event.target);
      const delta = event.key === "ArrowDown" ? 1 : -1;
      if (items.length) items[index < 0 ? (delta > 0 ? 0 : items.length - 1) : (index + delta + items.length) % items.length].focus();
    }
  };
  form.addEventListener("click", (event) => {
    if (!event.target.closest(".editorSelect") && !event.composedPath().includes(panel)) close();
  }, { capture: true, signal });
  form.addEventListener("scroll", position, {signal});
  window.addEventListener("resize", position, {signal});
  window.visualViewport?.addEventListener("resize", position, {signal});
  window.visualViewport?.addEventListener("scroll", position, {signal});
  return { attach, close, destroy() { close(); controller.abort(); } };
}
