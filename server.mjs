import { fileURLToPath } from "node:url";
import { openCalendar } from "./server/database.mjs";
import { calendarServer } from "./server/api.mjs";
const port = Number(process.env.PORT || 4327);
const host = "127.0.0.1:" + port;
const dir =
  process.env.DATA_DIR || fileURLToPath(new URL("./data", import.meta.url));
const calendar = openCalendar(dir);
calendarServer(calendar, host).listen(port, "127.0.0.1", () =>
  console.log("http://" + host),
);
// Also runs after waking from sleep. A completed daily snapshot is never replaced.
setInterval(
  () => {
    try {
      calendar.backup();
    } catch (err) {
      console.error("Не удалось создать резервную копию", err);
    }
  },
  15 * 60 * 1000,
).unref();
