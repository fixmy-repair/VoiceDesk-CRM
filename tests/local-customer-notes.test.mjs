import { openRepairs } from "../extension/api.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { localNotes } from "../extension/local-notes.mjs";
import { syncLead } from "../extension/leads.mjs";
import { reconcileNotes, validateNotes } from "../extension/files.mjs";
import { sweep } from "../extension/sweep.mjs";
import { migrate } from "../extension/directory.mjs";
import { upgrade } from "../extension/automation.mjs";

function fixture(existing = false) {
  const lead = {
    id: "local:" + crypto.randomUUID(),
    name: "Sample Person",
    phone: "+18015550123",
    email: "",
  };
  const dest = { id: "mra:77", phone: lead.phone };
  const db = { labelsV8: { ...upgrade(migrate({})), locals: [lead] } };
  const customers = existing ? [{ id: "77", primaryPhone: lead.phone }] : [];
  const posts = [],
    tickets = [];
  let stored = {},
    failSave = false;
  const storage = {
    get: async () => structuredClone(db),
    set: async (fields) => Object.assign(db, fields),
    remove: async (k) => delete db[k],
  };
  const repository = () =>
    reconcileNotes(
      {
        data: validateNotes(structuredClone(stored)),
        save: async (data) => {
          if (failSave) throw Error("folder");
          stored = structuredClone(validateNotes(data));
        },
      },
      db.labelsV8,
    );
  const request = async (url, options) => {
    if (url.endsWith("/customers")) {
      if (options.method === "GET") return Response.json(customers);
      const payload = JSON.parse(options.body);
      assert.ok(!JSON.stringify(payload).includes("panel"));
      customers.push({ ...payload, id: "77" });
      return Response.json(customers[0]);
    }
    if (options.method === "POST") {
      const body = JSON.parse(options.body);
      assert.equal(body.displayOnInvoice, false);
      const ticket = tickets.find((t) => url.endsWith("/" + t.id + "/note"));
      const saved = {
        ...body,
        id: "n" + posts.length,
        checkinTicketId: ticket.id,
      };
      ticket.checkinNotes.push(saved);
      posts.push(saved);
      return Response.json(saved);
    }
    return Response.json({
      tickets: url.includes("closed=true") ? [] : tickets,
    });
  };
  const notes = localNotes(request, repository, (fn) =>
    navigator.locks.request("test-" + lead.id, fn),
  );
  const handle = (action, fields = {}) =>
    notes.handle({ action, id: lead.id, ...fields });
  const link = () =>
    syncLead(
      {
        action: "syncLead",
        version: db.labelsV8.version,
        id: lead.id,
        existingId: existing ? dest.id : null,
        firstName: "Sample",
        lastName: "Person",
        country: "US",
      },
      request,
      storage,
    );
  function ticket(delta) {
    const n = tickets.length + 10;
    const t = {
      id: "repair-" + n,
      ticketNumber: n,
      type: "Repair",
      customerId: 77,
      active: true,
      closedAt: null,
      createdAt: db.labelsV8.noteLinks[0].linkedAt + delta,
      checkinNotes: [],
    };
    tickets.push(t);
    return { ticketId: t.id, number: String(n), createdAt: t.createdAt };
  }
  return {
    lead,
    dest,
    db,
    notes,
    posts,
    handle,
    link,
    ticket,
    customers,
    lookup: (row) => openRepairs(row, request),
    stored: () => stored,
    fail: (v) => (failSave = v),
  };
}
for (const existing of [false, true])
  test(
    "queued local notes follow " +
      (existing ? "a confirmed link" : "new customer creation") +
      " through a background scan",
    async () => {
      const f = fixture(existing);
      const { saved } = await f.handle("addCustomerNote", {
        note: "brown panel",
        queued: true,
      });
      const ref = { key: saved.key, revision: saved.revision };
      await f.handle("pauseCustomerNote", ref);
      await f.handle("editCustomerNote", {
        ...ref,
        note: "Natural brown panel",
        queued: true,
      });
      await f.handle("addCustomerNote", {
        note: "keep private",
        queued: false,
      });
      const { saved: removed } = await f.handle("addCustomerNote", {
        note: "delete",
        queued: true,
      });
      await f.handle("deleteCustomerNote", {
        key: removed.key,
        revision: removed.revision,
      });
      assert.equal((await f.handle("readCustomerNotes")).notes.length, 2);
      await assert.rejects(f.handle("copyCustomerNote", ref), /changed/);
      assert.equal((await f.notes.waiting()).size, 0);
      await f.link();
      assert.equal(JSON.stringify(f.db).includes("brown panel"), false);
      await assert.rejects(
        f.handle("addCustomerNote", { note: "stale" }),
        /changed/,
      );
      const waiting = await f.notes.waiting();
      assert.deepEqual([...waiting], [f.dest.id]);
      const old = f.ticket(-1);
      await f.notes.transfer(f.dest, [old]);
      assert.equal(f.posts.length, 0);
      const fresh = f.ticket(10000);
      const scan = () =>
        sweep(
          { knownReturning: [f.dest.id] },
          {
            read: () => f.customers,
            lookup: f.lookup,
            hasQueuedNote: (id) => waiting.has(id),
            transfer: f.notes.transfer,
          },
        );
      if (existing)
        await Promise.all([scan(), f.notes.transfer(f.dest, [old, fresh])]);
      else await scan();
      await scan();
      assert.equal(f.posts.length, 1);
      assert.equal(f.posts[0].note, "Natural brown panel");
      assert.equal(f.posts[0].checkinTicketId, fresh.ticketId);
      assert.deepEqual(
        f.stored()[f.dest.id].map((n) => n.status),
        ["local", "sent"],
      );
      assert.equal(f.stored()[f.lead.id], undefined);
      assert.equal((await f.notes.waiting()).size, 0);
    },
  );
test("a disconnected folder recovers without losing prior notes or auto-selecting ambiguous tickets", async () => {
  const f = fixture(true);
  await f.handle("addCustomerNote", { id: f.dest.id, note: "prior" });
  await f.handle("addCustomerNote", { note: "new", queued: true });
  await f.link();
  f.fail(true);
  await assert.rejects(f.notes.waiting(), /folder/);
  assert.equal(f.stored()[f.lead.id].length, 1);
  f.fail(false);
  await f.notes.transfer(f.dest, [f.ticket(100), f.ticket(200)]);
  assert.deepEqual(
    f.stored()[f.dest.id].map((n) => n.status),
    ["local", "review"],
  );
  assert.equal(f.posts.length, 0);
});
