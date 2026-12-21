import { vault } from "./privacy.js";

export type NameRow = { id: string; name: string; sealed: string | null };
export function directory(env: Env, id: string) {
  const box = vault(env.CALENDAR_KEY, "directory/" + id);
  function protect(table: "family" | "person", key: string, name: string) {
    const label = table + "/" + key;
    const sealed = box.seal(label, name);
    if (box.open(label, sealed) !== name)
      throw new Error("Name verification failed");
    return [box.tag(name), sealed];
  }
  function insertPerson(name: string) {
    const key = crypto.randomUUID();
    return env.DB.prepare(
      "INSERT OR IGNORE INTO person(id,familyId,name,sealed) VALUES(?,?,?,?)",
    ).bind(key, id, ...protect("person", key, name));
  }
  function insertFamily(name: string) {
    return env.DB.prepare(
      "INSERT INTO family(id,name,sealed) VALUES(?,?,?)",
    ).bind(id, ...protect("family", id, name));
  }
  async function read(table: "family" | "person", rows: NameRow[]) {
    const updates: D1PreparedStatement[] = [];
    const names = rows.map((row) => {
      if (row.sealed !== null)
        return box.open(table + "/" + row.id, row.sealed) as string;
      updates.push(
        env.DB.prepare(
          "UPDATE " +
            table +
            " SET name=?,sealed=? WHERE id=? AND sealed IS NULL",
        ).bind(...protect(table, row.id, row.name), row.id),
      );
      return row.name;
    });
    if (updates.length) await env.DB.batch(updates);
    return names;
  }
  async function people() {
    const { results } = await env.DB.prepare(
      "SELECT id,name,sealed FROM person WHERE familyId=? ORDER BY rowid",
    )
      .bind(id)
      .all<NameRow>();
    return read("person", results);
  }
  async function familyName(row: NameRow) {
    return (await read("family", [row]))[0];
  }
  return { insertPerson, insertFamily, people, familyName };
}
