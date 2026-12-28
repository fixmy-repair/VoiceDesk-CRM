import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  customerNotes,
  transferNotes,
  copyNote,
  hasQueuedNote,
} from "../bridge/customer-notes.mjs";
import { sweep } from "../bridge/sweep.mjs";
import { ticketNotes } from "../bridge/api.mjs";
const row = { id: "mra:7", phone: "+18015550101" };
const newer = {
  number: "201",
  ticketId: "ticket-201",
  createdAt: Date.now() + 100000,
};
const later = {
  ...newer,
  number: "202",
  ticketId: "ticket-202",
  createdAt: newer.createdAt + 1000,
};
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "transfer-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const add = (note, queued = true) =>
    customerNotes({ action: "addCustomerNote", ...row, note, queued }, root)
      .saved;
  const read = () =>
    customerNotes({ action: "readCustomerNotes", ...row }, root).notes;
  const calls = [];
  const opts = {
    root,
    history: async () => [],
    send: async (m) => {
      if (m.action === "readTicketNotes")
        return {
          customerId: m.id,
          number: m.number,
          ticketId: m.ticketId,
          notes: calls.map((v, i) => ({
            key: String(i + 1),
            note: v.note,
            invoice: false,
          })),
        };
      calls.push(m);
      return {
        customerId: m.id,
        number: m.number,
        ticketId: m.ticketId,
        saved: { key: String(calls.length), note: m.note, invoice: false },
      };
    },
  };
  return { add, read, opts, calls };
}
test("new ticket copies every queued note once, retaining Mac originals and skipping old or unrelated tickets", async (t) => {
  const { add, read, opts, calls } = fixture(t);
  add("Natural brown panel");
  add("Order case");
  add("Keep private", false);
  await transferNotes(row, [{ ...newer, createdAt: 1 }], opts);
  await transferNotes({ ...row, id: "mra:8" }, [newer], opts);
  assert.equal(calls.length, 0);
  await transferNotes(row, [newer], opts);
  await transferNotes(row, [newer], opts);
  await transferNotes(row, [later], opts);
  assert.equal(calls.length, 2);
  assert.equal(
    calls.every((m) => m.number === "201" && m.action === "addTicketNote"),
    true,
  );
  assert.equal(read().filter((n) => n.status === "sent").length, 2);
  assert.equal(read().find((n) => n.note === "Keep private").status, "local");
  assert.equal(hasQueuedNote(row.id, opts.root), false);
});
test("ambiguous matches and missed closed tickets stay for review until the user picks a ticket", async (t) => {
  const { add, read, opts, calls } = fixture(t);
  const first = add("One");
  await transferNotes(row, [newer, later], opts);
  await transferNotes(row, [later], opts);
  add("Two");
  await transferNotes(row, [later], {
    ...opts,
    history: async () => [newer.createdAt],
  });
  assert.deepEqual(
    read().map((n) => n.status),
    ["review", "review"],
  );
  assert.equal(calls.length, 0);
  await copyNote({ ...row, ...newer, key: first.key }, opts);
  assert.equal(calls.length, 1);
});
test("simultaneous foreground and background checks cannot post twice, including an uncertain result", async (t) => {
  const { add, read, opts } = fixture(t);
  add("Brown");
  let posts = 0;
  opts.send = async () => {
    posts++;
    await new Promise((r) => setImmediate(r));
    return { uncertain: true };
  };
  const results = await Promise.allSettled([
    transferNotes(row, [newer], opts),
    transferNotes(row, [newer], opts),
  ]);
  assert.ok(results.some((r) => r.status === "fulfilled"));
  await transferNotes(row, [newer], opts);
  assert.equal(posts, 1);
  assert.equal(read()[0].status, "uncertain");
});
test("queue and cancel existing Mac-only notes; unknown creation dates do not auto-send", async (t) => {
  const { add, read, opts, calls } = fixture(t);
  const { key } = add("Order", false);
  for (const queued of [true, false, true]) {
    customerNotes(
      { action: "queueCustomerNote", id: row.id, key, queued },
      opts.root,
    );
    assert.equal(hasQueuedNote(row.id, opts.root), queued);
  }
  await transferNotes(row, [{ ...newer, createdAt: undefined }], opts);
  assert.equal(calls.length, 0);
  assert.equal(read()[0].status, "review");
});
test("background sweep copies internally without exposing notes to Chrome or placing them on invoices", async (t) => {
  const { add, opts } = fixture(t);
  add("Natural brown panel");
  const old = process.env.POS_API_KEY;
  process.env.POS_API_KEY = "fixture";
  t.after(() => {
    if (old === undefined) delete process.env.POS_API_KEY;
    else process.env.POS_API_KEY = old;
  });
  const writes = [];
  const request = async (url, options) => {
    if (options.method === "GET")
      return Response.json({
        tickets: [
          {
            id: newer.ticketId,
            ticketNumber: 201,
            customerId: "7",
            type: "Repair",
            active: true,
            closedAt: null,
            status: "Opened",
            checkinNotes: writes.map((w) => ({
              ...w,
              id: "n",
              checkinTicketId: newer.ticketId,
            })),
          },
        ],
      });
    writes.push(JSON.parse(options.body));
    return Response.json({
      ...writes[0],
      id: "n",
      checkinTicketId: newer.ticketId,
    });
  };
  const result = await sweep(
    { knownReturning: [row.id] },
    {
      read: () => [{ id: 7, primaryPhone: row.phone }],
      lookup: () => [{ ...newer, devices: [], status: "Opened" }],
      transfer: (r, tickets) =>
        transferNotes(r, tickets, {
          ...opts,
          send: (m) => ticketNotes(m, request),
        }),
    },
  );
  assert.equal(
    customerNotes({ ...row, action: "readCustomerNotes" }, opts.root).notes[0]
      .status,
    "sent",
  );
  assert.deepEqual(writes, [
    { note: "Natural brown panel", displayOnInvoice: false },
  ]);
  assert.ok(!JSON.stringify(result).includes("brown"));
});
test("paused, in-flight, transferred and uncertain notes respect editing boundaries", async (t) => {
  const { opts, add, read } = fixture(t);
  const entry = add("Brown");
  const change = (action) =>
    customerNotes(
      {
        id: row.id,
        key: entry.key,
        revision: entry.revision,
        action,
        note: "Changed",
      },
      opts.root,
    );
  change("pauseCustomerNote");
  await transferNotes(row, [newer], opts);
  assert.equal(read()[0].status, "paused");
  customerNotes(
    { id: row.id, key: entry.key, action: "queueCustomerNote", queued: true },
    opts.root,
  );
  let finish;
  const flight = copyNote(
    { ...row, ...newer, key: entry.key },
    { ...opts, send: () => new Promise((r) => (finish = r)) },
  );
  for (const action of ["editCustomerNote", "deleteCustomerNote"])
    assert.throws(() => change(action));
  finish({ uncertain: true });
  await flight;
  for (const action of ["editCustomerNote", "deleteCustomerNote"])
    assert.throws(() => change(action));
  const sent = add("Order");
  await transferNotes(row, [newer], opts);
  for (const action of ["editCustomerNote", "deleteCustomerNote"])
    assert.throws(() =>
      customerNotes(
        {
          ...row,
          action,
          key: sent.key,
          revision: sent.revision,
          note: "Other",
        },
        opts.root,
      ),
    );
});
