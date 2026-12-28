import { key } from "./tags.mjs";

export function findCustomers(rows, search, filters, mode) {
  const query = key(search).replace(
    /[\p{Bidi_Control}\u200B\u2060\uFEFF]/gu,
    "",
  );
  const digits = /^[+\d()\s.\u2010-\u2015-]+$/.test(query)
    ? query.replace(/\D/g, "")
    : "";
  return rows
    .filter((row) => {
      if (
        query &&
        !key(row.name).includes(query) &&
        !(
          digits &&
          (row.phone.includes(digits) || row.alternate?.includes(digits))
        )
      )
        return false;
      if (mode === "untagged") return row.tags.length === 0;
      if (!filters.size) return true;
      const ids = new Set(row.tags.map(key));
      return mode === "all"
        ? [...filters].every((id) => ids.has(id))
        : [...filters].some((id) => ids.has(id));
    })
    .sort(
      (a, b) => a.name.localeCompare(b.name) || a.phone.localeCompare(b.phone),
    );
}
