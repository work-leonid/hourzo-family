import { workspaceChoices } from "./workspace-choices.js";
import { currencySymbols } from "../../shared/currencies.js";
import { bindDialog } from "../../shared/dialog.js";
import { city, cityOptions, deviceCity } from "../../shared/clock.js";

type Translate = (en: string, ru: string) => string;
export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  parent: HTMLElement,
  text = "",
  cls = "",
) {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  parent.append(n);
  return n;
}
export function select(
  parent: HTMLElement,
  title: string,
  options: Record<string, string>,
  active?: string,
) {
  const label = node("label", parent, title);
  const list = node("select", label);
  list.setAttribute("aria-label", title);
  for (const [value, text] of Object.entries(options))
    list.add(new Option(text, value, false, value === active));
  return list;
}

export function calendarPreferences(
  prefs: HTMLFormElement,
  values: {
    zone?: string;
    view?: number;
    firstDay?: number;
    currency?: string;
  },
  lang: string,
  t: Translate,
) {
  const zone = select(
    prefs,
    t("Show time in", "Показывать время"),
    {
      auto:
        t("On this device", "Как на устройстве") +
        " · " +
        city(deviceCity(), lang),
      ...cityOptions(lang, values.zone),
    },
    values.zone || "auto",
  );
  zone.dataset.search = t("Find a city", "Найти город");
  node(
    "small",
    prefs,
    t(
      "Device time shows local time alongside the event’s time when travelling.",
      "«Как на устройстве» показывает в поездках и местное время, и время события.",
    ),
  );
  const row = node("div", prefs, "", "row");
  const view = select(
    row,
    t("Default view", "Вид"),
    { 0: t("Year", "Плакат"), 1: t("Seasons", "Сезоны") },
    String(values.view || 0),
  );
  const day = select(
    row,
    t("Week starts", "Начало недели"),
    { 1: t("Monday", "Понедельник"), 0: t("Sunday", "Воскресенье") },
    String(values.firstDay ?? 1),
  );
  const currency = select(
    prefs,
    t("Currency", "Валюта"),
    currencySymbols,
    values.currency || "USD",
  );
  return { zone, view, day, currency };
}

export function settingsChoices(
  root: HTMLElement,
  container: HTMLElement,
  t: Translate,
) {
  const attach = workspaceChoices(container, "settingsChoices", t);
  // Family roles and invitation controls can arrive after the preferences.
  new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (record.type === "attributes" && el instanceof HTMLSelectElement) {
        const button = el.previousElementSibling;
        if (button instanceof HTMLButtonElement) button.disabled = el.disabled;
      }
    }
    root.querySelectorAll("select:not([hidden])").forEach(attach);
  }).observe(root, {
    subtree: true,
    childList: true,
    attributeFilter: ["disabled"],
  });
}

export function mountSettings(
  root: HTMLElement,
  t: Translate,
  render: () => void,
  closeSettings: () => void,
) {
  // Isolate the settings forms from the calendar's global form and grid styles.
  const host = node("div", document.body);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  const sheet = document.querySelector<HTMLLinkElement>(
    'link[href="/app.css"]',
  )!.sheet!;
  style.textContent = Array.from(sheet.cssRules, (r) => r.cssText).join("\n");
  const dialog = document.createElement("dialog");
  dialog.className = "settings-dialog";
  dialog.setAttribute("aria-label", t("Family settings", "Семья и настройки"));
  shadow.append(style, dialog);
  dialog.append(root);
  settingsChoices(root, dialog, t);
  bindDialog(dialog, closeSettings);
  dialog.onclose = () => {
    if (!dialog.open) root.replaceChildren();
  };
  const account = () => {
    document.querySelector<HTMLElement>("#options")!.hidden = true;
    render();
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  document.querySelector<HTMLElement>("#account")!.onclick = account;
  const logo = document.querySelector("h1")!;
  logo.textContent = "Hourzo";

  const link = node("button", document.querySelector(".brand")!, "", "profile");
  link.title = t("Family settings", "Семья и настройки");
  link.setAttribute("aria-haspopup", "dialog");
  link.innerHTML =
    '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M10 2h4l.7 2.7 1.6.7 2.4-1.4 2.8 2.8-1.4 2.4.7 1.6 2.2.6v3.2l-2.5.7-.7 1.5 1.2 2.1-2.6 2.6-2.3-1.3-1.5.6-.6 2.2h-4l-.6-2.2-1.5-.6-2.3 1.3L3 18.9l1.2-2.1-.7-1.5-2.5-.7v-3.2l2.2-.6.7-1.6-1.4-2.4L5.3 4l2.4 1.4 1.6-.7Z"/><circle cx="12" cy="12.5" r="3.6"/></svg>';
  link.setAttribute("aria-label", t("Family settings", "Семья и настройки"));
  link.onclick = account;
  return { dialog, account };
}
