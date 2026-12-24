import { workspaceIndex, connect, removeItem } from "../../shared/workspace.js";
import { day, iso } from "../../shared/dates.js";
import { nextTask } from "./planner-period.js";
const shift = (date, n) => iso(2000, day(2000, date) + n);
export function todayOnDevice(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function waitingFor(model, item) {
  return item.after && model.items.find(t => t.id === item.after && t.type === "task" && !t.done);
}
export function setTaskDone(
  model,
  item,
  done,
  index = workspaceIndex([], model),
) {
  const projectFor = (task) => index.related(task.id, "project")[0]?.item;
  if (done && waitingFor(model, item)) return model;
  item.done = done;
  const project = projectFor(item);
  if (item.done) {
    item.completed = todayOnDevice();
    if (item.cadence && !item.nextId) {
      const next = nextTask(item, crypto.randomUUID(), shift);
      if (next) {
        item.nextId = next.id;
        model.items.push(next);
        if (project) model = connect(model, next.id, project.id, "partOf");
      }
    }
  } else {
    // Undo only an untouched copy. Keep any edits to the next occurrence.
    const next = item.nextId && index.get(item.nextId);
    if (
      next &&
      projectFor(next) === project &&
      JSON.stringify(next) === JSON.stringify(nextTask(item, next.id, shift))
    ) {
      model = removeItem(model, next.id);
      delete item.nextId;
    }
    delete item.completed;
  }
  return model;
}
