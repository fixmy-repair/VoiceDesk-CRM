import {
  customers,
  project,
  openRepairs,
  hasHistory,
  safeError,
} from "./api.mjs";
import { signals } from "./automation.mjs";

export function plan(records, after = "", priority = [], known = new Set()) {
  const ordered = [...records].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const byID = new Map(ordered.map((row) => [row.id, row]));
  if (!ordered.length || byID.size !== ordered.length) throw Error("format");
  const index = ordered.findIndex((row) => row.id > after);
  const start = index === -1 ? 0 : index;
  // Reserve 24 requests for the directory and six for priority checks.
  function fit(rows, budget) {
    const result = [];
    for (const row of rows) {
      const cost = known.has(row.id) ? 1 : 2;
      if (cost > budget) break;
      result.push(row);
      budget -= cost;
    }
    return result;
  }
  const regular = fit(ordered.slice(start), 24);
  const ids = new Set(regular.map((r) => r.id));
  const urgent = fit(
    [...new Set(priority)]
      .filter((id) => byID.has(id) && !ids.has(id))
      .map((id) => byID.get(id)),
    6,
  );
  return { regular, urgent, start, total: ordered.length };
}

export async function sweep(message, options = {}) {
  const {
    clock = Date.now,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    lookup = openRepairs,
    history = hasHistory,
    read = customers,
  } = options;
  const started = clock();
  const { records, skipped } = project(await read());
  const known = new Set(message.knownReturning ?? []);
  // Rotate queued customers through priority slots without expanding the scan budget.
  const waiting = options.hasQueuedNote
    ? records
        .filter((r) => {
          try {
            return options.hasQueuedNote(r.id);
          } catch {
            return false;
          }
        })
        .map((r) => r.id)
    : [];
  const cursor = waiting.length
    ? Math.floor(started / 60000) % waiting.length
    : 0;
  const priority = [
    ...waiting.slice(cursor),
    ...waiting.slice(0, cursor),
  ].slice(0, 2);
  const { regular, urgent, start, total } = plan(
    records,
    message.after,
    [...priority, ...(message.priority ?? [])],
    known,
  );
  let checked = start,
    after = message.after || "",
    failures = 0,
    warning = "",
    nextAt = 0;
  const updates = [];
  // Interleave so a slow priority lookup cannot starve the directory.
  const queue = [...regular];
  urgent.forEach((row, i) => queue.splice(1 + i * 4, 0, row));
  const standard = new Set(regular);
  for (const row of queue) {
    if (clock() - started > 49000) break;
    if (clock() < nextAt) await sleep(nextAt - clock());
    const at = clock();
    const skip = known.has(row.id);
    nextAt = at + (skip ? 1600 : 3200);
    // Both searches use the same verified POS identity. Keep each successful result independently.
    const [open, closed] = await Promise.allSettled(
      [lookup, skip ? () => null : history].map(async (search) => search(row)),
    );
    if (open.status === "fulfilled" && open.value.length && options.transfer) {
      try {
        await options.transfer(row, open.value);
      } catch {
        warning = "Check queued customer notes in VoiceDesk.";
      }
    }
    const returning = closed.status === "fulfilled" ? closed.value : null;
    if (open.status === "fulfilled" || typeof returning === "boolean") {
      updates.push({
        id: row.id,
        at,
        returning,
        ...(open.status === "rejected" ? { openFailed: true } : {}),
        signals: signals(open.value ?? [], returning),
      });
    }
    const errors = [open, closed]
      .filter((r) => r.status === "rejected")
      .map((r) => r.reason);
    if (errors.length) {
      const stop = errors.find(
        (e) => !["format", "partial"].includes(e.message),
      );
      warning = safeError(stop ?? errors[0]);
      failures++;
      if (stop) break;
    }
    if (standard.has(row)) {
      checked++;
      after = row.id;
    }
  }
  if (!updates.length && !failures) throw Error("timeout");
  return {
    updates,
    checked,
    total,
    skipped,
    after: checked === total ? "" : after,
    failures,
    warning,
  };
}
