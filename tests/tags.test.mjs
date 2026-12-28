import { test } from "node:test";
import assert from "node:assert/strict";
import { catalog, foreground } from "../extension/tags.mjs";
test("upgrade combines existing names and preserves saved colors after reload", () => {
  const tags = catalog([{ tags: ["VIP", "Parts"] }, { tags: ["vip", "VIP"] }]);
  assert.equal(tags.size, 2);
  tags.get("vip").color = "#213681";
  const restored = catalog([], JSON.parse(JSON.stringify([...tags.values()])));
  assert.deepEqual(restored.get("vip"), { name: "VIP", color: "#213681" });
});
test("tag text contrasts with light and dark backgrounds", () => {
  assert.equal(foreground("#fdfdfd"), "#000000");
  assert.equal(foreground("#081422"), "#ffffff");
});
import { changeTag, usage } from "../extension/tags.mjs";
test("global changes handle mixed case, prevent collisions and preserve unrelated tags", () => {
  const rows = [{ tags: ["VIP", "vip", "Pickup"] }, { tags: ["Vip"] }];
  const lib = catalog(rows);
  assert.equal(usage(rows).get("vip"), 2);
  assert.throws(
    () => changeTag(rows, lib, "vip", { name: "  PICKUP ", color: "#000000" }),
    /already exists/,
  );
  assert.throws(() =>
    changeTag(rows, lib, "", { name: " ", color: "#000000" }),
  );
  const { next, entries } = changeTag(rows, lib, "vip", {
    name: "Vip",
    color: "#123456",
  });
  assert.deepEqual(next, [{ tags: ["Vip", "Pickup"] }, { tags: ["Vip"] }]);
  assert.equal(entries.get("vip").color, "#123456");
  assert.deepEqual(changeTag(next, entries, "vip", null).next, [
    { tags: ["Pickup"] },
    { tags: [] },
  ]);
  assert.equal(rows[0].tags.length, 3);
});
