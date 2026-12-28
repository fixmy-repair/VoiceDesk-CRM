import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("sidebar follows active thread, saves local edits and clears on exit", async (t) => {
  const html = readFileSync(
    new URL("../extension/panel.html", import.meta.url),
    "utf8",
  );
  const el = () => ({
    children: [],
    style: {},
    setAttribute() {},
    removeAttribute() {},
    focus() {},
    select() {},
    hidden: true,
    value: "",
    replaceChildren() {
      this.children = [];
      this.textContent = "";
    },
    append(x) {
      this.children.push(x);
    },
  });
  const ui = Object.fromEntries(
    [...html.matchAll(/id="(\w+)"/g)].map((m) => [m[1], el()]),
  );
  globalThis.document = {
    documentElement: { dataset: {}, style: { setProperty() {} } },
    getElementById: (id) => ui[id],
    createElement: el,
  };
  const db = {
    rows: [
      { id: "mra:1", pos: true, tags: ["Returning Customer"] },
      { id: "legacy", tags: ["Ignore"] },
    ],
  };
  let tab = {
      id: 1,
      windowId: 1,
      url: "https://voice.google.com/u/0/messages?itemId=t.%2B18015550101",
    },
    changed;
  const timers = new Map();
  let loads = 0;
  t.mock.method(globalThis, "setInterval", (fn, ms) => timers.set(ms, fn));
  globalThis.chrome = {
    windows: { getCurrent: async () => ({ id: 1 }) },
    storage: {
      local: {
        get: async () => structuredClone(db),
        set: async (data) => Object.assign(db, structuredClone(data)),
      },
      onChanged: { addListener() {} },
    },
    runtime: {
      id: "app",
      sendMessage: async ({ message: m }) => {
        if (m.action === "readCustomerNotes")
          return {
            customerId: m.id,
            notes: structuredClone(db.testNotes ?? []),
          };
        if (m.action === "addCustomerNote") {
          const saved = {
            key: "sample",
            revision: "1",
            note: m.note,
            status: m.queued ? "queued" : "local",
            createdAt: new Date().toISOString(),
          };
          db.testNotes = [saved];
          return { customerId: m.id, saved };
        }
        if (m.action === "connection") return { configured: true };
        if (m.action === "customers") {
          loads++;
          return {
            contacts: [
              { id: "mra:1", name: "Test A", phone: "+18015550101" },
              { id: "mra:2", name: "Test B", phone: "+18015550102" },
            ],
            skipped: 0,
          };
        }
        return { customerId: m.id, tickets: [] };
      },
    },
    tabs: {
      query: async () => [tab],
      update: async (id, data) => Object.assign(tab, data),
      onActivated: { addListener() {} },
      onUpdated: {
        addListener(fn) {
          changed = fn;
        },
      },
    },
  };
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  await import("../extension/panel.js");
  await tick();
  assert.equal(ui.name.textContent, "Test A");
  assert.equal(ui.detail.textContent, "");
  assert.match(html, /id="name"[^<]*<\/h1>\s*<div id="chips"/);
  assert.ok(!html.includes(">Customer tags<"));
  assert.equal(ui.queues.children.length, 2);
  assert.equal(ui.chips.children.length, 1);
  const start = loads;
  assert.ok(timers.has(60000));
  ui.tag.value = "Unfinished tag";
  timers.get(60000)();
  await tick();
  assert.equal(loads, start + 1);
  assert.equal(ui.tag.value, "Unfinished tag");
  document.hidden = true;
  timers.get(60000)();
  await tick();
  assert.equal(loads, start + 1);
  document.hidden = false;
  ui.reload.onclick();
  await tick();
  assert.equal(loads, start + 2);
  ui.workspace.scrollTop = 480;
  ui.preferences.onclick();
  assert.equal(ui.workspace.scrollTop, 0);
  assert.equal(ui.settings.hidden, false);
  assert.equal(ui.queues.hidden, true);
  ui.theme.value = "glass";
  await ui.theme.onchange();
  assert.equal(db.appearance.theme, "glass");
  ui.brand.value = "Custom CRM";
  await ui.brand.onchange();
  assert.equal(ui.brandName.textContent, "Custom CRM");
  await ui.resetStyle.onclick();
  assert.equal(ui.brandName.textContent, "VoiceDesk CRM");
  ui.home.onclick();
  assert.equal(ui.settings.hidden, true);
  ui.backgroundEnabled.checked = false;
  await ui.backgroundEnabled.onchange();
  assert.equal(db.backgroundEnabled, false);
  assert.match(ui.backgroundStatus.textContent, /paused/);
  ui.reuse.value = "order parts";
  await ui.reuse.onchange();
  await tick();
  await tick();
  assert.ok(db.labelsV8.assignments[0].tags.includes("Order Parts"));
  ui.queues.children[0].onclick();
  await tick();
  assert.equal(ui.results.children.length, 1);
  ui.manage.onclick();
  await tick();
  ui.tagList.children
    .find((b) => b.children[1].textContent === "Order Parts")
    .onclick();
  assert.equal(ui.tagMembers.children[1].children[0].textContent, "Test A");
  ui.customers.onclick();
  ui.clearFilters.onclick();
  await tick();
  await ui.results.children[1].children[0].onclick();
  await tick();
  assert.match(tab.url, /u\/0\/messages\?itemId=t.%2B18015550102$/);
  assert.equal(ui.name.textContent, "Test B");
  assert.equal(ui.customerView.hidden, false);
  assert.equal(ui.demo, undefined);
  assert.equal(ui.directory, undefined);
  assert.equal(JSON.stringify(db.labelsV8).includes("Test A"), false);

  const previous = tab.url;
  tab.url = "https://voice.google.com/u/0/messages?itemId=t.%2B18015550199";
  changed(tab.id, { url: tab.url }, { ...tab, active: true });
  await tick();
  await tick();
  assert.equal(ui.newLocal.hidden, false);
  assert.equal(ui.localPhone.value, "+18015550199");
  ui.localName.value = "New Caller";
  await ui.newLocal.onsubmit({ preventDefault() {} });
  assert.equal(ui.name.textContent, "New Caller");
  assert.match(ui.toastMessage.textContent, /Saved locally/);
  assert.equal(ui.notice.textContent, "");
  assert.equal(ui.repairs.hidden, true);
  await tick();
  assert.equal(ui.notes.hidden, false);
  assert.equal(ui.queueNote.checked, true);
  ui.noteText.value = "Part on order";
  ui.noteText.oninput();
  await ui.syncLocal.onclick();
  assert.match(ui.notice.textContent, /draft/);
  await ui.saveNote.onclick();
  assert.equal(ui.noteStatus.textContent, "");
  assert.match(ui.toastMessage.textContent, /Verified.*sync/);
  ui.dismissToast.onclick();
  assert.equal(db.testNotes[0].status, "queued");
  ui.editLocal.onclick();
  await tick();
  assert.equal(ui.notes.hidden, false);
  assert.equal(ui.noteList.children.length, 1);
  ui.home.onclick();
  await tick();
  ui.reuse.value = "follow up";
  await ui.reuse.onchange();
  await tick();
  assert.deepEqual(
    db.labelsV8.assignments.find((r) => r.id.startsWith("local:")).tags,
    ["Follow Up"],
  );
  ui.reload.onclick();
  await tick();
  assert.equal(ui.name.textContent, "New Caller");
  tab.url = previous;
  changed(tab.id, { url: tab.url }, { ...tab, active: true });
  await tick();
  await tick();
  let phase = "InRepair";
  const requested = [];
  chrome.runtime.sendMessage = async ({ message: m }) =>
    m.action === "readCustomerNotes"
      ? { customerId: m.id, notes: [] }
      : m.action === "saveTags"
        ? { saved: m.state.version, at: Date.now() }
        : {
            customerId: (requested.push(m.history), m.id),
            tickets: phase
              ? [{ number: "63", status: phase, devices: [] }]
              : [],
            returning: true,
          };
  await ui.refreshRepairs.onclick();
  assert.ok(
    ui.chips.children.some((b) => b.textContent === "In Repair · Auto"),
  );
  assert.ok(
    ui.chips.children.some(
      (b) => b.textContent === "Returning Customer · Auto",
    ),
  );
  ui.reuse.value = "follow up";
  await ui.reuse.onchange();
  await tick();
  await tick();
  phase = "ReadyForPickup";
  await ui.refreshRepairs.onclick();
  assert.ok(
    ui.chips.children.some((b) => b.textContent === "Ready for Pickup · Auto"),
  );
  assert.ok(
    !ui.chips.children.some((b) => b.textContent.startsWith("In Repair")),
  );
  phase = null;
  await ui.refreshRepairs.onclick();
  assert.deepEqual(
    ui.chips.children.map((b) => b.textContent),
    ["Returning Customer · Auto", "Follow Up ×"],
  );
  assert.deepEqual(requested, [true, false, false]);
  assert.deepEqual(db.labelsV8.assignments.find((r) => r.id === "mra:2").tags, [
    "Follow Up",
  ]);
  ui.manage.onclick();
  await tick();
  ui.tagList.children
    .find((b) => b.children[1].textContent === "Returning Customer")
    .onclick();
  assert.equal(ui.rule.value, "returning");
  ui.rule.value = "";
  await ui.manageForm.onsubmit({ preventDefault() {} });
  assert.equal(
    db.labelsV8.rules.some(([k]) => k === "returning customer"),
    false,
  );
  ui.home.onclick();
  await tick();
  assert.equal(ui.chips.children.length, 1);
  ui.customers.onclick();
});
