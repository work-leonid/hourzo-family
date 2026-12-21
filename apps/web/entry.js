// One public asset for the page and the browser's notification handler.
// The worker never starts the calendar, reads account data or handles fetch.
import { registerReminders } from "./reminders.js";
if (typeof document === "undefined") registerReminders();
else import("./app.ts");
