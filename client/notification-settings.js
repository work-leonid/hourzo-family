import { action, el, family } from "./common.js";

export async function notificationSettings(body, client, t, legacyKey) {
  const root = el(body, "alertSettings");
  const status = el(root, "alertMessage", t("Loading…", "Загрузка…"));
  status.setAttribute("role", "status");
  const failure = t(
    "Could not update notifications. Check your connection and try again.",
    "Не удалось обновить уведомления. Проверьте подключение и повторите попытку.",
  );
  const denied = t(
    "Allow notifications for Hourzo in your browser or device settings.",
    "Разрешите уведомления для Hourzo в настройках браузера или устройства.",
  );
  const retry = () =>
    action(root, t("Try again", "Повторить"), () => {
      root.remove();
      notificationSettings(body, client, t, legacyKey);
    });
  let plan;
  try {
    plan = await client.read();
  } catch {
    status.textContent = t(
      "Cannot read settings on this device.",
      "Не удалось прочитать настройки устройства.",
    );
    retry();
    return;
  }
  if (!root.isConnected) return;
  const prefs = plan?.prefs ?? {
    leads: [0],
    morning: "08:00",
    evening: "20:00",
    people: [],
  };
  const controls = el(root, "alertControls");
  const chipGroup = (parent, name, options, selected, onSelect) => {
    const list = el(parent, "alertChoices");
    list.setAttribute("role", "group");
    list.setAttribute("aria-label", name);
    const chips = options.map(([value, label]) => {
      const button = action(list, label, () => {
        button.setAttribute(
          "aria-pressed",
          String(button.getAttribute("aria-pressed") !== "true"),
        );
        onSelect?.();
        changed();
      });
      button.setAttribute("aria-pressed", String(selected.includes(value)));
      return { button, value };
    });
    return () =>
      chips
        .filter(({ button }) => button.getAttribute("aria-pressed") === "true")
        .map(({ value }) => value);
  };
  const heading = t("Tasks and events", "Задачи и события");
  el(controls, "", heading, "strong");
  const intervals = [
    [0, t("At start", "В начале")],
    ...[5, 15, 30].map((n) => [n, t(n + " min before", "За " + n + " мин")]),
    [60, t("1 hour before", "За час")],
    [1440, t("1 day before", "За сутки")],
  ];
  const leads = chipGroup(controls, heading, intervals, prefs.leads);
  const daily = el(controls, "dailyAlerts");
  function digest(title, desc, initial, defaultTime) {
    const row = el(daily, "digestRow");
    const label = el(row, "", "", "label");
    const copy = el(label, "");
    el(copy, "", title, "strong");
    el(copy, "", desc, "small");
    const time = el(row, "", "", "input");
    time.type = "time";
    time.required = true;
    time.value = initial || defaultTime;
    time.setAttribute("aria-label", title);
    const toggle = el(label, "digestSwitch", "", "input");
    toggle.type = "checkbox";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-label", title);
    toggle.checked = !!initial;
    time.disabled = !toggle.checked;
    toggle.onchange = () => {
      time.disabled = !toggle.checked;
      changed();
    };
    time.oninput = changed;
    return () => (toggle.checked ? time.value : "");
  }
  const morning = digest(
    t("Morning digest", "Утренняя сводка"),
    t("Today and unfinished tasks", "Планы на сегодня и остаток дел"),
    prefs.morning,
    "08:00",
  );
  const evening = digest(
    t("Evening digest", "Вечерняя сводка"),
    t("What’s left and tomorrow’s plans", "Что осталось и планы на завтра"),
    prefs.evening,
    "20:00",
  );
  const details = el(controls, "alertDetails", "", "details");
  const summary = el(details, "", "", "summary");
  const people = chipGroup(
    details,
    t("Calendar events", "События календаря"),
    family.map((name) => [name, name]),
    prefs.people || [],
  );
  el(
    details,
    "",
    t(
      "Unassigned events are always included. Personal tasks come from your task list.",
      "Общие события включены всегда. Личные дела берутся из раздела «Задачи».",
    ),
    "small",
  );
  const silence = el(controls, "alertDetails", "", "details");
  const quietTitle = t("Quiet hours", "Тихие часы");
  const quietSummary = el(silence, "", quietTitle, "summary");
  const quietRow = el(silence, "digestRow quietRow");
  const quietToggle = el(quietRow, "digestSwitch", "", "input");
  quietToggle.type = "checkbox";
  quietToggle.setAttribute("role", "switch");
  quietToggle.setAttribute("aria-label", quietTitle);
  quietToggle.checked = !!prefs.quiet;
  function timeField(label, value) {
    const input = el(quietRow, "", "", "input");
    input.type = "time";
    input.required = true;
    input.value = value;
    input.setAttribute("aria-label", label);
    input.oninput = changed;
    return input;
  }
  const start = timeField(
    t("Quiet from", "Начало тишины"),
    prefs.quiet?.start || "22:00",
  );
  el(quietRow, "", "–", "span");
  const end = timeField(
    t("Quiet until", "Конец тишины"),
    prefs.quiet?.end || "08:00",
  );
  quietToggle.onchange = changed;
  const quietNote = el(silence, "", "", "small");
  const overrides = { ...prefs.overrides };
  const custom = el(controls, "alertDetails customAlerts", "", "details");
  const customSummary = el(custom, "", "", "summary");
  let loaded = false;
  custom.ontoggle = async () => {
    if (!custom.open || loaded) return;
    loaded = true;
    const note = el(custom, "", t("Loading…", "Загрузка…"), "small");
    let options;
    try {
      options = await client.upcoming();
    } catch {
      note.textContent = failure;
      loaded = false;
      custom.addEventListener("toggle", () => note.remove(), { once: true });
      return;
    }
    if (!options.length) {
      note.textContent = t(
        "No timed tasks or events in the next 30 days.",
        "В ближайшие 30 дней нет дел и событий со временем.",
      );
      return;
    }
    note.textContent = t(
      "Choose a timed item in the next 30 days. Changes apply to the whole series.",
      "Выберите запись на ближайшие 30 дней. Для повторений настройка действует на всю серию.",
    );
    const select = el(custom, "", "", "select");
    select.setAttribute("aria-label", t("Task or event", "Задача или событие"));
    select.add(new Option(t("Choose an item", "Выбрать запись"), ""));
    const date = new Intl.DateTimeFormat(
      document.documentElement.lang || "ru",
      { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
    );
    for (const item of options) {
      const kind =
        item.type === "task" ? t("Task", "Задача") : t("Event", "Событие");
      select.add(
        new Option(
          date.format(item.at) + " · " + kind + " · " + item.title,
          item.key,
        ),
      );
    }
    const fields = el(custom, "customFields");
    function render() {
      fields.replaceChildren();
      const key = select.value;
      if (!key) return;
      const read = chipGroup(
        fields,
        select.selectedOptions[0].text,
        intervals,
        overrides[key] ?? leads(),
        () => {
          overrides[key] = read();
          update();
        },
      );
      const hint = el(fields, "", "", "small");
      const reset = action(
        fields,
        t("Use defaults", "Вернуть общие настройки"),
        () => {
          delete overrides[key];
          render();
          changed();
        },
      );
      function update() {
        reset.hidden = !overrides[key];
        hint.textContent =
          overrides[key]?.length === 0
            ? t(
                "Reminders off for this item",
                "Напоминания для записи отключены",
              )
            : !overrides[key]
              ? t("Using default intervals", "Действуют общие настройки")
              : "";
      }
      update();
    }
    select.onchange = render;
    custom.refreshDefaults = () => {
      if (select.value && !overrides[select.value]) render();
    };
  };
  el(
    controls,
    "alertPrivacy",
    t(
      "Alerts use device time and hide names and titles. Only delivery times and random codes accompany the subscription.",
      "Время берётся с устройства. Имена и названия скрыты. Вместе с подпиской сервер получает время доставки и случайные коды.",
    ),
    "small",
  );
  root.append(status);
  let enable;
  const save = action(root, "", () => apply(false));
  save.className = "primary";
  const off = action(
    root,
    t("Turn off on this device", "Отключить на этом устройстве"),
    () => apply(true),
  );
  off.className = "stopAlerts";
  let active = !!plan;
  let busy = false;
  function paint() {
    start.disabled = end.disabled = !quietToggle.checked;
    const same = quietToggle.checked && start.value === end.value;
    quietNote.textContent = same
      ? t("Choose different times", "Выберите разное время")
      : t(
          "Reminders and digests during quiet hours are skipped.",
          "В это время напоминания и сводки пропускаются.",
        );
    quietSummary.textContent =
      quietTitle +
      (quietToggle.checked ? " · " + start.value + "–" + end.value : "");
    const count = Object.keys(overrides).length;
    customSummary.textContent =
      t("Individual reminders", "Отдельные напоминания") +
      (count ? " · " + count : "");
    summary.textContent =
      t("Events", "События") +
      " · " +
      (people().join(", ") || t("Whole family", "Вся семья"));
    save.textContent = active
      ? t("Save changes", "Сохранить изменения")
      : t("Enable on this device", "Включить на этом устройстве");
    save.disabled =
      busy ||
      !enable ||
      same ||
      !(
        morning() ||
        evening() ||
        leads().length ||
        Object.values(overrides).some((list) => list.length)
      ) ||
      !!controls.querySelector("input:invalid");
    controls.inert = busy;
    off.hidden = !active && localStorage.getItem(legacyKey) !== "on";
    off.disabled = busy;
  }
  function changed() {
    custom.refreshDefaults?.();
    if (enable) status.textContent = "";
    paint();
  }
  async function apply(disable) {
    if (busy) return;
    busy = true;
    paint();
    status.textContent = t("Saving…", "Сохраняю…");
    try {
      if (disable) {
        if (active) await client.disable();
      } else
        await enable({
          morning: morning(),
          evening: evening(),
          leads: leads(),
          people: people(),
          ...(quietToggle.checked
            ? { quiet: { start: start.value, end: end.value } }
            : {}),
          ...(Object.keys(overrides).length ? { overrides } : {}),
        });
      active = !disable;
      localStorage.removeItem(legacyKey);
      status.textContent = disable
        ? t("Notifications off", "Уведомления отключены")
        : t("Notifications saved", "Настройки сохранены");
    } catch (error) {
      status.textContent =
        error.name === "NotAllowedError" || Notification.permission === "denied"
          ? denied
          : failure;
    } finally {
      busy = false;
      paint();
    }
  }
  paint();
  if (Notification.permission === "denied") {
    status.textContent = denied;
    return;
  }
  try {
    enable = await client.prepare();
    status.textContent = "";
    paint();
  } catch {
    status.textContent = failure;
    retry();
  }
}
