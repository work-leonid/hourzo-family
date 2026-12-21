const limit = 5 * 1024 * 1024;
const media = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const json = Response.json;
export async function familyFiles(
  req: Request,
  bucket: R2Bucket,
  id: string,
  path: string,
  write: boolean,
) {
  const prefix = id + "/";
  if (path === "/files") {
    const { objects } = await bucket.list({
      prefix,
      include: ["customMetadata"],
      limit: 101,
    });
    if (req.method === "GET")
      return json(
        objects.map((x) => ({
          id: x.key.slice(prefix.length),
          name: x.customMetadata?.name,
          size: x.size,
        })),
      );
    if (!write || req.method !== "POST") return json({}, { status: 403 });
    const type = req.headers.get("Content-Type") || "";
    const length = Number(req.headers.get("Content-Length"));
    const name = new URL(req.url).searchParams.get("name");
    if (
      !name ||
      name.length > 128 ||
      !media.includes(type) ||
      !length ||
      length > limit ||
      objects.length >= 100
    )
      return json({}, { status: 400 });
    const key = crypto.randomUUID();
    const buffer = await req.arrayBuffer();
    if (buffer.byteLength !== length) return json({}, { status: 400 });
    await bucket.put(prefix + key, buffer, {
      customMetadata: { name },
      httpMetadata: { contentType: type },
    });
    return json({ id: key });
  }
  const match = path.match(/^\/files\/([a-f0-9-]{36})$/);
  if (!match) return json({}, { status: 404 });
  const key = prefix + match[1];
  if (req.method === "DELETE" && write) {
    await bucket.delete(key);
    return json({});
  }
  if (req.method !== "GET") return json({}, { status: 403 });
  const file = await bucket.get(key);
  if (!file) return json({}, { status: 404 });
  const name = encodeURIComponent(
    file.customMetadata?.name || "file",
  ).replaceAll("'", "%27");
  return new Response(file.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment; filename*=UTF-8''" + name,
    },
  });
}
