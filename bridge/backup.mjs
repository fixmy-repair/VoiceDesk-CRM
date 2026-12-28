import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  linkSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";

// Project only tag data, never contacts, tickets or connection settings.
function clean(data) {
  const text = (v) => {
    if (typeof v !== "string" || !v.trim() || v.length > 256)
      throw Error("Invalid tag data");
    return v;
  };
  const state = {
    version: text(data.version),
    tags: data.tags.map(({ name, color }) => {
      if (!/^#[a-f0-9]{6}$/i.test(color)) throw Error("Invalid color");
      return { name: text(name), color: text(color) };
    }),
    pins: data.pins.map(text),
    rules: data.rules.map(([name, rule]) => [text(name), text(rule)]),
    assignments: data.assignments.map(({ id, tags }) => {
      if (!text(id).startsWith("mra:")) throw Error("Invalid ID");
      return { id, tags: tags.map(text) };
    }),
  };
  if (Buffer.byteLength(JSON.stringify(state)) > 950000)
    throw Error("Backup too large");
  return state;
}
export function tagBackup(
  message,
  dir = join(homedir(), "Library", "Application Support", "VoiceDesk CRM"),
) {
  const path = join(dir, "tags.json");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const read = () => {
    let raw;
    try {
      raw = readFileSync(path, "utf8");
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
    const { state, at } = JSON.parse(raw);
    return { state: clean(state), at };
  };
  if (message.action === "readTags") return { backup: read() };
  if (message.action !== "saveTags") throw Error("Unknown action");
  const state = clean(message.state);
  const lock = path + ".lock";
  writeFileSync(lock, "", { flag: "wx", mode: 0o600 });
  const temp = path + "." + randomUUID();
  try {
    const current = read();
    if (current?.state.version === state.version)
      return { saved: state.version, at: current.at };
    if (current && current.state.version !== message.expected)
      return { conflict: true };
    const at = Date.now();
    writeFileSync(temp, JSON.stringify({ state, at }), {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    if (current) {
      const previous = temp + ".previous";
      linkSync(path, previous);
      renameSync(previous, join(dir, "tags.previous.json"));
    }
    renameSync(temp, path);
    return { saved: state.version, at };
  } finally {
    unlinkSync(lock);
    try {
      unlinkSync(temp);
    } catch {}
  }
}
