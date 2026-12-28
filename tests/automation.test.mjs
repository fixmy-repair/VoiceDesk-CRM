import test from "node:test";
import assert from "node:assert/strict";
import { signals, upgrade, labeled, bind } from "../extension/automation.mjs";
import { previousRepair, repairSummary } from "../bridge/api.mjs";
import { migrate } from "../extension/directory.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const closed = {
  ticketNumber: 70,
  type: "Repair",
  status: "Closed",
  customerId: "23",
  closedAt: "2024-01-01T00:00:00Z",
  active: true,
};
const open = {
  ...closed,
  closedAt: null,
  status: "Opened",
  checkinDevices: [{ status: "InRepair" }, { status: "ReadyForPickup" }],
};
const summary = (t) => repairSummary({ tickets: [t] }, "23");
test("only verified past closed repairs count toward returning customers", () => {
  assert.equal(previousRepair({ tickets: [closed] }, "23"), true);
  for (const patch of [
    { customerId: "24" },
    { type: "Sale" },
    { status: "Cancelled" },
    { isReturn: true },
    { voidedAt: "yesterday" },
    { active: false },
    { closedAt: null },
    { closedAt: "not a date" },
    { status: "Void" },
    { status: "Refunded" },
    { checkinDevices: [{ status: "Unrepairable" }] },
  ]) {
    assert.equal(
      previousRepair([{ ...closed, ...patch }], "23"),
      false,
      JSON.stringify(patch),
    );
  }
  assert.throws(() => previousRepair({ tickets: [], hasMore: true }, "23"));
  assert.throws(() =>
    previousRepair([{ ...closed, customer: { id: "24" } }], "23"),
  );
});
test("status lifecycle, multiple devices and multiple tickets", () => {
  const active = signals(summary(open), false);
  assert.deepEqual(active, ["opened", "repair", "pickup"]);
  const ready = signals(
    summary({ ...open, status: "ReadyForPickup", waitingForPart: true }),
    false,
    active,
  );
  assert.deepEqual(ready, ["opened", "pickup"]);
  const both = [
    ...summary(open),
    ...summary({ ...open, ticketNumber: 71, status: "Diagnosis" }),
  ];
  assert.deepEqual(signals(both, true), [
    "returning",
    "opened",
    "repair",
    "pickup",
    "diagnosis",
  ]);
  assert.deepEqual(signals(summary(closed), true, ready), ["returning"]);
  assert.deepEqual(signals([], null, ["repair", "returning"]), ["returning"]);
  assert.deepEqual(signals([], false, ["repair", "returning"]), []);
});
test("waiting for parts alone does not mean a purchase is needed", () => {
  const flags = signals(
    summary({ ...open, status: "WaitingForParts", waitingForPart: true }),
    false,
  );
  assert.deepEqual(flags, ["opened", "parts"]);
  assert.deepEqual(
    signals(summary({ ...open, status: "PartsOrdered" }), false),
    ["opened", "ordered"],
  );
});
test("manual labels stay separate, renamed rules follow, disabled rules disappear", () => {
  const state = upgrade(
    migrate({
      labelsV8: {
        tags: [{ name: "VIP", color: "#001122" }],
        pins: [],
        assignments: [{ id: "mra:23", tags: ["VIP", "In Repair"] }],
      },
    }),
  );
  const contacts = [{ id: "mra:23" }],
    facts = { "mra:23": { signals: ["repair", "pickup"] } };
  const first = labeled(contacts, state, facts)[0];
  assert.deepEqual(first.manual, ["VIP", "In Repair"]);
  assert.equal(first.tags.filter((t) => t === "In Repair").length, 1);
  assert.deepEqual(labeled(contacts, state, {})[0].tags, ["VIP", "In Repair"]);
  state.rules = bind(state.rules, "ready for pickup", "Pickup", "pickup");
  state.tags.push({ name: "Pickup", color: "#4422ff" });
  assert.ok(labeled(contacts, state, facts)[0].tags.includes("Pickup"));
  state.rules = bind(state.rules, "pickup", "Pickup", "");
  assert.deepEqual(labeled(contacts, state, facts)[0].auto, ["In Repair"]);
});
test("bridge queries closed history and exposes only a boolean alongside open repairs", () => {
  const script = `globalThis.fetch=async(url,opts)=>{
 if(opts.method!=="GET"||!url.includes('query=8015550101'))throw Error('request');
 const previous={...${JSON.stringify(closed)},notes:"do not share"};
 return Response.json({tickets:url.endsWith("closed=true")?[previous]:[]});
 }`;
  const payload = Buffer.from(
    JSON.stringify({
      action: "tickets",
      id: "mra:23",
      phone: "+18015550101",
      history: true,
    }),
  );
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
  assert.deepEqual(JSON.parse(proc.stdout.subarray(4)), {
    customerId: "mra:23",
    tickets: [],
    returning: true,
  });
});
