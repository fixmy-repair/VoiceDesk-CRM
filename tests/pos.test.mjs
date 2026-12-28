import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { project, safeError } from "../bridge/api.mjs";
import { receive } from "../bridge/legacy-transport.mjs";
import { snapshot } from "../extension/pos.mjs";
import { match } from "../extension/model.mjs";
import { findCustomers } from "../extension/customers.mjs";
const sample = {
  id: 10,
  firstName: "Taylor",
  lastName: "Lee",
  primaryPhone: "8015550111",
  contactPhone: "8015550112",
  email: "omitted@example.invalid",
  driversLicense: "private",
};
const a = project({ data: [sample] }).records[0];
test("projection omits sensitive extras and matches either number", () => {
  assert.deepEqual(a, {
    id: "mra:10",
    name: "Taylor Lee",
    phone: "+18015550111",
    alternate: "+18015550112",
  });
  const dir = snapshot([], [a]).next;
  assert.equal(match(dir, a.alternate).id, a.id);
  assert.equal(findCustomers(dir, "0112", new Set(), "any").length, 1);
  assert.equal(project({ customers: [{ id: 11 }] }).skipped, 1);
});
test("reject partial, empty, duplicate or malformed snapshots", () => {
  assert.throws(() =>
    project({ data: [sample], pagination: { totalPages: 2 } }),
  );
  assert.throws(() => project({ data: [{}] }));
  assert.throws(() => snapshot([], []));
  assert.throws(() => snapshot([], [a, a]));
  assert.ok(!safeError(Error("private")).includes("private"));
});
test("native transport sends only a customer request and accepts complete batches", async () => {
  let on;
  const port = {
    onMessage: {
      addListener(fn) {
        on = fn;
      },
    },
    onDisconnect: { addListener() {} },
    disconnect() {},
    postMessage(m) {
      assert.deepEqual(m, { action: "customers" });
      on({ batch: [a] });
      on({ total: 1, skipped: 0 });
    },
  };
  assert.deepEqual((await receive(port)).contacts, [a]);
  await assert.rejects(
    receive({
      ...port,
      postMessage() {
        on({ total: 8 });
      },
    }),
  );
});
test("real native executable framing with simulated API and synthetic key", () => {
  const script = `globalThis.fetch=async(url,opts)=>{
 if(url!=="https://www.myrepairapp.com/api/v2/customers"||opts.method!=="GET"||opts.headers['X-Api-Key']!=="fixture"||opts.redirect!=="error")throw Error("request");
 return Response.json({customers:[${JSON.stringify(sample)}]})}`;
  const payload = Buffer.from(JSON.stringify({ action: "customers" }));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length);
  const proc = spawnSync(
    process.execPath,
    [
      "--import",
      "data:text/javascript," + encodeURIComponent(script),
      fileURLToPath(new URL("../bridge/host.mjs", import.meta.url)),
    ],
    {
      input: Buffer.concat([header, payload]),
      env: { POS_API_KEY: "fixture" },
    },
  );
  assert.equal(proc.status, 0);
  let raw = proc.stdout;
  const messages = [];
  while (raw.length) {
    const n = raw.readUInt32LE(0);
    messages.push(JSON.parse(raw.subarray(4, 4 + n)));
    raw = raw.subarray(4 + n);
  }
  assert.deepEqual(messages, [{ batch: [a] }, { total: 1, skipped: 0 }]);
});
