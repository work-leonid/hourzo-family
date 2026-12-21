export function deviceCity() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
export function displayZone(zone) {
  return zone && zone !== "auto" ? zone : deviceCity();
}
export function validCity(zone) {
  if (typeof zone !== "string" || zone.length > 80 || !/^[A-Za-z]/.test(zone))
    return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
const cities = new Map(
  Object.entries({
    Baku: "Баку",
    Dubai: "Дубай",
    Moscow: "Москва",
    Istanbul: "Стамбул",
    London: "Лондон",
    Paris: "Париж",
    Berlin: "Берлин",
    New_York: "Нью-Йорк",
    Los_Angeles: "Лос-Анджелес",
    Tbilisi: "Тбилиси",
    Yerevan: "Ереван",
    Almaty: "Алматы",
    Bangkok: "Бангкок",
    Tokyo: "Токио",
    Lisbon: "Лиссабон",
    Madrid: "Мадрид",
    Rome: "Рим",
    Singapore: "Сингапур",
    Shanghai: "Шанхай",
    Seoul: "Сеул",
    Athens: "Афины",
    Minsk: "Минск",
    Belgrade: "Белград",
    Antalya: "Анталья",
    Samara: "Самара",
    Yekaterinburg: "Екатеринбург",
    Novosibirsk: "Новосибирск",
    Vladivostok: "Владивосток",
    Bishkek: "Бишкек",
    Tashkent: "Ташкент",
    Sydney: "Сидней",
    Toronto: "Торонто",
    Helsinki: "Хельсинки",
    Vienna: "Вена",
    Amsterdam: "Амстердам",
    Prague: "Прага",
    Warsaw: "Варшава",
  }),
);
export function city(zone, lang) {
  const key = zone.split("/").pop();
  return (lang !== "en" && cities.get(key)) || key.replaceAll("_", " ");
}
export function cityOptions(lang, selected) {
  const zones = new Set([
    deviceCity(),
    "UTC",
    ...Intl.supportedValuesOf("timeZone"),
  ]);
  if (selected && selected !== "auto") zones.add(selected);
  const collator = new Intl.Collator(lang);
  return Object.fromEntries(
    [...zones]
      .map((z) => [z, city(z, lang)])
      .sort((a, b) => collator.compare(a[1], b[1])),
  );
}

const formats = new Map();
// Express the wall clock as UTC components so the host's own offset never participates.
function wall(ms, timeZone) {
  if (!formats.has(timeZone))
    formats.set(
      timeZone,
      new Intl.DateTimeFormat("sv-SE", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    );
  const parts = Object.fromEntries(
    formats
      .get(timeZone)
      .formatToParts(ms)
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(
    +parts.year,
    +parts.month - 1,
    +parts.day,
    +parts.hour,
    +parts.minute,
  );
}
export function convertTime(day, time, source, target) {
  const requested = Date.parse(day + "T" + time + ":00Z");
  // Try offsets on either side of a clock change. Prefer the first occurrence
  // of a repeated hour. A skipped hour has no exact match.
  for (const probe of [requested - 86400000, requested + 86400000]) {
    const instant = requested - (wall(probe, source) - probe);
    if (wall(instant, source) !== requested) continue;
    const local = new Date(wall(instant, target)).toISOString();
    return { day: local.slice(0, 10), time: local.slice(11, 16) };
  }
  return null;
}
export function eventClock(day, time, source, target, lang) {
  if (!time || !source) return time || "";
  const original = time + " " + city(source, lang);
  const local = convertTime(day, time, source, target);
  if (!local)
    return (
      original +
      (lang === "en"
        ? " · Check daylight saving change"
        : " · Проверьте перевод часов")
    );
  if (source === target) return original;
  const date =
    local.day === day
      ? ""
      : new Date(local.day + "T00:00Z").toLocaleDateString(lang, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }) + " ";
  return original + " · " + date + local.time + " " + city(target, lang);
}
