// Keep native focus trapping and restoration. Only the active dialog handles Escape.
/** @param {HTMLDialogElement} dialog */
export function bindDialog(dialog, close = () => dialog.close()) {
  dialog.onkeydown = (event) => {
    event.stopPropagation();
    if (
      event.key === "Escape" &&
      !event.isComposing &&
      !event.defaultPrevented
    ) {
      event.preventDefault();
      close();
    }
  };
  dialog.oncancel = (event) => {
    event.preventDefault();
    close();
  };
  function outside(event) {
    const r = dialog.getBoundingClientRect();
    return (
      event.target === dialog &&
      (event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom)
    );
  }
  let backdrop = false;
  dialog.onpointerdown = (event) => {
    backdrop = outside(event);
  };
  dialog.onclick = (event) => {
    if (backdrop && outside(event)) close();
    backdrop = false;
  };
}
