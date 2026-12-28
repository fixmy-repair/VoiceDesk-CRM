import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authorized, direct, trustedPanel } from "../extension/direct.mjs";
import { connectionSettings } from "../extension/settings.mjs";
import { localNotes } from "../extension/local-notes.mjs";
import { tagFile, legacyNotes } from "../extension/files.mjs";
import { upgrade } from "../extension/automation.mjs";
import { migrate } from "../extension/directory.mjs";
import { sweep } from "../extension/sweep.mjs";
const account = [{ id: 42, primaryPhone: "8015550101", firstName: "Test" }];
const ticket = {
  customerId: 42,
  id: "repair-one",
  ticketNumber: 121,
  createdAt: new Date(Date.now() + 5000).toISOString(),
  active: true,
  closedAt: null,
  type: "Repair",
  status: "Opened",
  checkinNotes: [],
};
const row = { id: "mra:42", phone: "+18015550101" };
function memory() {
  const values = new Map();
  return async (name, ...set) => {
    if (set.length) values.set(name, set[0]);
    else return values.get(name);
  };
}
test("settings tests before saving, masks secrets and retains the previous working key on failure", async () => {
  const pref = memory(),
    fields = {},
    reloaded = [];
  const $ = (id) => (fields[id] ??= { value: "" });
  const send = (m) =>
    direct(m, pref, async (url, o) => {
      assert.equal(url, "https://www.myrepairapp.com/api/v2/customers");
      assert.equal(o.credentials, "omit");
      assert.equal(o.redirect, "error");
      return o.headers["X-Api-Key"] === "dummy-allowed"
        ? Response.json(account)
        : new Response(null, { status: 401 });
    });
  await connectionSettings($, (v) => reloaded.push(v), send);
  $("apiKey").value = "dummy-allowed";
  await $("testKey").onclick();
  assert.equal($("apiKey").value, "");
  assert.deepEqual(reloaded, [true]);
  $("apiKey").value = "dummy-denied";
  await $("testKey").onclick();
  assert.equal(await pref("apiKey"), "dummy-allowed");
  assert.equal(JSON.stringify(fields).includes("dummy-"), false);
  const result = await send({ action: "customers" });
  assert.equal(result.contacts[0].id, row.id);
  assert.deepEqual(await send({ action: "connection" }), { configured: true });
  await $("forgetKey").onclick();
  await assert.rejects(send({ action: "customers" }), /configuration/);
  assert.deepEqual(reloaded, [true, false]);
});
test("direct requests are limited to the extension panel and MyRepairApp API", () => {
  const runtime = { id: "abc", getURL: (p) => "chrome-extension://abc/" + p };
  assert.ok(
    trustedPanel({ id: "abc", url: runtime.getURL("panel.html") }, runtime),
  );
  for (const url of [
    "https://voice.google.com/",
    "https://www.myrepairapp.com/checkins/board",
    runtime.getURL("other.html"),
  ]) {
    assert.equal(trustedPanel({ id: "abc", url }, runtime), false);
  }
  const request = authorized("fixture", () => assert.fail());
  assert.throws(() => request("https://other.example/api/v2/customers", {}));
  assert.throws(() => request("https://www.myrepairapp.com/not-api", {}));
  const manifest = JSON.parse(
    readFileSync(new URL("../extension/manifest.json", import.meta.url)),
  );
  assert.ok(!manifest.permissions.includes("nativeMessaging"));
  assert.ok(
    manifest.host_permissions.includes("https://www.myrepairapp.com/*"),
  );
});
test("extension-only notes can pause, edit, transfer, verify and prevent duplicate writes", async () => {
  let stored = {},
    writes = 0;
  const remote = structuredClone(ticket);
  const request = authorized("fixture", async (url, opts) => {
    assert.equal(opts.headers["X-Api-Key"], "fixture");
    if (opts.method === "POST") {
      assert.equal(
        url,
        "https://www.myrepairapp.com/api/v2/checkin-ticket/repair-one/note",
      );
      const input = JSON.parse(opts.body);
      assert.equal(input.displayOnInvoice, false);
      const saved = {
        ...input,
        id: "note" + ++writes,
        checkinTicketId: ticket.id,
      };
      remote.checkinNotes.push(saved);
      return Response.json(saved);
    }
    return Response.json({
      tickets: url.includes("closed=true") ? [] : [remote],
    });
  });
  const notes = localNotes(
    request,
    async () => ({
      data: structuredClone(stored),
      save: async (data) => (stored = structuredClone(data)),
    }),
    (fn) => fn(),
  );
  const { saved } = await notes.handle({
    ...row,
    action: "addCustomerNote",
    note: "Brown",
    queued: true,
  });
  const ref = { ...row, key: saved.key, revision: saved.revision };
  await notes.handle({ ...ref, action: "pauseCustomerNote" });
  const candidates = [
    {
      ticketId: ticket.id,
      number: "121",
      createdAt: Date.parse(ticket.createdAt),
    },
  ];
  await notes.transfer(row, candidates);
  assert.equal(writes, 0);
  await notes.handle({
    ...ref,
    action: "editCustomerNote",
    queued: true,
    note: "Natural brown",
  });
  await notes.transfer(row, candidates);
  await notes.transfer(row, candidates);
  assert.equal(writes, 1);
  assert.equal(remote.checkinNotes[0].note, "Natural brown");
  assert.equal(stored[row.id][0].status, "sent");
  await assert.rejects(notes.handle({ ...ref, action: "deleteCustomerNote" }));
  const local = await notes.handle({
    ...row,
    action: "addCustomerNote",
    note: "Temporary",
  });
  await notes.handle({
    ...row,
    action: "deleteCustomerNote",
    key: local.saved.key,
    revision: local.saved.revision,
  });
  assert.equal(stored[row.id].length, 1);
});
test("direct ticket lookups and background scan derive status without native messaging", async () => {
  const pref = memory();
  await pref("apiKey", "fixture");
  const get = async (url, options) => {
    assert.equal(options.method, "GET");
    return Response.json({
      tickets: url.includes("closed=true") ? [] : [ticket],
    });
  };
  const lookup = async () =>
    direct(
      { ...row, action: "tickets", history: true, readOnly: true },
      pref,
      get,
    );
  assert.equal((await lookup()).tickets[0].number, "121");
  const batch = await sweep(
    {},
    {
      read: () => account,
      lookup: async () => (await lookup()).tickets,
      history: async () => false,
    },
  );
  assert.equal(batch.updates[0].id, row.id);
  assert.ok(batch.updates[0].signals.includes("opened"));
});
function directory(files = {}) {
  const missing = () => {
    throw new DOMException("missing", "NotFoundError");
  };
  return {
    kind: "directory",
    files,
    async *entries() {
      for (const [key, val] of Object.entries(files))
        yield [key, val.kind ? val : { kind: "file" }];
    },
    getDirectoryHandle: (k) => files[k] ?? missing(),
    getFileHandle: (k, opt) => {
      if (!(k in files) && !opt?.create) missing();
      return {
        getFile: async () => ({ text: async () => JSON.stringify(files[k]) }),
        createWritable: async () => ({
          write: async (text) => (files[k] = JSON.parse(text)),
          close: async () => {},
        }),
      };
    },
  };
}
test("folder backup preserves previous tags and imports old notes with transfer markers", async () => {
  const key = "123-abc.json";
  const entries = directory({
    [key]: { note: "Panel", createdAt: new Date().toISOString(), queued: true },
    [key + ".transfer"]: { status: "sent", number: "121" },
  });
  const dir = directory({
    "customer-notes": directory({
      [Buffer.from(row.id).toString("hex")]: directory({ entries }),
    }),
  });
  const notes = await legacyNotes(dir);
  assert.equal(notes[row.id][0].status, "sent");
  const state = upgrade(migrate({}));
  await tagFile(dir, { action: "saveTags", state });
  const next = { ...state, version: "next" };
  assert.equal(
    (await tagFile(dir, { action: "saveTags", state: next })).conflict,
    true,
  );
  await tagFile(dir, {
    action: "saveTags",
    state: next,
    expected: state.version,
  });
  assert.equal(dir.files["tags.previous.json"].state.version, state.version);
  assert.equal(
    (await tagFile(dir, { action: "readTags" })).backup.state.version,
    "next",
  );
});
