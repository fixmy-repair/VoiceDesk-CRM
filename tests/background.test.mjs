import { test } from "node:test";
import assert from "node:assert/strict";
import { sweep } from "../bridge/sweep.mjs";
import {
  runBatch,
  mergeChecks,
  installSchedule,
} from "../extension/background.mjs";
function fixture() {
  let time = 10000;
  const read = () => [
    ...Array.from({ length: 32 }, (_, i) => ({
      id: 100 + i,
      primaryPhone: "8015550101",
    })),
    { id: 999 },
  ];
  return {
    read,
    clock: () => time,
    sleep: (ms) => {
      time += ms;
    },
    history: () => false,
    lookup: () => [{ status: "InRepair", devices: [] }],
  };
}
test("open repair checks rotate, deduplicate priority customers, pace requests and resume by ID", async () => {
  const opts = fixture();
  const first = await sweep(
    { priority: ["mra:100", "mra:131", "mra:131"] },
    opts,
  );
  assert.equal(first.checked, 12);
  assert.equal(first.total, 32);
  assert.equal(first.skipped, 1);
  assert.equal(first.updates.length, 13);
  assert.equal(first.updates[1].id, "mra:131");
  assert.deepEqual(first.updates[0].signals, ["opened", "repair"]);
  first.updates.forEach((row, i) => assert.equal(row.at, 10000 + i * 3200));
  const next = await sweep({ after: first.after }, opts);
  assert.equal(next.updates[0].id, "mra:112");
  assert.equal(next.checked, 24);
  const last = await sweep({ after: next.after }, opts);
  assert.equal(last.checked, 32);
  assert.equal(last.after, "");
});
test("rate limit stops the batch before advancing the failed customer", async () => {
  const opts = fixture();
  opts.lookup = (r) => {
    if (r.id === "mra:101") throw Error("HTTP 429");
    return [];
  };
  const partial = await sweep({}, opts);
  assert.match(partial.warning, /429/);
  assert.equal(partial.after, "mra:100");
  assert.equal(partial.updates.length, 2);
  assert.equal(partial.updates[1].openFailed, true);
  assert.equal(partial.failures, 1);
});
test("closure removes automatic stages and keeps previous history, newer results and unchecked customers", () => {
  const current = {
    "mra:1": { at: 1, signals: ["opened", "repair", "returning"] },
    "mra:2": { at: 9, signals: ["opened", "pickup"] },
    "mra:3": { at: 7, signals: ["parts"] },
  };
  const next = mergeChecks(current, [
    { id: "mra:1", at: 3, signals: [] },
    { id: "mra:2", at: 3, signals: [] },
  ]);
  assert.deepEqual(next["mra:1"].signals, ["returning"]);
  assert.deepEqual(next["mra:2"], current["mra:2"]);
  assert.deepEqual(next["mra:3"], current["mra:3"]);
});
function mockStore(db) {
  return {
    get: async () => structuredClone(db),
    set: async (patch) => Object.assign(db, patch),
  };
}
test("background worker honors pause and cooldown, preserves manual assignments and reads latest state", async () => {
  const db = {
    backgroundEnabled: false,
    labelsV8: { assignments: ["Manual"] },
    repairTags: { "mra:100": { at: 1, signals: ["opened"] } },
  };
  let calls = 0;
  const run = () =>
    runBatch(
      mockStore(db),
      async (msg) => {
        calls++;
        assert.equal(msg.action, "openSweep");
        assert.deepEqual(msg.priority, ["mra:100"]);
        db.repairTags["mra:100"] = {
          at: 999999,
          signals: ["pickup", "opened"],
        };
        return sweep(msg, {
          ...fixture(),
          read: () => fixture().read().slice(0, 2),
        });
      },
      () => 10000,
      (fn) => fn(),
    );
  await run();
  assert.equal(calls, 0);
  db.backgroundEnabled = true;
  await run();
  await run();
  assert.equal(calls, 1);
  assert.deepEqual(db.labelsV8.assignments, ["Manual"]);
  assert.deepEqual(db.repairTags["mra:100"].signals, ["pickup", "opened"]);
  assert.deepEqual(db.repairTags["mra:101"].signals, ["opened", "repair"]);
  assert.equal(db.repairScan.completed, 10000);
  assert.equal(db.repairScan.nextAt, 310000);
});
test("bridge failure backs off without losing progress", async () => {
  const db = { repairScan: { after: "mra:100" } };
  await runBatch(
    mockStore(db),
    async () => {
      throw Error("offline");
    },
    () => 10000,
  );
  assert.equal(db.repairScan.after, "mra:100");
  assert.equal(db.repairScan.warning, "offline");
  assert.equal(db.repairScan.nextAt, 310000);
});
test("Chrome schedules on installation and clears the alarm when paused", async (t) => {
  const db = { repairScan: { nextAt: Date.now() + 100000 } };
  let created, cleared;
  const listener = () => ({
    addListener(fn) {
      this.fire = fn;
    },
  });
  const chrome = (globalThis.chrome = {
    runtime: { onInstalled: listener(), onStartup: listener() },
    storage: { local: mockStore(db), onChanged: listener() },
    alarms: {
      onAlarm: listener(),
      get: async () => null,
      create: (name, options) => {
        created = { name, options };
      },
      clear: (name) => {
        cleared = name;
      },
    },
  });
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: async (name, o, fn) => fn({}) },
  });
  t.after(() => {
    delete navigator.locks;
    delete globalThis.chrome;
  });
  installSchedule();
  await chrome.runtime.onInstalled.fire();
  assert.equal(created.options.periodInMinutes, 1);
  db.backgroundEnabled = false;
  chrome.storage.onChanged.fire(
    { backgroundEnabled: { newValue: false } },
    "local",
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cleared, created.name);
});
test("closed history alone adds Returning Customer and a confirmed negative clears it", async () => {
  const opts = {
    ...fixture(),
    read: () => fixture().read().slice(0, 1),
    lookup: () => [],
    history: () => true,
  };
  const first = await sweep({}, opts);
  const tags = mergeChecks({}, first.updates);
  assert.deepEqual(tags["mra:100"].signals, ["returning"]);
  const second = await sweep({}, { ...opts, history: () => false });
  assert.deepEqual(mergeChecks(tags, second.updates)["mra:100"].signals, []);
});
test("a failed history check preserves returning while open stages change and vice versa", async () => {
  const opts = { ...fixture(), read: () => fixture().read().slice(0, 1) };
  const fail = () => {
    throw Error("partial");
  };
  const prior = {
    "mra:100": { at: 1, signals: ["opened", "pickup", "returning"] },
  };
  const a = await sweep({}, { ...opts, history: fail });
  assert.deepEqual(mergeChecks(prior, a.updates)["mra:100"].signals, [
    "opened",
    "repair",
    "returning",
  ]);
  const b = await sweep({}, { ...opts, lookup: fail, history: () => false });
  assert.deepEqual(mergeChecks(prior, b.updates)["mra:100"].signals, [
    "opened",
    "pickup",
  ]);
  const c = await sweep({}, { ...opts, lookup: fail, history: fail });
  assert.deepEqual(mergeChecks(prior, c.updates), prior);
});
test("all returning customers use 30 open searches and no history requests", async () => {
  const opts = fixture();
  let history = 0;
  opts.history = () => {
    history++;
    return false;
  };
  const knownReturning = opts.read().map((r) => "mra:" + r.id);
  const result = await sweep(
    { knownReturning, priority: knownReturning.slice(24, 30) },
    opts,
  );
  assert.equal(result.checked, 24);
  assert.equal(result.updates.length, 30);
  assert.equal(history, 0);
  assert.equal(result.updates.at(-1).at - result.updates[0].at, 46400);
  const prev = { "mra:100": { at: 1, signals: ["returning", "pickup"] } };
  assert.deepEqual(mergeChecks(prev, result.updates)["mra:100"].signals, [
    "opened",
    "repair",
    "returning",
  ]);
});
test("mixed batches skip verified and manually tagged IDs and keep searching first-time customers", async () => {
  const db = {
    repairTags: { "mra:100": { at: 5, signals: ["returning"] } },
    labelsV8: {
      rules: [["repeat", "returning"]],
      assignments: [
        { id: "mra:101", tags: ["Repeat"] },
        { id: "mra:102", tags: ["Returning Customer"] },
      ],
    },
  };
  const checked = [];
  await runBatch(
    mockStore(db),
    (msg) =>
      sweep(msg, {
        ...fixture(),
        history: (row) => {
          checked.push(row.id);
          return true;
        },
      }),
    () => 10000,
    (fn) => fn(),
  );
  assert.equal(checked[0], "mra:103");
  assert.equal(checked.length, 10);
  assert.equal(db.repairScan.checked, 13);
  assert.deepEqual(db.repairTags["mra:101"].signals, ["opened", "repair"]);
  assert.ok(db.repairTags["mra:103"].signals.includes("returning"));
});
