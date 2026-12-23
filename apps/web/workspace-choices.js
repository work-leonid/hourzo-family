import styles from "./workspace-choices.css" with { type: "text" };
import { createEditorSelects } from "../../client/editor-select.js";

// One list per focus boundary. Keep it inside the dialog for native focus trapping.
export function workspaceChoices(root, id, t, signal) {
  const panel = document.createElement("div");
  panel.hidden = true;
  panel.id = id;
  panel.className = "workspaceChoices";
  panel.innerHTML = "<div data-choice-list></div>";
  const style = document.createElement("style");
  style.textContent = styles;
  panel.append(style);
  root.append(panel);
  const choices = createEditorSelects(root, panel, {
    empty: t("No matches", "Ничего не найдено"),
    mobile: matchMedia("(pointer:coarse)"),
  });

  root.addEventListener(
    "keydown",
    (event) => {
      if (panel.hidden || event.isComposing || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      choices.close(true);
    },
    { capture: true, signal },
  );
  root.addEventListener(
    "focusin",
    (event) => {
      if (
        event.target !== root &&
        !event.composedPath().includes(panel) &&
        !event.target.closest('[aria-controls="' + id + '"]')
      )
        choices.close();
    },
    { signal },
  );
  root.addEventListener("close", () => choices.close(), { signal });
  signal?.addEventListener("abort", () => choices.destroy(), { once: true });
  let index = 0;
  return (select) => {
    const sync = choices.attach(select, {
      id: select.id ? select.id + "Button" : id + ++index,
      compact: true,
      placeholder: select.dataset.search,
    });
    const button = select.previousElementSibling;
    button.classList.add("workspaceChoice");
    button.disabled = select.disabled;
    select.addEventListener("refresh-choice", sync);
    return button;
  };
}
