import { call } from "./client.mjs";
import { catalog, key } from "./tags.mjs";
import { snapshot } from "./pos.mjs";
import { normalize } from "./model.mjs";
export const defaults = [
  ["Order Parts", "#ffad50"],
  ["Follow Up", "#ffdc69"],
  ["Returning Customer", "#91dfca"],
  ["Awaiting Approval", "#c7afff"],
  ["Parts Ordered", "#94c9ff"],
  ["Ready for Pickup", "#89e698"],
  ["Awaiting Payment", "#ffa5ad"],
  ["Warranty", "#b5b4ff"],
  ["Rush Repair", "#fa727a"],
  ["Waiting on Customer", "#f6c8ed"],
  ["Estimate Sent", "#92dce9"],
  ["Diagnostics", "#c6d3e3"],
].map(([name, color]) => ({ name, color }));
export function migrate(previous) {
  if (previous.labelsV8) return previous.labelsV8;
  const pos = (previous.rows ?? []).filter(
    (r) => r.pos && r.id.startsWith("mra:"),
  );
  const tags = catalog(pos, previous.tagLibrary);
  for (const entry of defaults)
    if (!tags.has(key(entry.name))) tags.set(key(entry.name), entry);
  return {
    version: crypto.randomUUID(),
    tags: [...tags.values()],
    pins: ["order parts", "follow up"],
    assignments: pos
      .filter((r) => r.tags.length)
      .map(({ id, tags }) => ({ id, tags })),
  };
}
export function withTags(contacts, state) {
  const tags = new Map(state.assignments.map((row) => [row.id, row.tags]));
  return contacts.map((r) => ({ ...r, tags: tags.get(r.id) ?? [] }));
}
export function voiceAccount(raw) {
  try {
    const url = new URL(raw);
    if (url.origin === "https://voice.google.com")
      return url.pathname.match(/^\/u\/(\d+)\//)?.[1];
  } catch {}
}
export function conversation(phone, account) {
  if (!phone || normalize(phone) !== phone || !/^\d+$/.test(account))
    throw Error("Check the number and Voice account.");
  return (
    "https://voice.google.com/u/" +
    account +
    "/messages?itemId=t." +
    encodeURIComponent(phone)
  );
}
export function liveDirectory(
  load = () => call({ action: "customers" }),
  now = Date.now,
) {
  let epoch = 0,
    pending,
    cached,
    expires = 0;
  async function read(force = false) {
    if (!force && cached && now() < expires) return cached;
    if (!pending) {
      const run = epoch;
      pending = load()
        .then(({ contacts, skipped }) => {
          if (run !== epoch) throw Error("Connection changed.");
          const rows = contacts.length ? snapshot([], contacts).next : [];
          cached = { rows, skipped, at: now() };
          expires = cached.at + 60000;
          return cached;
        })
        .finally(() => {
          if (run === epoch) pending = null;
        });
    }
    return pending;
  }
  read.clear = () => {
    epoch++;
    pending = null;
    cached = null;
    expires = 0;
  };
  return read;
}
