const palette = [
  "#9ce7d6",
  "#cbbcff",
  "#ffd28d",
  "#a8d6ff",
  "#ffb8c9",
  "#c5e9a1",
];
export const key = (name) => name.trim().toLowerCase();
export function catalog(rows, saved = []) {
  const entries = new Map();
  for (const { name, color } of saved) {
    if (typeof name === "string" && key(name) && /^#[0-9a-f]{6}$/i.test(color))
      entries.set(key(name), { name, color });
  }
  for (const { tags } of rows)
    for (const name of tags) {
      if (!entries.has(key(name)))
        entries.set(key(name), {
          name,
          color: palette[entries.size % palette.length],
        });
    }
  return entries;
}
export function foreground(hex) {
  const channels = hex
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 >
    0.179
    ? "#000000"
    : "#ffffff";
}

// A null replacement deletes the tag. An empty original creates a new one.
export function changeTag(rows, library, original, replacement) {
  const entries = new Map(library);
  if (original && !entries.has(original))
    throw Error("Tag changed. Select it again.");
  if (original) entries.delete(original);
  let name;
  if (replacement) {
    name = replacement.name.trim();
    if (!name || name.length > 40)
      throw Error("Enter a tag name of 1–40 characters.");
    if (entries.has(key(name)))
      throw Error("A tag with this name already exists.");
    if (!/^#[0-9a-f]{6}$/i.test(replacement.color))
      throw Error("Choose a valid color.");
    entries.set(key(name), { name, color: replacement.color });
  }
  const next = original
    ? rows.map((row) => {
        if (!row.tags.some((t) => key(t) === original)) return row;
        const tags = row.tags.flatMap((t) =>
          key(t) !== original ? [t] : name ? [name] : [],
        );
        return { ...row, tags: [...new Set(tags)] };
      })
    : rows;
  return { next, entries };
}
export function usage(rows) {
  const counts = new Map();
  for (const row of rows)
    for (const tag of new Set(row.tags.map(key)))
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return counts;
}
