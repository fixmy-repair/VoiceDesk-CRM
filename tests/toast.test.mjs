import test from "node:test";
import assert from "node:assert/strict";
import { createToast } from "../extension/toast.mjs";
test("success toasts replace each other, pause on hover or focus, then dismiss without clearing errors", () => {
  const ui = {
    toast: { hidden: true },
    toastMessage: {},
    dismissToast: {},
    notice: { textContent: "Connection failed" },
  };
  const jobs = new Set();
  const toast = createToast((id) => ui[id], {
    setTimeout(fn, ms) {
      assert.equal(ms, 4000);
      const handle = () => fn();
      jobs.add(handle);
      return handle;
    },
    clearTimeout(fn) {
      jobs.delete(fn);
    },
  });
  toast("Linked to Example. Tags kept in VoiceDesk.");
  const first = [...jobs][0];
  toast("Tag created.");
  assert.equal(ui.toastMessage.textContent, "Tag created.");
  assert.equal(jobs.has(first), false);
  assert.equal(jobs.size, 1);
  ui.toast.onmouseenter();
  ui.dismissToast.onfocus();
  ui.toast.onmouseleave();
  assert.equal(jobs.size, 0);
  ui.dismissToast.onblur();
  assert.equal(jobs.size, 1);
  [...jobs][0]();
  assert.equal(ui.toast.hidden, true);
  assert.equal(ui.toastMessage.textContent, "");
  toast("Saved locally.");
  ui.dismissToast.onclick();
  assert.equal(jobs.size, 0);
  assert.equal(ui.notice.textContent, "Connection failed");
});
