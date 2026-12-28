import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  statSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tagBackup } from "../bridge/backup.mjs";
import { syncBackup } from "../extension/backup.mjs";
import { migrate } from "../extension/directory.mjs";
import { upgrade } from "../extension/automation.mjs";
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "voice-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = { labelsV8: upgrade(migrate({})) };
  const storage = {
    get: async () => structuredClone(db),
    set: async (x) => Object.assign(db, structuredClone(x)),
  };
  const send = async (m) => tagBackup(m, dir);
  const path = join(dir, "tags.json");
  let note;
  const run = async (fn = send) => {
    await syncBackup(storage, fn, (x) => (note = x));
    return note;
  };
  return { db, run, path, dir, send };
}
test("Mac backup restores after Chrome data loss and omits customer details", async (t) => {
  const { db, run, path, dir } = fixture(t);
  await run();
  const before = db.labelsV8.version;
  db.labelsV8.version = crypto.randomUUID();
  db.labelsV8.assignments.push({
    id: "mra:7",
    tags: ["Follow Up"],
    phone: "not-saved",
    name: "not-saved",
  });
  assert.match(await run(), /Backed up/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(
    JSON.parse(readFileSync(join(dir, "tags.previous.json"))).state.version,
    before,
  );
  assert.ok(!readFileSync(path, "utf8").includes("not-saved"));
  const expected = structuredClone(db.labelsV8);
  expected.assignments = [{ id: "mra:7", tags: ["Follow Up"] }];
  delete db.backupVersion;
  db.labelsV8 = upgrade(migrate({}));
  db.unconfirmedDefaults = db.labelsV8.version;
  assert.match(
    await run(async () => {
      throw Error();
    }),
    /unavailable/,
  );
  assert.match(await run(), /Restored/);
  assert.deepEqual(db.labelsV8, expected);
  assert.equal(db.backupVersion, expected.version);
});
test("unrelated Chrome state and invalid snapshots cannot silently replace a backup", async (t) => {
  const { db, run, path, send } = fixture(t);
  await run();
  const prior = readFileSync(path, "utf8");
  const expected = db.backupVersion;
  delete db.backupVersion;
  db.labelsV8 = upgrade(migrate({}));
  assert.match(await run(), /different/);
  await assert.rejects(
    send({ action: "saveTags", expected, state: { version: "invalid" } }),
  );
  assert.equal(readFileSync(path, "utf8"), prior);
  writeFileSync(path, "invalid");
  assert.match(await run(), /unavailable/);
  assert.equal(readFileSync(path, "utf8"), "invalid");
});

test("native host round trips tags in an isolated Mac home without a POS request", async (t) => {
  const { dir, db } = fixture(t);
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  function request(message) {
    const payload = Buffer.from(JSON.stringify(message)),
      length = Buffer.alloc(4);
    length.writeUInt32LE(payload.length);
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("../bridge/host.mjs", import.meta.url))],
      {
        input: Buffer.concat([length, payload]),
        env: { HOME: dir },
        timeout: 5000,
      },
    );
    assert.equal(result.status, 0);
    assert.equal(result.stdout.readUInt32LE(), result.stdout.length - 4);
    return JSON.parse(result.stdout.subarray(4));
  }
  assert.equal(request({ action: "readTags" }).backup, null);
  assert.equal(
    request({ action: "saveTags", state: db.labelsV8 }).saved,
    db.labelsV8.version,
  );
  assert.deepEqual(request({ action: "readTags" }).backup.state, db.labelsV8);
});
