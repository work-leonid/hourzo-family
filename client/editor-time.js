import { normalizedTime } from "../shared/schedule-text.js";
export { normalizedTime };

export function renderTimeChoices(list, raw, choose, en, after = "") {
  list.replaceChildren();
  const value = normalizedTime(raw);
  if (raw && !value) {
    list.textContent = en
      ? "Enter a time from 00:00 to 23:59"
      : "Введите время от 00:00 до 23:59";
    return;
  }
  const minutes = (time) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const base = minutes(value || after);
  const before = Math.min(
    Math.floor(base / 15),
    Math.max(2, 4 - Math.floor((1439 - base) / 15)),
  );
  const choices = value
    ? Array.from({ length: 5 }, (_, i) => base + (i - before) * 15)
    : after
      ? [15, 30, 45, 60, 90].map((delta) => base + delta)
      : [8, 9, 10, 11, 12, 14, 16, 17, 18, 20].map((h) => h * 60);
  for (const n of choices) {
    if (n >= 1440) continue;
    const time =
      String(Math.floor(n / 60)).padStart(2, "0") +
      ":" +
      String(n % 60).padStart(2, "0");
    if (after && time <= after) continue;
    const button = document.createElement("button");
    button.textContent = time;
    button.type = "button";
    button.onclick = () => choose(time);
    button.classList.toggle("chosen", time === value);
    button.setAttribute("aria-pressed", String(time === value));
    list.append(button);
  }
}
