import { normalize } from "./model.mjs";
export const includesPhone = (r, n) =>
  !r.missing && !!n && (r.phone === n || r.alternate === n);
export function snapshot(rows, contacts) {
  if (!Array.isArray(contacts) || !contacts.length)
    throw Error("No usable numbers returned. Previous directory kept.");
  const local = rows.filter((r) => !r.pos);
  const previous = new Map(rows.filter((r) => r.pos).map((r) => [r.id, r]));
  const ids = new Set(local.map((r) => r.id));
  const synced = contacts.map(({ id, name, phone, alternate }) => {
    if (
      typeof id !== "string" ||
      !id.startsWith("mra:") ||
      ids.has(id) ||
      typeof name !== "string" ||
      !name.trim() ||
      normalize(phone) !== phone ||
      !phone ||
      (alternate && normalize(alternate) !== alternate)
    )
      throw Error(
        "Invalid or duplicate MyRepairApp record. Previous directory kept.",
      );
    ids.add(id);
    const record = {
      id,
      name,
      phone,
      pos: true,
      tags: previous.get(id)?.tags ?? [],
    };
    if (alternate) record.alternate = alternate;
    return record;
  });
  const dropped = [...previous.values()].filter((r) => !ids.has(r.id));
  return {
    next: [...local, ...synced],
    removed: dropped.length,
    tagged: dropped.filter((r) => r.tags.length).length,
  };
}
