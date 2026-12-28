import test from "node:test";
import assert from "node:assert/strict";
import { vault, readKey } from "../extension/vault.mjs";
import { labelsFor } from "../extension/overlay.mjs";
import { experimentalSettings } from "../extension/settings.mjs";
import { readFileSync } from "node:fs";
import vm from "node:vm";
test("protect existing key, restart, reject wrong password, unlock, lock and forget", async () => {
  let saved = "example-credential",
    memory = {};
  const pref = async (_, ...args) =>
    args.length ? (saved = structuredClone(args[0])) : structuredClone(saved);
  const session = {
    get: async () => memory,
    set: async (v) => (memory = v),
    remove: async () => (memory = {}),
  };
  const run = (action, phrase) =>
    vault(action, pref, phrase, undefined, session);
  const phrase = "test-only example passphrase";
  await assert.rejects(run("protect", "short"), /passphrase/);
  assert.equal(saved, "example-credential");
  await run("protect", phrase);
  assert.ok(saved.cipher instanceof ArrayBuffer);
  assert.equal(await readKey(pref, session), "example-credential");
  memory = {};
  assert.equal((await run("connection")).locked, true);
  await assert.rejects(run("unlock", "wrong"), /unlock/);
  await assert.rejects(readKey(pref, session), /locked/);
  await run("unlock", phrase);
  assert.equal(await readKey(pref, session), "example-credential");
  await run("lock");
  assert.deepEqual(memory, {});
  await assert.rejects(readKey(pref, session), /locked/);
  await run("forget");
  assert.equal(saved, null);
});
test("unique numbers only, projected labels and no notes or IDs", () => {
  const contacts = [
    {
      id: "mra:a",
      name: "Alex",
      phone: "+18015550123",
      alternate: "+18015550124",
      notes: "private",
    },
    { id: "mra:b", name: "Sam", phone: "+18015550124" },
  ];
  const [item, ...others] = labelsFor(
    ["(801) 555-0123‬", "8015550124", "8015550100", "Group"],
    contacts,
    {
      tagLibrary: [{ name: "Follow Up", color: "#ffdc69" }],
      rows: [{ pos: true, id: "mra:a", tags: ["Follow Up"] }],
    },
  );
  assert.deepEqual(item, {
    name: "Alex",
    tags: [{ name: "Follow Up", color: "#ffdc69", ink: "#000000" }],
  });
  assert.deepEqual(others, [null, null, null]);
});
test("consent requires open dialog and checkbox, cancel and revoke stay off", async () => {
  let state = {};
  const ui = {},
    $ = (id) =>
      (ui[id] ??= {
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
        },
      });
  await experimentalSettings(
    $,
    { get: async () => state, set: async (v) => (state = v) },
    () => "1",
  );
  const toggle = $("voiceLabels");
  assert.equal(toggle.checked, false);
  toggle.checked = true;
  toggle.onchange();
  $("enableLabels").onclick();
  assert.deepEqual(state, {});
  $("cancelLabels").onclick();
  assert.equal(toggle.checked, false);
  toggle.checked = true;
  toggle.onchange();
  $("acceptRisk").checked = true;
  $("acceptRisk").onchange();
  await $("enableLabels").onclick();
  assert.deepEqual(state.voiceLabelsConsent, { account: "1", version: 1 });
  toggle.checked = false;
  await toggle.onchange();
  assert.equal(state.voiceLabelsConsent, null);
});
test("conversation list restores source after row reuse and revocation", async () => {
  let consent = null,
    listener,
    scan,
    host,
    hidden = false,
    reads = 0,
    timer,
    visibility,
    tag = "Order Parts",
    retry = false;
  const row = {
    getBoundingClientRect: () => ({ width: 260, top: 20, bottom: 96 }),
    querySelectorAll: () => [title],
  };
  const title = {
    closest: () => row,
    textContent: "(801) 555-0123",
    isConnected: true,
    after(el) {
      host = el;
      el.previousElementSibling = this;
    },
    setAttribute() {
      hidden = true;
    },
    removeAttribute() {
      hidden = false;
    },
  };
  const element = () => ({
    style: {},
    setAttribute() {},
    isConnected: true,
    append(child) {
      this.children ??= [];
      this.children.push(child);
    },
    attachShadow() {
      return this;
    },
    remove() {
      this.isConnected = false;
    },
  });
  const context = {
    document: {
      addEventListener(type, fn) {
        if (type === "visibilitychange") visibility = fn;
      },
      querySelectorAll() {
        reads++;
        return [title];
      },
      createElement: element,
    },
    chrome: {
      runtime: {
        onMessage: {
          addListener(fn) {
            listener = fn;
          },
        },
        sendMessage: async (m) =>
          m.numbers
            ? retry
              ? { retry: true }
              : m.numbers.map((n) =>
                  n === title.textContent && n.endsWith("0123")
                    ? { name: "Alex", tags: [{ name: tag }] }
                    : null,
                )
            : consent,
      },
    },
    location: { pathname: "/u/1/messages" },
    innerHeight: 500,
    MutationObserver: class {
      constructor(fn) {
        scan = fn;
      }
      disconnect() {}
      observe() {}
    },
    requestAnimationFrame: setImmediate,
    setInterval(fn) {
      timer = fn;
    },
    clearInterval() {},
    addEventListener() {},
  };
  const flush = async () => {
    await new Promise(setImmediate);
    await new Promise(setImmediate);
  };
  vm.runInNewContext(
    readFileSync(
      new URL("../extension/voice-labels.js", import.meta.url),
      "utf8",
    ),
    context,
  );
  await flush();
  assert.equal(reads, 0);
  consent = { account: "1" };
  listener({ type: "labels-changed" });
  await flush();
  assert.equal(hidden, true);
  assert.match(host.children[0].title, /Alex.*Order Parts/);
  const originalHost = host,
    originalName = host.children[0];
  for (let i = 0; i < 5; i++) {
    listener({ type: "labels-data" });
    timer();
    await flush();
    assert.equal(host, originalHost);
    assert.equal(host.children[0], originalName);
    assert.equal(hidden, true);
  }
  context.document.hidden = true;
  visibility();
  context.document.hidden = false;
  visibility();
  await flush();
  assert.equal(host, originalHost);
  retry = true;
  timer();
  await flush();
  assert.equal(hidden, true);
  assert.equal(host, originalHost);
  retry = false;
  tag = "Follow Up";
  listener({ type: "labels-data" });
  await flush();
  assert.equal(host, originalHost);
  assert.equal(host.children[0], originalName);
  assert.match(originalName.title, /Follow Up/);
  title.textContent = "8015550199";
  scan();
  await flush();
  assert.equal(hidden, false);
  title.textContent = "8015550123";
  scan();
  await flush();
  assert.equal(hidden, true);
  consent = null;
  listener({ type: "labels-changed" });
  await flush();
  assert.equal(hidden, false);
  assert.equal(host.isConnected, false);
});
