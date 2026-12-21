// Calendar participants are names, not accounts. Match only complete names.
const key = name => name.trim().normalize().toLowerCase();
const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const letters = name => Array.from(segments.segment(name), part => part.segment);

function hueFor(name, used) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  let hue = hash % 360;
  const separation = Math.min(45, 180 / (used.length + 1));
  for (let i = 0; i < 360; i++) {
    if (used.every(other => Math.abs((hue - other + 540) % 360 - 180) >= separation)) break;
    hue = (hue + 137) % 360;
  }
  return hue;
}

export function familyAvatars(people, accounts = []) {
  const styles = new Map();
  const used = [];
  // Access-only accounts cannot change the calendar's palette or initials.
  for (const group of [people, accounts]) {
    const names = [...new Set(group.map(key))].filter(n => !styles.has(n)).sort();
    for (const name of names) {
      const hue = hueFor(name, used);
      used.push(hue);
      const [first = "?", second = ""] = letters(name);
      const ambiguous = names.some(n => n !== name && n.startsWith(first)) ||
        [...styles.keys()].some(n => n.startsWith(first));
      const suffix = name.split(/\s+/).at(-1);
      const extra = suffix !== name ? letters(suffix)[0] : second;
      const text = (first + (ambiguous ? extra : "")).toUpperCase();
      styles.set(name, { hue, text });
    }
  }

  return name => {
    const { hue, text } = styles.get(key(name));
    const avatar = document.createElement("b");
    avatar.className = "familyAvatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.style.setProperty("--avatar-hue", hue);
    avatar.textContent = text;
    return avatar;
  };
}
