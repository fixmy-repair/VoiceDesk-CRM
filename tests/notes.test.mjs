import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ticketNotes, repairSummary } from "../bridge/api.mjs";
import { customerNotes } from "../bridge/customer-notes.mjs";
import { notePanel, readableNote } from "../extension/notes.mjs";
const row = { id: "mra:42" };
const ticket = { number: "123", ticketId: "ticket-abc" };
const saved = {
  id: "note-1",
  checkinTicketId: ticket.ticketId,
  note: "Natural brown back panel",
  displayOnInvoice: false,
  createdAt: "2026-12-20T12:00:00Z",
  createdBy: { email: "omit" },
};
const raw = {
  id: ticket.ticketId,
  customerId: "42",
  ticketNumber: 123,
  active: true,
  type: "Repair",
  closedAt: null,
  status: "Opened",
  checkinNotes: [saved],
};
const read = { ...row, ...ticket, action: "readTicketNotes" };
const add = {
  ...read,
  action: "addTicketNote",
  note: saved.note,
  displayOnInvoice: true,
};
function setup(t) {
  const old = process.env.POS_API_KEY;
  process.env.POS_API_KEY = "synthetic";
  t.after(() => {
    if (old === undefined) delete process.env.POS_API_KEY;
    else process.env.POS_API_KEY = old;
  });
}
test("ticket notes verify owner and append once with invoice display off", async (t) => {
  setup(t);
  const calls = [];
  const request = async (url, opts) => {
    calls.push({ url, opts });
    return Response.json(opts.method === "GET" ? { tickets: [raw] } : saved);
  };
  assert.equal(repairSummary([raw], "42")[0].ticketId, ticket.ticketId);
  const result = await ticketNotes(read, request);
  assert.deepEqual(result.notes, [
    {
      key: saved.id,
      note: saved.note,
      createdAt: saved.createdAt,
      invoice: false,
    },
  ]);
  const response = await ticketNotes(add, request);
  assert.equal(response.saved.note, saved.note);
  assert.deepEqual(
    calls.map((c) => c.opts.method),
    ["GET", "GET", "POST"],
  );
  assert.equal(
    calls[2].url,
    "https://www.myrepairapp.com/api/v2/checkin-ticket/ticket-abc/note",
  );
  assert.deepEqual(JSON.parse(calls[2].opts.body), {
    note: saved.note,
    displayOnInvoice: false,
  });
  assert.equal(
    readableNote("<p>Brown &amp; bronze<br>Ordered</p>"),
    "Brown & bronze\nOrdered",
  );
});
test("no POST for stale, ambiguous, closed or wrong-customer tickets", async (t) => {
  setup(t);
  let posted = 0;
  for (const tickets of [
    [],
    [raw, raw],
    [{ ...raw, id: "other" }],
    [{ ...raw, customerId: "7" }],
    [{ ...raw, ticketNumber: 456 }],
    [{ ...raw, closedAt: "yesterday" }],
  ]) {
    await assert.rejects(
      ticketNotes(add, async (_, opts) => {
        if (opts.method === "POST") posted++;
        return Response.json({ tickets });
      }),
    );
  }
  assert.equal(posted, 0);
});
test("ambiguous ticket write does not retry or claim success", async (t) => {
  setup(t);
  let count = 0;
  const result = await ticketNotes(add, async (_, o) => {
    if (o.method === "GET") return Response.json({ tickets: [raw] });
    count++;
    throw Error("interrupted");
  });
  assert.equal(count, 1);
  assert.equal(result.uncertain, true);
});
test("customer-only notes survive reopening and stay isolated by POS ID", (t) => {
  const root = mkdtempSync(join(tmpdir(), "voice-notes-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const note = { ...row, action: "addCustomerNote", note: saved.note };
  customerNotes(note, root);
  customerNotes({ ...note, note: "Received" }, root);
  const read = (id) =>
    customerNotes({ id, action: "readCustomerNotes" }, root).notes;
  assert.deepEqual(read("mra:43"), []);
  assert.deepEqual(
    read(row.id)
      .map((n) => n.note)
      .sort(),
    [saved.note, "Received"].sort(),
  );
  assert.throws(() => customerNotes({ ...note, note: " " }, root));
});
function panel(send) {
  const ui = {};
  function node() {
    return {
      children: [],
      value: "",
      append(...kids) {
        this.children.push(...kids);
      },
      focus() {},
      setAttribute() {},
      scrollIntoView() {},
      replaceChildren(...nodes) {
        this.children = nodes;
      },
    };
  }
  globalThis.document = { createElement: node };
  const show = notePanel((id) => (ui[id] ??= node()), send);
  return { ui, show };
}
const tick = () => new Promise((r) => setImmediate(r));
test("switching conversations isolates drafts and ignores late notes", async () => {
  const jobs = [];
  const { ui, show } = panel(
    (m) => new Promise((resolve) => jobs.push({ m, resolve })),
  );
  show(row, [ticket]);
  assert.equal(jobs[0].m.action, "readTicketNotes");
  ui.noteText.value = "Draft A";
  ui.noteText.oninput();
  show(null);
  show({ id: "mra:43" }, []);
  assert.equal(ui.noteText.value, "");
  assert.equal(jobs[1].m.action, "readCustomerNotes");
  jobs[1].resolve({ customerId: "mra:43", notes: [] });
  jobs[0].resolve({ customerId: row.id, ...ticket, notes: [saved] });
  await tick();
  assert.equal(ui.noteList.children.length, 0);
  show(row, [ticket]);
  assert.equal(ui.noteText.value, "Draft A");
  show(null);
  assert.equal(ui.notes.hidden, true);
});
test("multiple tickets require selection, and failed save requires reloading", async () => {
  const calls = [];
  const { ui, show } = panel(async (m) => {
    calls.push(m);
    return {
      customerId: m.id,
      ticketId: m.ticketId,
      number: m.number,
      notes: [],
    };
  });
  show(row, [ticket, { number: "125", ticketId: "ticket-def" }]);
  await tick();
  assert.equal(calls[0].action, "readCustomerNotes");
  ui.noteTarget.value = ui.noteTarget.children[1].value;
  await ui.noteTarget.onchange();
  ui.noteText.value = "Draft";
  ui.noteText.oninput();
  await ui.saveNote.onclick();
  await ui.saveNote.onclick();
  assert.equal(calls.length, 6);
  assert.ok(calls.slice(3).every((m) => m.action === "readTicketNotes"));
  assert.equal(calls[2].action, "addTicketNote");
  assert.equal(calls[2].ticketId, "ticket-def");
  assert.equal(ui.noteText.value, "Draft");
  assert.equal(ui.saveNote.disabled, true);
});
test("one ticket opens automatically and successful addition clears only its draft", async () => {
  const entries = [];
  const { ui, show } = panel(async (m) => {
    if (m.action === "addTicketNote")
      entries.push({ key: "note-1", note: m.note, invoice: false });
    return {
      customerId: m.id,
      number: m.number,
      ticketId: m.ticketId,
      notes: [...entries],
      saved: entries[0],
    };
  });
  show(row, [ticket]);
  await tick();
  assert.match(ui.saveNote.textContent, /#123/);
  ui.noteText.value = "Natural brown panel";
  ui.noteText.oninput();
  await ui.saveNote.onclick();
  assert.equal(ui.noteText.value, "");
  assert.equal(
    ui.noteList.children[0].children[1].textContent,
    "Natural brown panel",
  );
  assert.equal(ui.saveNote.disabled, true);
  assert.match(ui.noteStatus.textContent, /Off invoice/);
});
test("no-ticket notes default to transfer, and opting out survives a reload", async () => {
  const calls = [],
    entries = [];
  const { ui, show } = panel(async (m) => {
    calls.push(m);
    if (m.action === "addCustomerNote")
      entries.unshift({
        key: "local" + calls.length,
        note: m.note,
        status: m.queued ? "queued" : "local",
      });
    return {
      customerId: m.id,
      notes: [...entries],
      saved: entries[0],
    };
  });
  show(row, []);
  await tick();
  assert.equal(ui.queueNote.checked, true);
  ui.noteText.value = "Order panel";
  ui.noteText.oninput();
  await ui.saveNote.onclick();
  assert.equal(calls.at(-2).queued, true);
  ui.queueNote.checked = false;
  ui.queueNote.onchange();
  await ui.noteReload.onclick();
  assert.equal(ui.queueNote.checked, false);
  ui.noteText.value = "Keep local";
  ui.noteText.oninput();
  await ui.saveNote.onclick();
  assert.equal(calls.at(-2).queued, false);
  show(row, [ticket]);
  await tick();
  assert.equal(ui.queueNote.checked, false);
});
test("edit pauses a queued note, preserves its date and verifies it, then confirms deletion", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "edit-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const original = customerNotes(
    { ...row, action: "addCustomerNote", note: "Brown", queued: true },
    root,
  ).saved;
  const read = () =>
    customerNotes({ ...row, action: "readCustomerNotes" }, root).notes;
  const { ui, show } = panel(async (m) => customerNotes(m, root));
  show(row, []);
  await tick();
  const actions = () => ui.noteList.children[0].children[2].children;
  const click = (label) =>
    actions()
      .find((n) => n.textContent === label)
      .onclick();
  await click("Edit");
  assert.equal(read()[0].status, "paused");
  actions()[1].value = "Natural brown panel";
  await click("Save changes");
  const [edited] = read();
  assert.equal(edited.createdAt, original.createdAt);
  assert.equal(edited.note, "Natural brown panel");
  assert.equal(edited.status, "queued");
  assert.match(ui.noteStatus.textContent, /verified/);
  assert.throws(() =>
    customerNotes(
      {
        ...row,
        action: "deleteCustomerNote",
        key: original.key,
        revision: original.revision,
      },
      root,
    ),
  );
  await click("Delete");
  await click("Cancel");
  assert.equal(read()[0].status, "queued");
  await click("Delete");
  await click("Confirm delete");
  assert.deepEqual(read(), []);
  assert.equal(ui.noteList.children.length, 0);
});
test("verification waits for the new ID even with identical earlier notes, without reposting", async () => {
  let posts = 0,
    reads = 0;
  const old = { note: "Panel", key: "old", invoice: false };
  const latest = { ...old, key: "new" };
  const { ui, show } = panel(async (m) => {
    const result = { customerId: m.id, ...ticket };
    if (m.action === "addTicketNote") {
      posts++;
      return { ...result, saved: latest };
    }
    reads++;
    return { ...result, notes: reads >= 3 ? [old, latest] : [old] };
  });
  show(row, [ticket]);
  await tick();
  ui.noteText.value = "Panel";
  ui.noteText.oninput();
  await ui.saveNote.onclick();
  assert.equal(posts, 1);
  assert.equal(reads, 3);
  assert.equal(ui.noteList.children.length, 2);
  assert.match(ui.noteStatus.textContent, /Verified/);
});
