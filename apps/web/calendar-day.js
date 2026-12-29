import { waitingFor } from "./completion.js";
import { workspace } from "../../shared/workspace.js";
import { familyMentions } from "./planner-title.js";

import { taskOrderTime } from "./planner-period.js";

export function calendarDay({ store, lang, viewer, updateTasks, t }) {
  const drafts = new Map();
  let pending = Promise.resolve();
  function saveChange(change) {
    const write = pending.then(async () => {
      const planner = await import("./planner.js");
      const { mine, locked, doc } = await (store.loadPlanner || store.load)();
      if (locked) throw Error("Locked");
      const model = change(
        workspace(structuredClone(mine.planner)),
        doc,
        planner,
      );
      await store.savePlanner(mine.planner, model);
      updateTasks(model);
    });
    pending = write.catch(() => {});
    return write;
  }
  globalThis.planimo.calendarTasksSaved = () => pending;
  const format = new Intl.DateTimeFormat(lang, {
    weekday: "short",
    day: "numeric",
    month: "long",
  });
  function add(parent, tag, text, cls) {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function action(parent, label, cls, run) {
    const button = add(parent, "button", label, cls);
    button.onclick = run;
    return button;
  }
  return (root, data) => {
    root.replaceChildren();
    root.classList.add("calendarDay");
    if (!data) {
      add(
        root,
        "p",
        viewer
          ? t(
              "Choose a day to see events",
              "Выберите день, чтобы увидеть события",
            )
          : t(
              "Choose a day to view or add plans",
              "Выберите день, чтобы посмотреть или добавить планы",
            ),
        "dateHint",
      );
      return;
    }
    const { date, day, events, tasks, create } = data;
    const head = add(root, "div", "", "dateActions");
    head.dataset.day = day;
    const stamp = add(
      head,
      "time",
      format.format(new Date(date + "T12:00")),
      "dayStamp",
    );
    stamp.dateTime = date;
    if (data.close)
      action(head, "×", "closeDate", data.close).setAttribute(
        "aria-label",
        t("Close", "Закрыть"),
      );
    const editor = add(root, "div", "", "dateEditor");
    if (!viewer) {
      const start = action(head, t("Task", "Задача"), "newDayTask", () => {
        if (!drafts.has(date)) drafts.set(date, { text: "" });
        compose(drafts.get(date), true);
      });
      action(head, t("Event", "Событие"), "newDayEvent", create);
      function compose(draft, focus) {
        start.setAttribute("aria-expanded", "true");
        editor.replaceChildren();
        const input = add(editor, "input", "", "dayInput");
        input.placeholder = t("Task name", "Название задачи");
        input.setAttribute("aria-label", input.placeholder);
        input.value = draft.text;
        input.oninput = () => {
          draft.text = input.value;
          save.disabled = !input.value.trim();
        };
        function clear() {
          if (draft.saving) return;
          drafts.delete(date);
          editor.replaceChildren();
          start.setAttribute("aria-expanded", "false");
          start.focus({ preventScroll: true });
        }
        const cancel = action(editor, "×", "dayCancel", clear);
        cancel.setAttribute("aria-label", t("Cancel", "Отмена"));
        const save = action(editor, "✓", "daySave", async () => {
          if (!input.value.trim() || draft.saving) return;
          draft.saving = true;
          input.disabled = cancel.disabled = save.disabled = true;
          try {
            let task;
            await saveChange((model, doc, { taskFromText }) => {
              task = taskFromText(
                draft.text.trim(),
                date,
                familyMentions(doc.people || []),
                globalThis.planimo.prefs?.currency || model.currency || "USD",
              );
              model.items.push(task);
              return model;
            });
            drafts.delete(date);
            if (root.querySelector("time")?.dateTime === date) {
              root.querySelector(".dateEditor")?.replaceChildren();
              root
                .querySelector(".newDayTask")
                ?.setAttribute("aria-expanded", "false");
              if (task.slot !== date)
                action(
                  root,
                  t("Added to ", "Добавлено на ") +
                    format.format(new Date(task.slot + "T12:00")),
                  "savedDate",
                  () => globalThis.planimo.openPlanner(task.slot),
                );
            }
          } catch {
            draft.saving = false;
            draft.error = t(
              "Couldn't save. Try again.",
              "Не удалось сохранить. Попробуйте ещё раз.",
            );
            if (root.querySelector("time")?.dateTime === date)
              globalThis.planimo.drawCalendarDay(root, data);
          }
        });
        save.setAttribute("aria-label", t("Save", "Сохранить"));
        input.onkeydown = (e) => {
          if (e.isComposing) return;
          e.stopPropagation();
          if (e.key === "Enter") save.click();
          if (e.key === "Escape") clear();
        };
        cancel.disabled = input.disabled = !!draft.saving;
        save.disabled = !!draft.saving || !input.value.trim();
        if (draft.error)
          add(editor, "small", draft.error, "dayError").setAttribute(
            "role",
            "alert",
          );
        if (focus) input.focus();
      }
      if (drafts.has(date)) compose(drafts.get(date), false);
    }
    const items = [
      ...events,
      ...tasks.map((task) => ({
        task,
        time: taskOrderTime(task),
      })),
    ];
    items.sort(
      (a, b) =>
        Number(!!a.task?.done) - Number(!!b.task?.done) ||
        (a.time || "24:00").localeCompare(b.time || "24:00"),
    );
    for (const { task, text, color, edit, tentative } of items) {
      if (!task) {
        const row = action(root, text, "dayEvent", edit);
        if (tentative) row.classList.add("tentative");
        row.style.setProperty("--event-color", color);
        continue;
      }
      const when =
        task.time ||
        {
          morning: t("Morning", "Утром"),
          afternoon: t("Afternoon", "Днём"),
          evening: t("Evening", "Вечером"),
        }[task.part];
      const line = add(root, "div", "", "calendarTask");
      const check = add(line, "input", "", "dayCheck");
      check.type = "checkbox";
      check.checked = !!task.done;
      check.setAttribute("aria-label", task.title);
      check.onchange = async () => {
        check.disabled = true;
        try {
          await saveChange((model, doc, { setTaskDone }) => {
            const current = model.items.find(
              (item) => item.id === task.id && item.type === "task",
            );
            if (!current) throw Error("Missing task");
            if ((check.checked && waitingFor(model,current)) ||
                doc.assignments?.some(a => a.from === globalThis.planimo.uid && a.id === current.id))
              throw Error("Task is waiting");
            return setTaskDone(model, current, check.checked);
          });
        } catch {
          check.checked = !!task.done;
          add(
            line,
            "small",
            t("Couldn't save", "Не удалось сохранить"),
            "dayError",
          );
        } finally {
          check.disabled = false;
        }
      };
      const row = action(
        line,
        [when, task.title].filter(Boolean).join(" · "),
        "dayTask",
        () => {
          data.close?.();
          globalThis.planimo.openPlanner(date);
        },
      );
      row.classList.toggle("done", !!task.done);
    }
    if (!items.length)
      add(
        root,
        "p",
        t("No plans for this day", "На этот день планов нет"),
        "dateHint",
      );
  };
}
