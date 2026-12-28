import { test } from "node:test";
import assert from "node:assert/strict";
test("page listener ignores synthetic clicks and sends only a one-time signal", async () => {
  let listener;
  let received;
  globalThis.window = {
    addEventListener(_, f) {
      listener = f;
    },
    removeEventListener() {
      listener = null;
    },
  };
  globalThis.chrome = {
    runtime: { sendMessage: async (msg) => (received = msg) },
  };
  await import("../extension/voice-click.js");
  listener({ isTrusted: false });
  assert.equal(received, undefined);
  listener({ isTrusted: true });
  assert.equal(listener, null);
  assert.deepEqual(received, { type: "voice-click" });
});
