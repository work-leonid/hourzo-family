// Sample only visible artwork. Shadows, white highlights and transparent
// padding shouldn't decide the hue of the whole board.
export function wishTones(pixels) {
  const bins = Array.from({length:24}, (_, i) => ({hue:i * 15, weight:0}));
  let visible = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (pixels[i + 3] < 192) continue;
    visible++;
    const high = Math.max(r, g, b);
    const chroma = high - Math.min(r, g, b);
    if (chroma < 22 || high < 48) continue;
    const sector = high === r ? (g - b) / chroma
      : high === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
    bins[Math.round((sector + 6) * 4) % 24].weight += chroma;
  }
  bins.sort((a, b) => b.weight - a.weight);
  const main = bins[0];
  if (!visible || main.weight < visible * 3) return ["#a4bcd0", "#e3ded5"];
  const second = bins.find(bin => {
    const d = Math.abs(bin.hue - main.hue);
    return d >= 45 && d <= 315 && bin.weight >= main.weight * .18;
  });
  return [`hsl(${main.hue} 70% 68%)`, `hsl(${second?.hue ?? main.hue + 24} 84% 82%)`];
}

const cache = new Map();
export function tintArtwork(face, img, key) {
  const apply = ([tone, accent]) => {
    face.style.setProperty("--tone", tone);
    face.style.setProperty("--highlight", accent);
  };
  if (cache.has(key)) return apply(cache.get(key));
  face.style.removeProperty("--tone");
  face.style.removeProperty("--highlight");
  img.addEventListener("load", () => {
    if (!face.contains(img) || !face.isConnected) return;
    if (cache.has(key)) return apply(cache.get(key));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    try {
      ctx.drawImage(img, 0, 0, 32, 32);
      const tones = wishTones(ctx.getImageData(0, 0, 32, 32).data);
      if (cache.size >= 256) cache.delete(cache.keys().next().value);
      cache.set(key, tones);
      apply(tones);
    } catch {
      // The neutral CSS background also works when canvas reads are blocked.
    }
  }, {once:true});
}
