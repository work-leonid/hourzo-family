// Store only a bounded, re-encoded copy in the wish's encrypted workspace.
// Canvas output strips camera metadata, including GPS coordinates.
export async function memoryPhoto(file) {
  if (
    !/^image\/(jpeg|png|webp|avif|heic|heif)$/i.test(file.type) ||
    file.size > 25 * 1024 * 1024
  )
    throw Error("Unsupported photo");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    for (const edge of [800, 640, 480, 360, 256, 180]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", 0.78);
      if (data.startsWith("data:image/jpeg;base64,") && data.length <= 32000)
        return data;
    }
    throw Error("Photo too large");
  } finally {
    bitmap.close();
  }
}

export function dateKey(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function memoryDate(item) {
  return item.doneDate || dateKey(new Date(item.doneAt));
}
