import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { ticketNotes, interveningRepair } from "./api.mjs";

const defaultRoot = join(
  homedir(),
  "Library",
  "Application Support",
  "VoiceDesk CRM",
  "customer-notes",
);
const validName = /^\d+-[a-f0-9-]+\.json$/;
const create = { flag: "wx", mode: 0o600, flush: true };
function folderFor(id, root) {
  if (typeof id !== "string" || !/^mra:[^\x00-\x1f]{1,128}$/.test(id))
    throw Error("format");
  return join(
    root,
    Buffer.from(id)
      .toString("hex")
      .match(/.{1,120}/g)
      .join("/"),
    "entries",
  );
}
function readEntry(folder, key) {
  if (typeof key !== "string" || !validName.test(key)) throw Error("format");
  const path = join(folder, key);
  const {
    note,
    createdAt,
    queued,
    revision = key,
  } = JSON.parse(readFileSync(path, "utf8"));
  if (
    typeof note !== "string" ||
    !note.trim() ||
    !Number.isFinite(Date.parse(createdAt))
  )
    throw Error("format");
  const marker = path + ".transfer";
  const state = existsSync(marker)
    ? JSON.parse(readFileSync(marker, "utf8"))
    : { status: queued ? "queued" : "local" };
  return {
    key,
    note,
    createdAt,
    revision,
    status: state.status,
    number: state.number,
  };
}
function mark(path, status, number) {
  const tmp = path + "." + randomUUID();
  writeFileSync(tmp, JSON.stringify({ status, number }), create);
  renameSync(tmp, path + ".transfer");
}
function claim(path, number) {
  try {
    // Exclusive across native processes. A crash after dispatch must not cause another POST.
    writeFileSync(path + ".claim", JSON.stringify({ number }), create);
    return true;
  } catch (e) {
    if (e.code === "EEXIST") return false;
    throw e;
  }
}
function release(path) {
  unlinkSync(path + ".claim");
}
function keys(folder) {
  try {
    return readdirSync(folder)
      .filter((name) => validName.test(name))
      .sort();
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}
export function customerNotes(
  { action, id, note, queued, key, revision },
  root = defaultRoot,
) {
  const folder = folderFor(id, root);
  if (action === "addCustomerNote") {
    if (typeof note !== "string" || !note.trim() || note.length > 4000)
      throw Error("format");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = Date.now() + "-" + randomUUID();
    const path = join(folder, file);
    writeFileSync(
      path,
      JSON.stringify({
        note: note.trim(),
        createdAt: new Date().toISOString(),
        queued: queued === true,
      }),
      create,
    );
    renameSync(path, path + ".json");
    return { customerId: id, saved: readEntry(folder, file + ".json") };
  }
  if (
    [
      "queueCustomerNote",
      "pauseCustomerNote",
      "editCustomerNote",
      "deleteCustomerNote",
    ].includes(action)
  ) {
    if (typeof key !== "string" || !validName.test(key)) throw Error("format");
    const path = join(folder, key);
    if (!claim(path)) throw Error("busy");
    try {
      const current = readEntry(folder, key);
      if (!["queued", "local", "review", "paused"].includes(current.status))
        throw Error("locked");
      if (
        (action !== "queueCustomerNote" || revision !== undefined) &&
        current.revision !== revision
      )
        throw Error("changed");
      if (action === "pauseCustomerNote") {
        if (current.status !== "queued") throw Error("changed");
        mark(path, "paused");
      } else if (action === "deleteCustomerNote") {
        unlinkSync(path);
        if (existsSync(path + ".transfer")) unlinkSync(path + ".transfer");
        return { customerId: id, deleted: key };
      } else if (action === "editCustomerNote") {
        if (typeof note !== "string" || !note.trim() || note.length > 4000)
          throw Error("format");
        const temp = path + "." + randomUUID();
        writeFileSync(
          temp,
          JSON.stringify({
            note: note.trim(),
            createdAt: current.createdAt,
            revision: randomUUID(),
            queued: current.status === "queued",
          }),
          create,
        );
        renameSync(temp, path);
        if (current.status === "paused" && queued === true)
          mark(path, "queued");
      } else {
        if (queued && !["local", "paused"].includes(current.status))
          throw Error("format");
        mark(path, queued ? "queued" : "local");
      }
      return { customerId: id, saved: readEntry(folder, key) };
    } finally {
      release(path);
    }
  }
  if (action !== "readCustomerNotes") throw Error("format");
  const files = keys(folder).reverse();
  let bytes = 0;
  const notes = [];
  for (const name of files) {
    const entry = readEntry(folder, name);
    if (existsSync(join(folder, name) + ".claim") && entry.status !== "sent")
      entry.status = "checking";
    bytes += Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (bytes > 900000) break;
    notes.push(entry);
  }
  return { customerId: id, notes, more: files.length > notes.length };
}

export async function copyNote(
  { id, key, number, ticketId },
  { root = defaultRoot, send = ticketNotes, automatic = false } = {},
) {
  const folder = folderFor(id, root);
  readEntry(folder, key);
  const path = join(folder, key);
  if (!claim(path, number)) throw Error("busy");
  try {
    const entry = readEntry(folder, key);
    if (
      !(automatic ? ["queued"] : ["local", "queued", "review"]).includes(
        entry.status,
      )
    )
      throw Error("format");
    // Persist the destination before crossing the network. Never resend an uncertain write.
    mark(path, "uncertain", number);
    let result;
    try {
      result = await send({
        action: "addTicketNote",
        id,
        number,
        ticketId,
        note: entry.note,
      });
    } catch {
      // Ticket verification rejected before POST. Leave the decision to the user.
      mark(path, "review", number);
      return { customerId: id, saved: readEntry(folder, key) };
    }
    if (
      result?.customerId === id &&
      result.ticketId === ticketId &&
      result.number === number &&
      result.saved?.invoice === false &&
      result.saved.note === entry.note &&
      result.saved.key
    ) {
      // Verify the persisted note by ID, never by matching the text alone.
      for (const delay of [0, 400, 800]) {
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        const fresh = await send({
          action: "readTicketNotes",
          id,
          number,
          ticketId,
        }).catch(() => null);
        if (!fresh) break;
        if (
          fresh.customerId === id &&
          fresh.ticketId === ticketId &&
          fresh.number === number &&
          fresh.notes?.some(
            (n) =>
              n.key === result.saved.key &&
              n.note === entry.note &&
              n.invoice === false,
          )
        ) {
          mark(path, "sent", number);
          break;
        }
      }
    }
    return { customerId: id, saved: readEntry(folder, key) };
  } finally {
    release(path);
  }
}
export function hasQueuedNote(id, root = defaultRoot) {
  const folder = folderFor(id, root);
  return keys(folder).some((key) => readEntry(folder, key).status === "queued");
}
export async function transferNotes(row, tickets, options = {}) {
  if (!tickets.length) return;
  const folder = folderFor(row.id, options.root ?? defaultRoot);
  const pending = keys(folder)
    .map((key) => readEntry(folder, key))
    .filter((e) => e.status === "queued");
  if (!pending.length) return;
  const history = options.history ?? interveningRepair;
  let closed;
  for (const entry of pending) {
    const path = join(folder, entry.key);
    const from = Date.parse(entry.createdAt);
    const matches = tickets.filter((t) => t.createdAt > from);
    if (!matches.length && tickets.every((t) => t.createdAt > 0)) continue;
    let review =
      matches.length !== 1 || tickets.some((t) => !t.createdAt || !t.ticketId);
    if (!review) {
      closed ??= await history(row);
      review = closed.some(
        (at) => !at || (at > from && at <= matches[0].createdAt),
      );
    }
    if (review) {
      if (!claim(path)) continue;
      try {
        if (readEntry(folder, entry.key).status === "queued")
          mark(path, "review");
      } finally {
        release(path);
      }
      continue;
    }
    const { ticketId, number } = matches[0];
    const result = await copyNote(
      { id: row.id, key: entry.key, ticketId, number },
      { ...options, automatic: true },
    );
    if (result.saved.status !== "sent") break;
  }
}
