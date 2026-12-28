import { validLead } from "./leads.mjs";
import { preference } from "./preferences.mjs";
const mode = { mode: "readwrite" };
const tagsFile = "tags.json",
  notesFile = "voicedesk-notes.json";
async function read(dir, name) {
  try {
    return JSON.parse(
      await (await (await dir.getFileHandle(name)).getFile()).text(),
    );
  } catch (e) {
    if (e.name === "NotFoundError") return null;
    throw e;
  }
}
async function write(dir, name, data) {
  const handle = await dir.getFileHandle(name, { create: true });
  const output = await handle.createWritable();
  try {
    await output.write(JSON.stringify(data));
    await output.close();
  } catch (e) {
    await output.abort().catch(() => {});
    throw e;
  }
}
export async function folder() {
  const dir = await preference("directory");
  if (dir && (await dir.queryPermission(mode)) !== "granted")
    throw Error("folder");
  return dir;
}
export const localId = (id) =>
  typeof id === "string" && /^local:[a-f0-9-]{36}$/.test(id);
function checkLinks(s) {
  const links = s.noteLinks ?? [];
  if (
    !Array.isArray(links) ||
    links.some(
      (link) =>
        !localId(link?.source) ||
        typeof link.target !== "string" ||
        !/^mra:[^\x00-\x1f]{1,128}$/.test(link.target) ||
        !Number.isSafeInteger(link.linkedAt) ||
        link.linkedAt <= 0 ||
        s.locals?.some((r) => r.id === link.source),
    ) ||
    new Set(links.map((l) => l.source)).size !== links.length
  )
    throw Error("invalid");
  return links;
}
function checkState(s) {
  if (
    !s?.version ||
    (s.locals !== undefined &&
      (!Array.isArray(s.locals) ||
        s.locals.some((r) => !validLead(r)) ||
        new Set(s.locals.map((r) => r.phone)).size !== s.locals.length ||
        new Set(s.locals.map((r) => r.id)).size !== s.locals.length)) ||
    !Array.isArray(s.tags) ||
    !Array.isArray(s.rules) ||
    !Array.isArray(s.assignments) ||
    !Array.isArray(s.pins) ||
    s.tags.some(
      (t) => typeof t.name !== "string" || !/^#[a-f0-9]{6}$/i.test(t.color),
    ) ||
    s.rules.some(
      (pair) =>
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        pair.some((v) => typeof v !== "string"),
    ) ||
    s.pins.some((v) => typeof v !== "string") ||
    s.assignments.some(
      (a) =>
        (!a.id?.startsWith("mra:") && !s.locals?.some((r) => r.id === a.id)) ||
        !Array.isArray(a.tags) ||
        a.tags.some((v) => typeof v !== "string"),
    )
  )
    throw Error("invalid");
  checkLinks(s);
  return s;
}
export async function tagFile(dir, message) {
  const old = await read(dir, tagsFile);
  if (old) checkState(old.state);
  if (message.action === "readTags") return { backup: old };
  const state = checkState(message.state);
  if (old?.state.version === state.version)
    return { saved: state.version, at: old.at };
  if (old && old.state.version !== message.expected) return { conflict: true };
  if (old) await write(dir, "tags.previous.json", old);
  const at = Date.now();
  await write(dir, tagsFile, { state, at });
  return { saved: state.version, at };
}
export function validateNotes(data) {
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw Error("invalid");
  for (const [id, entries] of Object.entries(data)) {
    if (
      (!id.startsWith("mra:") && !localId(id)) ||
      !Array.isArray(entries) ||
      entries.some(
        (e) =>
          typeof e.key !== "string" ||
          typeof e.note !== "string" ||
          !e.note.trim() ||
          e.note.length > 4000 ||
          !Number.isFinite(Date.parse(e.createdAt)) ||
          (e.linkedAt !== undefined &&
            (!Number.isSafeInteger(e.linkedAt) || e.linkedAt <= 0)) ||
          ![
            "queued",
            "sent",
            "local",
            "review",
            "uncertain",
            "paused",
          ].includes(e.status),
      )
    )
      throw Error("invalid");
  }
  return data;
}
// Import the original per-customer files once. Never modify legacy files.
export async function legacyNotes(dir) {
  const result = {};
  let base;
  try {
    base = await dir.getDirectoryHandle("customer-notes");
  } catch (e) {
    if (e.name === "NotFoundError") return result;
    throw e;
  }
  async function walk(parent, hex) {
    for await (const [name, sub] of parent.entries()) {
      if (sub.kind !== "directory") continue;
      if (name !== "entries") {
        if (/^[0-9a-f]{2,120}$/.test(name) && hex.length < 1100)
          await walk(sub, hex + name);
        continue;
      }
      if (!hex.startsWith("6d72613a") || hex.length % 2) continue;
      const id = new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(hex.match(/../g), (v) => parseInt(v, 16)),
      );
      const entries = [];
      for await (const [key, file] of sub.entries()) {
        if (file.kind !== "file" || !/^\d+-[a-f0-9-]+\.json$/.test(key))
          continue;
        const data = await read(sub, key),
          marker = await read(sub, key + ".transfer"),
          claim = await read(sub, key + ".claim");
        const status = claim
          ? "uncertain"
          : (marker?.status ?? (data.queued ? "queued" : "local"));
        entries.push({
          key,
          note: data.note,
          createdAt: data.createdAt,
          revision: data.revision || key,
          status,
          number: marker?.number,
        });
      }
      if (entries.length) result[id] = entries;
    }
  }
  await walk(base, "");
  return validateNotes(result);
}
export async function chooseFolder(storage) {
  const dir = await window.showDirectoryPicker({
    id: "voicedesk",
    mode: "readwrite",
  });
  return navigator.locks.request("fixmy-directory", () =>
    navigator.locks.request("desk-notes", async () => {
      const old = await read(dir, tagsFile);
      const {
        labelsV8,
        unconfirmedDefaults,
        backupVersion,
        deviceNotes = {},
      } = await storage.get([
        "labelsV8",
        "unconfirmedDefaults",
        "backupVersion",
        "deviceNotes",
      ]);
      if (old) {
        checkState(old.state);
        if (
          old.state.version !== labelsV8.version &&
          unconfirmedDefaults !== labelsV8.version &&
          backupVersion !== old.state.version
        )
          throw Error("conflict");
      }
      const loaded = await read(dir, notesFile);
      const notes = loaded ? validateNotes(loaded) : await legacyNotes(dir);
      for (const [id, entries] of Object.entries(deviceNotes)) {
        const dest = (notes[id] ??= []);
        for (const entry of entries)
          if (!dest.some((item) => item.key === entry.key)) dest.push(entry);
      }
      await write(dir, notesFile, validateNotes(notes));
      await preference("directory", dir);
      await storage.remove("deviceNotes");
    }),
  );
}
// Called under desk-notes. Move the whole bucket in one write, retaining any existing
// ticket receipts. Reopening the repository after an interrupted write is idempotent.
export async function reconcileNotes(repo, state) {
  let changed = false;
  for (const { source, target, linkedAt } of checkLinks(state)) {
    const entries = repo.data[source];
    if (!entries) continue;
    const dest = (repo.data[target] ??= []);
    const seen = new Set(dest.map((e) => e.key));
    for (const entry of entries) {
      if (seen.has(entry.key)) continue;
      dest.push({ ...entry, linkedAt });
      seen.add(entry.key);
    }
    delete repo.data[source];
    changed = true;
  }
  if (changed) await repo.save(repo.data);
  return { ...repo, localIds: new Set((state.locals ?? []).map((r) => r.id)) };
}
export async function noteRepository() {
  const { labelsV8 } = await chrome.storage.local.get("labelsV8");
  return reconcileNotes(await openNotes(), labelsV8 ?? {});
}
async function openNotes() {
  const dir = await folder();
  if (!dir)
    return {
      data: (await chrome.storage.local.get("deviceNotes")).deviceNotes ?? {},
      save: (data) => chrome.storage.local.set({ deviceNotes: data }),
    };
  return {
    data: validateNotes(await read(dir, notesFile)),
    save: (data) => write(dir, notesFile, data),
  };
}
