import { noteRepository, localId } from "./files.mjs";
import { ticketNotes, interveningRepair } from "./api.mjs";

const editable = ["queued", "local", "review", "paused"];
export function localNotes(
  request,
  repository = noteRepository,
  lock = (fn) => navigator.locks.request("desk-notes", fn),
) {
  const transaction = (fn) =>
    lock(async () => {
      const { data, save, localIds } = await repository();
      return fn(data, () => save(data), localIds);
    });
  async function copy(id, entry, ticket, save) {
    const target = { id, ticketId: ticket.ticketId, number: ticket.number };
    entry.status = "uncertain";
    entry.number = ticket.number;
    await save();
    let result;
    try {
      result = await ticketNotes(
        { ...target, action: "addTicketNote", note: entry.note },
        request,
      );
    } catch {
      entry.status = "review";
      await save();
      return;
    }
    if (!result.saved?.key) return;
    for (const wait of [0, 400, 800]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const fresh = await ticketNotes(
        { ...target, action: "readTicketNotes" },
        request,
      ).catch(() => null);
      if (!fresh) return;
      if (
        fresh.notes.some(
          (n) =>
            n.key === result.saved.key &&
            n.note === entry.note &&
            n.invoice === false,
        )
      ) {
        entry.status = "sent";
        await save();
        return;
      }
    }
  }
  function handle(m) {
    const { action, id, revision, key, note, queued } = m;
    const local = localId(id);
    if (
      !local &&
      (typeof id !== "string" || !/^mra:[^\x00-\x1f]{1,128}$/.test(id))
    )
      throw Error("format");
    return transaction(async (data, save, localIds) => {
      if (local && (!localIds?.has(id) || action === "copyCustomerNote"))
        throw Error("changed");
      const entries = (data[id] ??= []);
      if (action === "readCustomerNotes")
        return { customerId: id, notes: entries };
      if (
        ["editCustomerNote", "addCustomerNote"].includes(action) &&
        (typeof note !== "string" || !note.trim() || note.length > 4000)
      )
        throw Error("format");
      let entry = entries.find((e) => e.key === key);
      if (action === "addCustomerNote") {
        entry = {
          key: crypto.randomUUID(),
          revision: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          note: note.trim(),
          status: queued === true ? "queued" : "local",
        };
        entries.unshift(entry);
      } else {
        if (
          !entry ||
          entry.revision !== revision ||
          !editable.includes(entry.status)
        )
          throw Error("changed");
        switch (action) {
          case "pauseCustomerNote":
            if (entry.status !== "queued") throw Error("changed");
            entry.status = "paused";
            break;
          case "queueCustomerNote":
            if (queued && !["local", "paused"].includes(entry.status))
              throw Error("changed");
            entry.status = queued ? "queued" : "local";
            break;
          case "editCustomerNote":
            entry.note = note.trim();
            entry.revision = crypto.randomUUID();
            if (queued && entry.status === "paused") entry.status = "queued";
            break;
          case "deleteCustomerNote":
            entries.splice(entries.indexOf(entry), 1);
            await save();
            return { customerId: id, deleted: key };
          case "copyCustomerNote":
            if (entry.status === "paused") throw Error("changed");
            await copy(id, entry, m, save);
            return { customerId: id, saved: entry };
          default:
            throw Error("format");
        }
      }
      await save();
      return { customerId: id, saved: entry };
    });
  }
  const waiting = () =>
    transaction(
      (data) =>
        new Set(
          Object.keys(data).filter(
            (id) =>
              id.startsWith("mra:") &&
              data[id].some((e) => e.status === "queued"),
          ),
        ),
    );
  const transfer = (row, tickets) =>
    transaction(async (data, save) => {
      if (!row.id.startsWith("mra:")) return;
      let closed;
      for (const entry of data[row.id] ?? []) {
        if (entry.status !== "queued") continue;
        const created = Math.max(
          Date.parse(entry.createdAt),
          entry.linkedAt ?? 0,
        );
        const matches = tickets.filter((t) => t.createdAt > created);
        if (!matches.length && tickets.every((t) => t.createdAt > 0)) continue;
        let review =
          matches.length !== 1 ||
          tickets.some((t) => !t.createdAt || !t.ticketId);
        if (!review) {
          closed ??= await interveningRepair(row, request);
          review = closed.some(
            (at) => !at || (at > created && at <= matches[0].createdAt),
          );
        }
        if (review) {
          entry.status = "review";
          await save();
          continue;
        }
        await copy(row.id, entry, matches[0], save);
        if (entry.status !== "sent") break;
      }
    });
  return { handle, waiting, transfer };
}
