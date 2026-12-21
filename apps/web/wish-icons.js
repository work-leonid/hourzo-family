import { icons } from "./wish-layout.js";

export const symbols = {
  "steering-wheel": "🛞", "electric-car": "🔋", car: "🚗", "coral-atoll": "🪸",
  island: "🏝️", briefcase: "💼", laptop: "💻", house: "🏡", guitar: "🎸",
  bicycle: "🚲", camera: "📷", dog: "🐶", sailboat: "⛵", mountain: "🏔️",
  "hot-air-balloon": "🎈", airplane: "✈️", "id-card": "🪪", star: "⭐",
};

export function searchIcons(query) {
  const text = query.trim().toLowerCase();
  return Object.keys(symbols).filter(key =>
    key.includes(text) || (key !== "star" && icons[key].test(text))
  );
}

// Only fixed symbols enter the SVG, never a wish title or user-provided markup.
export function loadImage(img, key) {
  const symbol = Object.hasOwn(symbols, key) ? symbols[key] : symbols.star;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><text x="80" y="122" font-size="114" text-anchor="middle">${symbol}</text></svg>`;
  img.src = "data:image/svg+xml," + encodeURIComponent(svg);
}
