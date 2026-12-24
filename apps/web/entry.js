import { registerReminders } from "./reminders.js";
import { offlineWorker } from "./offline.js";
if (typeof document === "undefined") {
  registerReminders();
  offlineWorker();
} else import("./app.ts");
