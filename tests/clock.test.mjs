import test from "node:test";
import assert from "node:assert/strict";
import {
  convertTime,
  eventClock,
  displayZone,
  deviceCity,
  validCity,
} from "../shared/clock.js";

test("Travel keeps the event's city, shows both clocks and handles midnight", () => {
  assert.equal(displayZone("auto"), deviceCity());
  assert.equal(
    eventClock("2027-08-01", "15:00", "Asia/Baku", "Asia/Dubai", "ru"),
    "15:00 Баку · 15:00 Дубай",
  );
  assert.equal(
    eventClock("2027-08-01", "15:00", null, "Asia/Dubai", "ru"),
    "15:00",
  );
  assert.equal(
    eventClock("2027-08-01", undefined, null, "Asia/Dubai", "ru"),
    "",
  );
  assert.deepEqual(
    convertTime("2027-01-01", "01:30", "Asia/Dubai", "America/New_York"),
    { day: "2026-12-31", time: "16:30" },
  );
  assert.deepEqual(convertTime("2027-12-31", "22:30", "UTC", "Asia/Kolkata"), {
    day: "2028-01-01",
    time: "04:00",
  });
  assert.equal(validCity("auto"), false);
  assert.equal(validCity("Asia/Invalid"), false);
});
test("Recurring meetings use offsets on the occurrence date and handle clock changes", () => {
  const london = (day, time = "09:00") =>
    convertTime(day, time, "Europe/London", "UTC");
  assert.equal(london("2027-01-04").time, "09:00");
  assert.equal(london("2027-07-05").time, "08:00");
  assert.equal(london("2027-03-28", "01:30"), null);
  assert.equal(london("2027-10-31", "01:30").time, "00:30");
});
