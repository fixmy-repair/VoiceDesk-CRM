import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeStyle, appearance } from "../extension/appearance.mjs";
test("custom colors and names are normalized and external logo URLs are rejected", () => {
  const x = normalizeStyle({
    theme: "soft",
    brand: "  North Shop ",
    headerColor: "#00abcf",
    logo: "https://invalid.test",
    accentColor: "url(x)",
  });
  assert.equal(x.palettes.soft.light.headerColor, "#00abcf");
  assert.equal(x.theme, "soft");
  assert.equal(x.brand, "North Shop");
  assert.equal(x.logo, "");
  assert.equal(x.palettes.default.light.accentColor, "#244dbc");
});
test("uploaded image is resized, restored on reload and removable", async () => {
  const ui = {};
  const $ = (id) =>
    (ui[id] ??= {
      style: {},
      removeAttribute(k) {
        delete this[k];
      },
    });
  const props = {};
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const canvas = {
    getContext: () => ({
      drawImage(_img, x, y, w, h) {
        assert.deepEqual([x, y, w, h], [0, 32, 128, 64]);
      },
    }),
    toDataURL: () => png,
  };
  globalThis.document = {
    documentElement: {
      dataset: {},
      style: {
        setProperty(k, v) {
          props[k] = v;
        },
      },
    },
    createElement: () => canvas,
  };
  globalThis.createImageBitmap = async () => ({
    width: 512,
    height: 256,
    close() {},
  });
  let saved;
  const storage = { set: async (data) => (saved = data.appearance) };
  appearance($, storage, { headerColor: "#ffffff" });
  assert.equal(props["--headerColorInk"], "#000000");
  $("logoFile").files = [{ type: "image/png", size: 128 }];
  await $("logoFile").onchange();
  assert.equal(saved.logo, png);
  appearance($, storage, saved);
  assert.equal($("brandImage").src, png);
  await $("clearLogo").onclick();
  assert.equal(saved.logo, "");
  assert.equal($("brandImage").hidden, true);
  $("logoFile").files = [{ type: "image/svg+xml", size: 10 }];
  await $("logoFile").onchange();
  assert.equal(saved.logo, "");
});
test("each theme remembers its mode, follows live system changes only when selected, and resets", async (t) => {
  const root = { dataset: {}, style: { setProperty() {} } };
  globalThis.document = { documentElement: root };
  let notify;
  const system = {
    matches: true,
    addEventListener(event, fn) {
      assert.equal(event, "change");
      notify = fn;
    },
  };
  globalThis.matchMedia = (query) => {
    assert.equal(query, "(prefers-color-scheme: dark)");
    return system;
  };
  t.after(() => {
    delete globalThis.matchMedia;
  });
  const ui = {};
  const $ = (id) => (ui[id] ??= { style: {}, removeAttribute() {} });
  let saves = 0,
    stored;
  const storage = {
    set: async (obj) => {
      stored = structuredClone(obj.appearance);
      saves++;
    },
  };
  const apply = appearance($, storage, {
    brand: "Shop",
    accentColor: "#ff3311",
  });
  const choose = async (id, value) => {
    $(id).value = value;
    await $(id).onchange();
  };
  assert.equal(root.dataset.mode, "dark");
  assert.equal($("colorMode").value, "system");
  system.matches = false;
  notify();
  assert.equal(root.dataset.mode, "light");
  assert.equal(saves, 0);
  await choose("colorMode", "dark");
  system.matches = true;
  notify();
  system.matches = false;
  notify();
  assert.equal(root.dataset.mode, "dark");
  await choose("theme", "glass");
  assert.equal(root.dataset.mode, "light");
  await choose("colorMode", "light");
  system.matches = true;
  notify();
  assert.equal(root.dataset.mode, "light");
  await choose("theme", "soft");
  assert.equal(root.dataset.mode, "dark");
  system.matches = false;
  notify();
  assert.equal(root.dataset.mode, "light");
  assert.equal(stored.palettes.soft.dark.accentColor, "#ff3311");
  assert.equal(stored.brand, "Shop");
  assert.deepEqual(stored.modes, {
    default: "dark",
    glass: "light",
    soft: "system",
  });
  apply({ ...stored, theme: "default" });
  assert.equal(root.dataset.mode, "dark");
  assert.equal($("colorMode").value, "dark");
  await $("resetStyle").onclick();
  assert.deepEqual(stored.modes, {
    default: "system",
    glass: "system",
    soft: "system",
  });
  assert.equal(root.dataset.mode, "light");
});
test("six palettes switch live, persist independently, and reset separately", async (t) => {
  const vars = {},
    ui = {},
    $ = (id) => (ui[id] ??= { style: {}, removeAttribute() {} });
  globalThis.document = {
    documentElement: {
      dataset: {},
      style: {
        setProperty(k, v) {
          vars[k] = v;
        },
      },
    },
  };
  let notify, stored;
  const system = {
    matches: false,
    addEventListener(_, fn) {
      notify = fn;
    },
  };
  globalThis.matchMedia = () => system;
  t.after(() => {
    delete globalThis.matchMedia;
  });
  const storage = {
    set: async (obj) => {
      stored = structuredClone(obj.appearance);
    },
  };
  const choose = async (id, v) => {
    $(id).value = v;
    await $(id).onchange();
  };
  const apply = appearance($, storage, {
    headerColor: "#169088",
    brand: "Test",
  });
  const themes = ["default", "glass", "soft"];
  for (const [i, theme] of themes.entries()) {
    await choose("theme", theme);
    assert.equal(vars["--headerColor"], "#169088");
    await choose("light_headerColor", "#a0000" + i);
    await choose("dark_headerColor", "#b0000" + i);
    await choose("light_accentColor", "#c0000" + i);
    await choose("dark_logoColor", "#d0000" + i);
    assert.equal(vars["--headerColor"], "#a0000" + i);
  }
  for (const [i, theme] of themes.entries()) {
    apply({ ...structuredClone(stored), theme });
    system.matches = true;
    notify();
    assert.equal(vars["--headerColor"], "#b0000" + i);
    assert.equal(vars["--logoColor"], "#d0000" + i);
    assert.equal(ui.darkActive.hidden, false);
    system.matches = false;
    notify();
    assert.equal(vars["--headerColor"], "#a0000" + i);
    assert.equal(vars["--accentColor"], "#c0000" + i);
    assert.equal(ui.lightActive.hidden, false);
  }
  await ui.lightReset.onclick();
  assert.equal(stored.brand, "Test");
  assert.equal(stored.palettes.soft.dark.headerColor, "#b00002");
  assert.equal(stored.palettes.glass.light.headerColor, "#a00001");
  assert.equal(
    vars["--headerColor"],
    normalizeStyle().palettes.soft.light.headerColor,
  );
});
test("reset colors preserves logo, mode, branding, and other themes", async () => {
  const fields = {},
    props = {};
  const $ = (id) => (fields[id] ??= { style: {}, removeAttribute() {} });
  globalThis.document = {
    documentElement: {
      dataset: {},
      style: { setProperty: (k, v) => (props[k] = v) },
    },
  };
  let saved;
  const initial = normalizeStyle({
    brand: "Repair Shop",
    theme: "glass",
    logo: "data:image/png;base64,AA==",
    modes: { glass: "dark" },
  });
  initial.palettes.soft.light.fieldColor = "#111111";
  appearance($, { set: async (data) => (saved = data.appearance) }, initial);
  for (const [id, value] of Object.entries({
    dark_logoOpacity: "0",
    light_surfaceColor: "#111222",
    dark_textColor: "#444555",
  })) {
    $(id).value = value;
    await $(id).onchange();
  }
  assert.equal(props["--logoOpacity"], "0%");
  assert.equal(props["--textColor"], "#444555");
  assert.equal(saved.palettes.glass.light.surfaceColor, "#111222");
  await $("resetColors").onclick();
  assert.deepEqual(saved, initial);
  assert.equal(props["--logoOpacity"], "100%");
});
