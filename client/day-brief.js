import { action, el } from "./common.js";

export async function showBrief(body, client, t, launch, openDay) {
  const root = el(body, "dayBrief");
  const ru = document.documentElement.lang === "ru";
  const dateText = (value, opts = { day: "numeric", month: "short" }) =>
    new Date(value + "T12:00").toLocaleDateString(ru ? "ru" : "en", opts);
  const clock = (at) =>
    new Date(at).toLocaleTimeString(ru ? "ru" : "en", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const status = el(root, "briefStatus", t("Loading…", "Загрузка…"));
  status.setAttribute("role", "status");
  const stale = t(
    "This reminder has changed or expired.",
    "Это напоминание изменилось или устарело.",
  );
  const failure = t(
    "Check your connection and try again.",
    "Проверьте подключение и попробуйте ещё раз.",
  );
  const errorText = (e) =>
    e.quiet
      ? t(
          "This time is within quiet hours.",
          "Это время попадает в тихие часы.",
        )
      : e.status === 409
        ? stale
        : failure;
  let busy = false;
  async function apply(group, run) {
    if (busy) return;
    busy = true;
    root.inert = true;
    status.textContent = t("Saving…", "Сохраняю…");
    try {
      const message = await run();
      status.textContent = "";
      if (!message) return;
      group.replaceChildren();
      el(group, "briefResult", message).setAttribute("role", "status");
    } catch (e) {
      status.textContent = errorText(e);
      status.scrollIntoView({ block: "nearest" });
    } finally {
      root.inert = false;
      busy = false;
    }
  }
  let digest;
  let summary;
  let version = 0;
  const selectedIds = new Set();
  const taskGroups = new Map();
  let dismissed = false;
  if (launch) {
    const [, token, nonce] = launch;
    try {
      const tick = await client.inspect(token);
      if (!root.isConnected) return;
      digest = tick.digest;
      const intent = await client.consumeClick(token, nonce);
      status.textContent = "";
      if (!digest && !tick.targets.length) status.textContent = stale;
      for (const { ref, index, available } of tick.targets) {
        const group = el(root, "briefGroup");
        if (!available) {
          el(group, "", stale);
          continue;
        }
        el(group, "", ref.title, "strong");
        el(
          group,
          "",
          dateText(
            new Date(ref.at - new Date(ref.at).getTimezoneOffset() * 60000)
              .toISOString()
              .slice(0, 10),
          ) +
            " · " +
            clock(ref.at),
          "small",
        );
        if (ref.type === "task") taskGroups.set(ref.id, group);
        const options = el(group, "briefActions reminderButtons");
        const entries = [
          ["10", t("In 10 min", "Через 10 мин")],
          ["60", t("In an hour", "Через час")],
        ];
        if (ref.type === "task" && !globalThis.planimo.viewer) {
          entries.unshift(["done", t("Complete", "Выполнить")]);
          entries.push(["tomorrow", t("Move to tomorrow", "На завтра")]);
        }
        for (const [key, name] of entries) {
          const run = () =>
            apply(group, async () => {
              const { at, brief } = await client.act(token, index, key);
              if (at) return t("Reminder set for ", "Напомню в ") + clock(at);
              taskGroups.delete(ref.id);
              selectedIds.delete(ref.id);
              if (digest) renderSummary(brief);
              return key === "done"
                ? t("Task completed", "Задача выполнена")
                : t("Moved to tomorrow", "Перенесено на завтра");
            });
          action(options, name, run);
          if (tick.targets.length === 1 && intent === key && !digest)
            await run();
        }
      }
      if (!digest) return;
    } catch (e) {
      status.textContent = errorText(e);
      return;
    }
  }
  const initialVersion = version;
  let data;
  try {
    data = await client.brief();
    if (initialVersion !== version) return;
  } catch (e) {
    status.textContent = errorText(e);
    return;
  }
  if (!root.isConnected) return;
  if (!launch) status.textContent = "";
  renderSummary(data);

  function renderSummary(data, message) {
    version++;
    summary?.remove();
    summary = el(root, "briefSummary");
    if (message)
      el(summary, "briefResult", message).setAttribute("role", "status");
    const {
      today,
      tomorrow,
      done,
      remaining,
      todayTasks,
      todayEvents,
      tomorrowTasks,
      tomorrowEvents,
      due,
      prepare,
      focus,
    } = data;
    const evening = digest ? digest === "evening" : new Date().getHours() >= 17;
    const headline = el(summary, "briefLead");
    el(
      headline,
      "",
      dateText(today, { weekday: "long", day: "numeric", month: "long" }),
      "small",
    );
    el(
      headline,
      "",
      evening
        ? t("Completed today · ", "Выполнено за день · ") + done
        : t("Today’s plan", "Планы на сегодня"),
      "strong",
    );
    if (focus) el(headline, "", focus);
    const blocked = data.blocked || [];
    const candidates = (evening ? remaining : todayTasks)
      .filter(
        (i) =>
          !i.time &&
          !i.routine &&
          (evening ||
            data.gapMinutes == null ||
            !i.minutes ||
            i.minutes <= data.gapMinutes),
      )
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"))
      .slice(0, 8);
    const stats = el(headline, "briefStats");
    stats.textContent = [
      t("Events", "Событий") + " · " + todayEvents.length,
      t("Open today", "На сегодня") + " · " + todayTasks.length,
      blocked.length ? t("Waiting", "Жду") + " · " + blocked.length : "",
    ]
      .filter(Boolean)
      .join("   /   ");
    if (!evening && data.nextTime)
      el(
        headline,
        "",
        t("Next at ", "Следующее в ") +
          data.nextTime +
          " · " +
          data.gapMinutes +
          t(" min left", " мин до начала"),
        "small",
      );
    if (candidates.length) {
      const pick = el(headline, "briefPick");
      const recommend = (i) =>
        (pick.textContent =
          (evening
            ? t("Consider for tomorrow", "На завтра")
            : t("Start with", "С чего начать")) +
          " · " +
          candidates[i].title);
      recommend(0);
    }
    function metadata(parent, item) {
      if (item.due && item.due <= tomorrow)
        el(parent, "", t("Due ", "Срок · ") + dateText(item.due), "small");
      if (item.people?.length) el(parent, "", item.people.join(", "), "small");
    }
    function list(title, items, detail, includeDetails = true) {
      if (!items.length) return;
      const section = el(summary, "briefGroup");
      el(section, "", title, "strong");
      for (const item of items) {
        const line = el(section, "briefLine");
        const stamp = detail(item);
        if (stamp) el(line, "", stamp, "small");
        const label =
          item.title +
          (item.tentative ? t(" (tentative)", " (предварительно)") : "");
        const content = el(line, "briefContent");
        el(content, "", label, item.important ? "strong" : "span");
        if (includeDetails) metadata(content, item);
      }
    }
    function agenda(title, events, tasks) {
      list(
        title,
        [...events, ...tasks].sort((a, b) =>
          (a.time || "24:00").localeCompare(b.time || "24:00"),
        ),
        (item) => item.time || t("No time", "Без времени"),
      );
    }
    list(t("Waiting", "Жду"), blocked, (item) =>
      item.slot?.match(/^\d{4}-/) ? dateText(item.slot) : "",
    );
    if (!evening) agenda(t("Schedule", "Расписание"), todayEvents, todayTasks);
    const left = evening
      ? remaining
      : remaining.filter((i) => i.slot !== today);
    const listed = new Set([...left, ...todayTasks, ...tomorrowTasks]);
    list(
      t("Deadlines", "Сроки"),
      due.filter((i) => !listed.has(i)),
      (i) => dateText(i.due),
      false,
    );
    if (!dismissed && left.length && !globalThis.planimo.viewer) {
      const box = el(summary, "briefGroup");
      el(
        box,
        "",
        (evening
          ? t("Remaining", "Осталось")
          : t("Unfinished", "Незавершённые")) +
          " · " +
          left.length,
        "strong",
      );
      const checks = left.map((task) => {
        const label = el(box, "briefCheck", "", "label");
        const check = el(label, "", "", "input");
        check.type = "checkbox";
        check.checked = selectedIds.has(task.id);
        check.onchange = () => {
          if (check.checked) selectedIds.add(task.id);
          else selectedIds.delete(task.id);
          paint();
        };
        const text = el(label, "briefContent", task.title, "span");
        metadata(text, task);
        return check;
      });
      const choices = el(box, "briefActions");
      const move = action(
        choices,
        evening
          ? t("Move to tomorrow", "Перенести на завтра")
          : t("Move to today", "Перенести на сегодня"),
        async () => {
          const selected = left.filter((_, i) => checks[i].checked);
          if (!selected.length) return;
          await apply(box, async () => {
            const updated = await client.move(selected, today, evening);
            for (const item of selected) {
              selectedIds.delete(item.id);
              taskGroups.get(item.id)?.remove();
              taskGroups.delete(item.id);
            }
            renderSummary(
              updated,
              t("Moved · ", "Перенесено · ") + selected.length,
            );
          });
        },
      );
      action(choices, t("Leave as is", "Оставить как есть"), () => {
        dismissed = true;
        box.remove();
      });
      function paint() {
        move.disabled = !checks.some((input) => input.checked);
      }
      paint();
    }
    if (!todayEvents.length && !todayTasks.length && !evening)
      el(headline, "", t("No plans today", "На сегодня планов нет"));
    agenda(t("Tomorrow", "Завтра"), tomorrowEvents, tomorrowTasks);
    list(t("Prepare ahead", "Подготовиться заранее"), prepare, (i) =>
      dateText(i.date),
    );
    const footer = el(summary, "briefActions");
    if (!globalThis.planimo.viewer) {
      action(footer, t("Open today", "Открыть сегодня"), () => openDay(today));
      action(footer, t("View tomorrow", "Посмотреть завтра"), () =>
        openDay(tomorrow),
      );
    }
  }
}
