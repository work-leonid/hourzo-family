import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  createHmac,
} from "node:crypto";

// A distinct context for each Durable Object and D1 family. Never use the
// authentication secret here: rotating OAuth/session secrets must be safe.
export function vault(secret, scope) {
  if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error("Missing calendar key");
  const derive = (purpose) =>
    Buffer.from(
      hkdfSync(
        "sha256",
        Buffer.from(secret, "hex"),
        Buffer.from(scope),
        Buffer.from("hourzo/v1/" + purpose),
        32,
      ),
    );
  const key = derive("content");
  function seal(label, value) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(label));
    const data = Buffer.concat([
      cipher.update(JSON.stringify(value), "utf8"),
      cipher.final(),
    ]);
    return (
      "v1." +
      Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64")
    );
  }
  function open(label, value) {
    if (!value.startsWith("v1.")) throw new Error("Invalid encrypted field");
    const data = Buffer.from(value.slice(3), "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    decipher.setAAD(Buffer.from(label));
    decipher.setAuthTag(data.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([
        decipher.update(data.subarray(28)),
        decipher.final(),
      ]).toString("utf8"),
    );
  }
  function tag(name) {
    return createHmac("sha256", derive("name index"))
      .update(name)
      .digest("hex");
  }
  return { seal, open, tag };
}

export function calendarCodec(box) {
  function encode(table, row) {
    if (table === "plans") {
      const { year, position, id, ...privateData } = row;
      return {
        year,
        position,
        id,
        title: "",
        note: "",
        kind: 0,
        color: 0,
        trip: 0,
        linked: 0,
        category: null,
        weekdays: "[]",
        start_date: row.start_date.slice(0, 4) + "-01-01",
        end_date: row.end_date.slice(0, 4) + "-12-31",
        meta: box.seal("plan/" + id, privateData),
      };
    }
    if (table === "annual")
      return { id: row.id, value: box.seal("annual/" + row.id, row.value) };
    if (table === "history")
      return {
        ...row,
        actor: null,
        items: box.seal("history/" + row.revision, [row.items, row.actor]),
      };
    throw new Error("Unknown calendar table");
  }
  function decode(table, row) {
    if (!row) return row;
    if (table === "plans")
      return { ...row, ...box.open("plan/" + row.id, row.meta) };
    if (table === "annual")
      return { ...row, value: box.open("annual/" + row.id, row.value) };
    if (table === "history") {
      const [items, actor] = box.open("history/" + row.revision, row.items);
      return { ...row, items, actor };
    }
    throw new Error("Unknown calendar table");
  }
  return { encode, decode };
}

// Run once inside a synchronous SQLite transaction. Verify the round trip
// before replacing any row. A failed check rolls back the entire family.
export function protectExisting(sql, box, codec) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS protection (id INTEGER PRIMARY KEY, marker TEXT NOT NULL)",
  );
  const marker = sql
    .exec("SELECT marker FROM protection WHERE id=1")
    .toArray()[0];
  if (marker) {
    if (box.open("check", marker.marker) !== "hourzo")
      throw new Error("Invalid key");
    return;
  }
  for (const table of ["plans", "annual", "history"]) {
    const pk = table === "history" ? "revision" : "id";
    for (const row of sql.exec("SELECT * FROM " + table).toArray()) {
      const encrypted = codec.encode(table, row);
      const verified = codec.decode(table, encrypted);
      if (Object.keys(row).some((k) => row[k] !== verified[k]))
        throw new Error("Migration verification failed");
      const fields = Object.keys(encrypted).filter((k) => k !== pk);
      sql.exec(
        "UPDATE " +
          table +
          " SET " +
          fields.map((k) => k + "=?").join(",") +
          " WHERE " +
          pk +
          "=?",
        ...fields.map((k) => encrypted[k]),
        row[pk],
      );
    }
  }
  sql.exec("INSERT INTO protection VALUES(1,?)", box.seal("check", "hourzo"));
}
