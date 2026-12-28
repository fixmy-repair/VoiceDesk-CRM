export function normalize(raw) {
  if (typeof raw !== "string") return null;
  // Pasted phone numbers can carry invisible direction markers and nonbreaking spaces.
  const clean = raw
    .replace(/[\p{Bidi_Control}\u200B\u2060\uFEFF]/gu, "")
    .trim();
  if (!/^\+?[0-9()\p{Zs}.\u2010-\u2015-]+$/u.test(clean)) return null;
  let n = clean.replace(/\D/g, "");
  if (!clean.startsWith("+")) {
    if (n.length === 10) n = "1" + n;
    else if (n.length !== 11 || n[0] !== "1") return null;
  }
  return /^[1-9]\d{6,14}$/.test(n) && (!n.startsWith("1") || n.length === 11)
    ? "+" + n
    : null;
}
export function thread(raw) {
  try {
    const u = new URL(raw);
    if (
      u.origin !== "https://voice.google.com" ||
      !/^\/(?:u\/\d+\/)?messages\/?$/.test(u.pathname)
    )
      return null;
    const items = u.searchParams.getAll("itemId");
    if (items.length !== 1 || !/^t\.\+[1-9]\d{6,14}$/.test(items[0]))
      return null;
    return normalize(items[0].slice(2));
  } catch {
    return null;
  }
}
export function match(rows, number) {
  const hits = rows.filter(
    (r) =>
      !r.missing && number && (r.phone === number || r.alternate === number),
  );
  return hits.length === 1 ? hits[0] : hits.length ? "duplicate" : null;
}
