import {
  customerNotes,
  copyNote,
  transferNotes,
  hasQueuedNote,
} from "./customer-notes.mjs";
import { tagBackup } from "./backup.mjs";
import { sweep } from "./sweep.mjs";
import {
  ticketNotes,
  customers,
  project,
  safeError,
  openRepairs,
  hasHistory,
} from "./api.mjs";
import { once } from "node:events";
async function send(message) {
  const bytes = Buffer.from(JSON.stringify(message));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length);
  if (!process.stdout.write(Buffer.concat([len, bytes])))
    await once(process.stdout, "drain");
}
async function run() {
  let input = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    input = Buffer.concat([input, chunk]);
    if (input.length < 4) continue;
    const size = input.readUInt32LE();
    if (size > 12 * 1024 * 1024) return;
    if (input.length < size + 4) continue;

    break;
  }
  if (input.length < 4 || input.length !== input.readUInt32LE() + 4) return;
  const message = JSON.parse(input.subarray(4));
  if (message.action === "copyCustomerNote")
    return send(await copyNote(message));
  if (
    [
      "readCustomerNotes",
      "addCustomerNote",
      "queueCustomerNote",
      "pauseCustomerNote",
      "editCustomerNote",
      "deleteCustomerNote",
    ].includes(message.action)
  )
    return send(customerNotes(message));
  if (["readTicketNotes", "addTicketNote"].includes(message.action))
    return send(await ticketNotes(message));
  if (["readTags", "saveTags"].includes(message.action))
    return send(tagBackup(message));
  if (message.action === "openSweep")
    return send(
      await sweep(message, { transfer: transferNotes, hasQueuedNote }),
    );
  if (message.action === "tickets") {
    const [tickets, returning] = await Promise.all([
      openRepairs(message),
      message.history === true
        ? hasHistory(message).catch(() => null)
        : undefined,
    ]);
    if (Buffer.byteLength(JSON.stringify(tickets)) > 950000)
      throw Error("partial");
    const warning =
      !message.readOnly &&
      (await transferNotes(message, tickets).then(
        () => false,
        () => true,
      ));
    return send({
      customerId: message.id,
      tickets,
      returning,
      ...(warning ? { noteWarning: true } : {}),
    });
  }
  if (message.action !== "customers") return;
  const { records, skipped } = project(await customers());
  for (let i = 0; i < records.length; i += 200)
    await send({ batch: records.slice(i, i + 200) });
  await send({ total: records.length, skipped });
}
run().catch((e) => send({ error: safeError(e) }));
