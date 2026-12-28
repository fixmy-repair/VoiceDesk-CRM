import { test } from "node:test";
import assert from "node:assert/strict";
import { bevel, refract, tint, installLens } from "../extension/lens.mjs";
test("capsule samples bend inward only near its rim at narrow and wide sizes", () => {
  for (const scale of [1, 1.25, 1.5, 2]) {
    for (const width of [252, 361, 510]) {
      const w = Math.round(width * scale),
        h = Math.round(70 * scale);
      const map = bevel(w, h, scale);
      assert.equal(map.length, w * h);
      const center = Math.floor(h / 2) * w + Math.floor(w / 2);
      assert.equal(map[center], 0);
      assert.ok(map[Math.floor(w / 2)] > 0);
      assert.ok(map[Math.floor(h / 2) * w] > 0);
      assert.equal(map[0], 0);
      for (let i = 0; i < map.length; i++) {
        if (!map[i]) continue;
        const j = i + map[i];
        assert.ok(j >= 0 && j < map.length);
        const radius = h / 2;
        const distance = (k) =>
          Math.hypot(
            Math.max(0, Math.abs((k % w) + 0.5 - w / 2) - (w / 2 - radius)),
            Math.floor(k / w) + 0.5 - radius,
          );
        assert.ok(distance(j) < distance(i));
        assert.ok(distance(i) >= radius - 18 * scale);
      }
    }
  }
});
test("the lens reads from an immutable copy and leaves alpha intact", () => {
  const pixels = new Uint8ClampedArray([
    20, 20, 20, 255, 40, 40, 40, 255, 80, 80, 80, 255,
  ]);
  refract(pixels, [1, 0, -2]);
  assert.deepEqual(
    [...pixels],
    [42, 42, 42, 255, 42, 42, 42, 255, 21, 21, 21, 255],
  );
});
test("no canvas or motion work in unsupported environments", () =>
  assert.doesNotThrow(() => installLens(null, null, null)));
test("glass nav text stays legible over extreme custom colors", () => {
  const luminance = (rgb) =>
    rgb
      .map((c) => c / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((s, n, i) => s + n * [0.2126, 0.7152, 0.0722][i], 0);
  for (const dark of [true, false]) {
    const ink = luminance(dark ? [245, 247, 255] : [22, 33, 61]);
    for (const color of [
      "#000000",
      "#ffffff",
      "#ff0000",
      "#00ff00",
      "#0000ff",
      "#ff00ff",
      "#00ffff",
      "#ffff00",
    ]) {
      const sample = new Uint8ClampedArray([...tint(color, dark, 0.38), 255]);
      refract(sample, [0]);
      const field = luminance(
        [...sample.slice(0, 3)].map((x) =>
          dark ? x * 0.875 : x * 0.91 + 255 * 0.09,
        ),
      );
      const contrast =
        (Math.max(ink, field) + 0.05) / (Math.min(ink, field) + 0.05);
      assert.ok(
        contrast >= 4.5,
        color + " dark=" + dark + " ratio=" + contrast,
      );
    }
  }
});
test("glass renders on resize, tracks the pointer without redrawing and respects reduced effects", (t) => {
  const media = [],
    frames = [],
    events = {},
    style = {};
  let resize,
    mutate,
    draws = 0;
  const context = {
    createLinearGradient() {
      return { addColorStop() {} };
    },
    fillRect() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    scale() {},
    beginPath() {},
    roundRect() {},
    clip() {},
    drawImage() {
      draws++;
    },
    putImageData() {},
    getImageData(x, y, w, h) {
      return { data: new Uint8ClampedArray(w * h * 4) };
    },
  };
  const canvas = { getContext: () => context };
  const root = { dataset: { theme: "glass", mode: "light" } };
  const layout = {};
  let offset = 0;
  const mocks = {
    document: {
      documentElement: root,
      body: {
        style: {
          setProperty(k, v) {
            layout[k] = v;
          },
        },
      },
      createElement: () => canvas,
    },
    devicePixelRatio: 2,
    CSS: { supports: () => true },
    window: { addEventListener() {} },
    getComputedStyle: () => ({ getPropertyValue: () => "#224477" }),
    ResizeObserver: class {
      constructor(f) {
        resize = f;
      }
      observe() {}
    },
    MutationObserver: class {
      constructor(f) {
        mutate = f;
      }
      observe() {}
    },
    Path2D: class {
      moveTo() {}
      bezierCurveTo() {}
      lineTo() {}
      closePath() {}
    },
    matchMedia: () => {
      const m = {
        matches: false,
        addEventListener(_, fn) {
          this.change = fn;
        },
      };
      media.push(m);
      return m;
    },
    requestAnimationFrame: (f) => frames.push(f),
    cancelAnimationFrame() {},
  };
  Object.assign(globalThis, mocks);
  t.after(() => {
    for (const id in mocks) delete globalThis[id];
  });
  const header = {
    dataset: {},
    removeAttribute() {
      delete this.dataset.lens;
    },
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 320,
      height: 160 + offset,
    }),
  };
  const bar = {
    style: {
      setProperty(k, v) {
        style[k] = v;
      },
      removeProperty(k) {
        delete style[k];
      },
    },
    addEventListener(k, v) {
      events[k] = v;
    },
    getBoundingClientRect: () => ({
      left: 15,
      top: 72 + offset,
      bottom: 142 + offset,
      width: 290,
      height: 70,
    }),
  };
  installLens(header, canvas, bar);
  frames.shift()();
  assert.equal(header.dataset.lens, "ready");
  assert.deepEqual(layout, {
    "--mast-height": "160px",
    "--tabs-top": "72px",
    "--tabs-bottom": "142px",
  });
  offset = 18;
  resize();
  mutate();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.deepEqual(layout, {
    "--mast-height": "178px",
    "--tabs-top": "90px",
    "--tabs-bottom": "160px",
  });
  events.pointermove({ clientX: 76, clientY: 102 });
  frames.shift()();
  assert.equal(style["--shine-x"], "61px");
  assert.equal(draws, 2);
  media[1].matches = true;
  media[1].change();
  events.pointermove({});
  assert.equal(frames.length, 0);
  assert.deepEqual(style, {});
  media[0].matches = true;
  media[0].change();
  frames.shift()();
  assert.equal(header.dataset.lens, undefined);
  media[0].matches = false;
  root.dataset.theme = "soft";
  mutate();
  frames.shift()();
  assert.equal(draws, 2);
});
