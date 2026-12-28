import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { repairSummary } from "../bridge/api.mjs";
import { ticketPanel, requestRepairs } from "../extension/repairs.mjs";
const fixture = {
  customerId: "42",
  type: "Repair",
  active: true,
  status: "Opened",
  ticketNumber: 120,
  closedAt: null,
  waitingForPart: true,
  checkinNotes: ["private"],
  checkinDevices: [
    {
      item: "PS5",
      status: "InRepair",
      password: "secret",
      serialNumber: "private",
    },
    { item: "iPad", status: "WaitingForParts" },
  ],
};
const expected = {
  number: "120",
  status: "Opened",
  waiting: true,
  devices: [
    { name: "PS5", status: "InRepair" },
    { name: "iPad", status: "WaitingForParts" },
  ],
};
test("exact owner, open repairs only, deduplication and multiple statuses", () => {
  const other = [
    { customerId: 142 },
    { type: "Sale" },
    { closedAt: "yesterday" },
    { active: false },
    { status: "Closed" },
    { status: "Cancelled" },
  ].map((r, i) => ({ ...fixture, ticketNumber: i, ...r }));
  const results = repairSummary(
    {
      tickets: [
        ...other,
        fixture,
        fixture,
        { ...fixture, ticketNumber: 121, customerId: 42 },
      ],
    },
    "42",
  );
  assert.deepEqual(results, [{ ...expected, number: "121" }, expected]);
  assert.deepEqual(repairSummary({ data: { tickets: [] } }, "42"), []);
  assert.deepEqual(
    repairSummary(
      [{ ...fixture, customerId: null, customer: { id: "42" } }],
      "42",
    ),
    [expected],
  );
});
test("incomplete or conflicting results are not reported as zero open tickets", () => {
  for (const data of [
    { error: "unknown" },
    { tickets: [fixture], hasMore: true },
    { tickets: [{ ...fixture, customer: { id: 12 } }] },
    [{ ...fixture, closedAt: undefined }],
    [{ ...fixture, customerId: null }],
  ]) {
    assert.throws(() => repairSummary(data, "42"));
  }
});
test("native executable requests only open tickets and projects safe fields", () => {
  const script = `globalThis.fetch=async(url,opts)=>{
 if(url!=="https://www.myrepairapp.com/api/v2/checkin-ticket?query=8015550101&closed=false"||opts.method!=="GET"||opts.headers['X-Api-Key']!=="fixture")throw Error("request");
 return Response.json({tickets:[${JSON.stringify(fixture)}]})}`;
  const payload = Buffer.from(
    JSON.stringify({ action: "tickets", id: "mra:42", phone: "+18015550101" }),
  );
  const result = runHost(script, payload);
  assert.deepEqual(result, {
    customerId: "mra:42",
    tickets: [expected],
  });
});
test("message includes synced customer ID and primary phone only and checks reply identity", async () => {
  globalThis.chrome = {
    runtime: {
      sendMessage: async ({ message: msg }) => {
        assert.deepEqual(msg, {
          action: "tickets",
          history: true,
          id: "mra:42",
          phone: "+18015550101",
        });
        return { customerId: "mra:43", tickets: [expected] };
      },
    },
  };
  await assert.rejects(
    requestRepairs({ id: "mra:42", phone: "+18015550101", tags: ["Private"] }),
    /verified/,
  );
});
test("switching customers hides old tickets and discards slow replies", async () => {
  const el = () => ({
    children: [],
    append(c) {
      this.children.push(c);
    },
    replaceChildren() {
      this.children = [];
    },
  });
  globalThis.document = { createElement: el };
  const ui = {};
  const $ = (id) => (ui[id] ??= el());
  const jobs = [];
  const select = ticketPanel(
    $,
    (r) => new Promise((resolve, reject) => jobs.push({ r, resolve, reject })),
  );
  const a = { pos: true, id: "mra:42", phone: "+18015550101" },
    b = { ...a, id: "mra:73" };
  const wait = () => new Promise((r) => setTimeout(r, 290));
  select(a, true);
  await wait();
  select(b, true);
  assert.equal(ui.repairLoading.hidden, false);
  await wait();
  jobs[1].resolve({ tickets: [expected], returning: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(
    ui.repairList.children[0].children[1].children[1].textContent,
    "In Repair",
  );
  jobs[0].resolve({ tickets: [], returning: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(ui.repairList.children.length, 1);
  assert.equal(ui.repairLoading.hidden, true);
  const loading = ui.refreshRepairs.onclick();
  assert.equal(ui.repairLoading.hidden, false);
  jobs[2].reject(Error("offline"));
  await loading;
  assert.equal(ui.repairLoading.hidden, true);
  assert.match(ui.repairNote.textContent, /offline/);
  assert.equal(ui.repairList.children.length, 0);
  select(null, true);
  assert.equal(ui.repairs.hidden, true);
  select({ ...a, pos: false }, true);
  assert.equal(ui.repairs.hidden, true);
  select(a, false);
  assert.equal(ui.repairs.hidden, true);
  select(a, true);
  await wait();
  jobs[3].resolve({ tickets: [], returning: false });
  await new Promise((r) => setImmediate(r));
  assert.match(ui.repairNote.textContent, /No open repairs/);
});

function runHost(script, payload) {
  const h = Buffer.alloc(4);
  h.writeUInt32LE(payload.length);
  const proc = spawnSync(
    process.execPath,
    [
      "--import",
      "data:text/javascript," + encodeURIComponent(script),
      fileURLToPath(new URL("../bridge/host.mjs", import.meta.url)),
    ],
    { input: Buffer.concat([h, payload]), env: { POS_API_KEY: "fixture" } },
  );
  assert.equal(proc.status, 0);
  assert.equal(proc.stdout.readUInt32LE(), proc.stdout.length - 4);
  return JSON.parse(proc.stdout.subarray(4));
}
test("native background batch reads the directory and returns only derived status data", () => {
  const script = `globalThis.fetch=async(url,opts)=>{
 if(opts.method!=="GET")throw Error("request");
 if(url.endsWith("/customers"))return Response.json([{id:42,primaryPhone:"8015550101"}]);
 if(url.endsWith("checkin-ticket?query=8015550101&closed=true"))return Response.json({tickets:[{type:"Repair",customerId:"42",status:"Completed",closedAt:"2024-03-20T12:00:00Z"}]});
 if(!url.endsWith("checkin-ticket?query=8015550101&closed=false"))throw Error("query");
 return Response.json({tickets:[${JSON.stringify(fixture)}]})}`;
  const result = runHost(
    script,
    Buffer.from(JSON.stringify({ action: "openSweep" })),
  );
  assert.equal(result.checked, 1);
  assert.equal(result.after, "");
  const [update] = result.updates;
  assert.deepEqual(Object.keys(update).sort(), [
    "at",
    "id",
    "returning",
    "signals",
  ]);
  assert.equal(update.id, "mra:42");
  assert.equal(update.returning, true);
  assert.deepEqual(update.signals.sort(), [
    "opened",
    "parts",
    "repair",
    "returning",
  ]);
});
test("native bridge adds an internal ticket note using the verified ticket ID", () => {
  const ticket = { ...fixture, id: "ticket-test", checkinNotes: [] };
  const script = `globalThis.fetch=async(url,opts)=>{
 if(opts.method==="GET")return Response.json({tickets:[${JSON.stringify(ticket)}]});
 const body=JSON.parse(opts.body);
 if(!url.endsWith("/checkin-ticket/ticket-test/note")||opts.method!=="POST"||body.displayOnInvoice!==false)throw Error("write");
 return Response.json({id:"entry",checkinTicketId:"ticket-test",...body,createdAt:"2026-12-20T00:00:00Z"});
 }`;
  const result = runHost(
    script,
    Buffer.from(
      JSON.stringify({
        action: "addTicketNote",
        id: "mra:42",
        number: "120",
        ticketId: "ticket-test",
        note: "Order brown panel",
      }),
    ),
  );
  assert.equal(result.saved.invoice, false);
  assert.equal(result.saved.note, "Order brown panel");
});
