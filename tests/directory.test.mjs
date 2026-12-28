import { test } from "node:test";
import assert from "node:assert/strict";
import {
  liveDirectory,
  migrate,
  withTags,
  conversation,
  voiceAccount,
} from "../extension/directory.mjs";
import { thread } from "../extension/model.mjs";
import { openTicket } from "../extension/links.mjs";
test("defaults seeded once and only existing POS tags migrate", () => {
  const data = migrate({
    rows: [
      { pos: true, id: "mra:2", tags: ["VIP"] },
      { id: "unlinked", tags: ["private"] },
    ],
    tagLibrary: [{ name: "Order parts", color: "#012345" }],
  });
  assert.equal(data.assignments.length, 1);
  assert.equal(
    data.tags.find((t) => t.name === "Order parts").color,
    "#012345",
  );
  assert.deepEqual(
    withTags([{ id: "mra:2", phone: "+18015550122" }], data)[0].tags,
    ["VIP"],
  );
  data.tags = [];
  assert.deepEqual(migrate({ labelsV8: data }).tags, []);
});
test("on-demand directory shares requests, expires and allows explicit refresh", async () => {
  let count = 0,
    time = 0;
  const read = liveDirectory(
    async () => {
      count++;
      return {
        contacts: [{ id: "mra:1", name: "One", phone: "+18015550122" }],
      };
    },
    () => time,
  );
  await Promise.all([read(), read()]);
  await read();
  assert.equal(count, 1);
  time = 60001;
  await read();
  await read(true);
  assert.equal(count, 3);
});
test("Voice link round-trips correct account and number", () => {
  const url = conversation("+18015550101", "1");
  assert.equal(voiceAccount(url), "1");
  assert.equal(thread(url), "+18015550101");
  assert.throws(() => conversation("invalid", "1"));
});
test("new board tab selects an exact zero-padded ticket once", async (t) => {
  let intent,
    updated,
    clicks = 0,
    poll,
    listener;
  globalThis.chrome = {
    tabs: {
      create: async () => ({ id: 4 }),
      update: async (_, opts) => {
        updated = opts;
      },
    },
    storage: { session: { set: async (v) => (intent = v) } },
    runtime: { sendMessage: async () => intent["repair:4"].number },
  };
  await openTicket({ number: "289" });
  assert.equal(updated.url, "https://www.myrepairapp.com/checkins/board");
  globalThis.location = new URL(updated.url);
  const buttons = ["Ticket #0002890", "Ticket #000289 $0.00", "Delete"].map(
    (innerText, i) => ({
      innerText,
      getAttribute() {},
      getClientRects: () => [1],
      click() {
        assert.equal(i, 1);
        clicks++;
      },
    }),
  );
  globalThis.document = { querySelectorAll: () => buttons };
  t.mock.method(globalThis, "setInterval", (fn) => {
    poll = fn;
    return 42;
  });
  t.mock.method(globalThis, "clearInterval", () => {
    poll = null;
  });
  await import("../extension/board.js");
  await Promise.resolve();
  poll();
  poll();
  assert.equal(clicks, 1);
  assert.equal(poll, null);
});
test("board ignores nonmatches and duplicate matches", async (t) => {
  let polls,
    clicks = 0;
  globalThis.location = new URL("https://www.myrepairapp.com/checkins/board");
  globalThis.chrome = { runtime: { sendMessage: async () => "289" } };
  const button = (n) => ({
    innerText: "Ticket #" + n,
    getAttribute() {},
    getClientRects: () => [1],
    click() {
      clicks++;
    },
  });
  let buttons = [button(2890)];
  globalThis.document = { querySelectorAll: () => buttons };
  t.mock.method(globalThis, "setInterval", (fn) => {
    polls = fn;
    return 1;
  });
  const { readFileSync } = await import("node:fs");
  const { runInThisContext } = await import("node:vm");
  await runInThisContext(
    readFileSync(new URL("../extension/board.js", import.meta.url), "utf8"),
  );
  await Promise.resolve();
  polls();
  polls();
  buttons = [button(289), button("000289")];
  polls();
  polls();
  assert.equal(clicks, 0);
});
