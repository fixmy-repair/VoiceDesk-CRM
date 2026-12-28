// The backdrop belongs to this header. Sample it directly, never the Voice page.
// Store inward offsets in device pixels so a palette edit reuses the same optics.
export function bevel(width, height, scale) {
  const offsets = new Int32Array(width * height);
  const radius = height / 2,
    band = Math.min(18 * scale, radius * 0.76);
  for (let x = 0; x < width; x++) {
    const dx = x + 0.5 - Math.max(radius, Math.min(width - radius, x + 0.5));
    for (let y = 0; y < height; y++) {
      const dy = y + 0.5 - radius,
        distance = Math.hypot(dx, dy),
        depth = radius - distance;
      if (depth < 0 || depth >= band) continue;
      const t = 1 - depth / band;
      const shift = (band * 0.84 * (1 - Math.sqrt(1 - t * t))) / distance;
      offsets[y * width + x] =
        -Math.round(dx * shift) - width * Math.round(dy * shift);
    }
  }
  return offsets;
}

export function refract(pixels, map) {
  const original = new Uint8ClampedArray(pixels);
  for (let i = 0; i < map.length; i++) {
    const source = 4 * (i + map[i]),
      dest = i * 4;
    const grey =
      0.213 * original[source] +
      0.715 * original[source + 1] +
      0.072 * original[source + 2];
    for (let c = 0; c < 3; c++)
      pixels[dest + c] = 1.05 * (grey + 1.46 * (original[source + c] - grey));
  }
}

// Keep every ribbon in a controlled luminance range, even with custom branding.
export function tint(hex, dark, amount) {
  const base = dark ? [13, 20, 39] : [244, 248, 255];
  return base.map((v, i) =>
    Math.round(
      v + (parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) - v) * amount,
    ),
  );
}
function paint(ctx, w, h, theme) {
  const [header, accent, logo] = theme.colors;
  const dark = theme.dark;
  const ink = (color, weight) =>
    "rgb(" + tint(color, dark, weight).join(",") + ")";
  const wash = ctx.createLinearGradient(0, 0, w, h);
  wash.addColorStop(0, ink(logo, 0.28));
  wash.addColorStop(0.47, ink(header, 0.17));
  wash.addColorStop(1, ink(accent, 0.32));
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);
  // Curved seams cross the bezel, making the displacement visible on both ends.
  for (const [start, end, color, strength] of [
    [0.19, 0.02, logo, 0.37],
    [0.38, 0.16, header, 0.25],
    [0.54, 0.82, accent, 0.31],
    [0.81, 0.95, header, 0.38],
  ]) {
    const path = new Path2D();
    path.moveTo(start * w, 0);
    path.bezierCurveTo(
      start * w,
      h * 0.55,
      (end - 0.12) * w,
      h * 0.52,
      end * w,
      h,
    );
    path.lineTo(w, h);
    path.lineTo(w, 0);
    path.closePath();
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, ink(color, 0.12));
    gradient.addColorStop(0.72, ink(color, strength));
    gradient.addColorStop(1, ink(color, 0.16));
    ctx.fillStyle = gradient;
    ctx.fill(path);
    ctx.lineWidth = 1;
    ctx.strokeStyle = dark ? "#ffffff29" : "#ffffff96";
    ctx.stroke(path);
  }
}
export function installLens(header, canvas, bar) {
  if (!globalThis.ResizeObserver || !globalThis.matchMedia) return;
  const root = document.documentElement;
  const solid = matchMedia(
    "(prefers-reduced-transparency: reduce), (forced-colors: active)",
  );
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let key = "",
    map,
    frame,
    shineFrame;
  function draw() {
    frame = 0;
    header.removeAttribute("data-lens");
    if (root.dataset.theme !== "glass") return;
    const outer = header.getBoundingClientRect(),
      inner = bar.getBoundingClientRect();
    // Keep the scroll origin and the fade aligned when branding wraps or zoom changes.
    document.body.style.setProperty("--mast-height", outer.height + "px");
    document.body.style.setProperty("--tabs-top", inner.top - outer.top + "px");
    document.body.style.setProperty(
      "--tabs-bottom",
      inner.bottom - outer.top + "px",
    );
    if (solid.matches || !CSS.supports("backdrop-filter", "blur(1px)")) return;
    if (inner.height < 1 || inner.width < inner.height) return;
    const scale = Math.min(2, devicePixelRatio, 1800 / outer.width);
    const w = Math.round(inner.width * scale),
      h = Math.round(inner.height * scale);
    const x = Math.round((inner.left - outer.left) * scale),
      y = Math.round((inner.top - outer.top) * scale);
    if (!w || !h) return;
    const style = getComputedStyle(root);
    const colors = ["--headerColor", "--accentColor", "--logoColor"].map(
      (name) => style.getPropertyValue(name).trim(),
    );
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    canvas.width = Math.round(outer.width * scale);
    canvas.height = Math.round(outer.height * scale);
    ctx.save();
    ctx.scale(scale, scale);
    paint(ctx, outer.width, outer.height, {
      colors,
      dark: root.dataset.mode === "dark",
    });
    ctx.restore();
    const size = w + "x" + h + "@" + scale;
    if (size !== key) {
      map = bevel(w, h, scale);
      key = size;
    }
    const area = ctx.getImageData(x, y, w, h);
    refract(area.data, map);
    // putImageData ignores the clip. Composite the refracted copy through a pill.
    const copy = document.createElement("canvas");
    copy.width = w;
    copy.height = h;
    const surface = copy.getContext("2d");
    if (!surface) return;
    surface.putImageData(area, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.clip();
    ctx.drawImage(copy, x, y);
    ctx.restore();
    header.dataset.lens = "ready";
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  const sizes = new ResizeObserver(schedule);
  sizes.observe(header);
  sizes.observe(bar);
  new MutationObserver(schedule).observe(root, {
    attributes: true,
    attributeFilter: ["data-theme", "data-mode", "style"],
  });
  solid.addEventListener("change", schedule);
  window.addEventListener("resize", schedule);
  function reset() {
    cancelAnimationFrame(shineFrame);
    shineFrame = 0;
    bar.style.removeProperty("--shine-x");
    bar.style.removeProperty("--shine-y");
  }
  still.addEventListener("change", reset);
  bar.addEventListener("pointerleave", reset);
  bar.addEventListener("pointermove", (e) => {
    if (
      root.dataset.theme !== "glass" ||
      still.matches ||
      solid.matches ||
      shineFrame
    )
      return;
    shineFrame = requestAnimationFrame(() => {
      shineFrame = 0;
      const box = bar.getBoundingClientRect();
      bar.style.setProperty("--shine-x", e.clientX - box.left + "px");
      bar.style.setProperty("--shine-y", e.clientY - box.top + "px");
    });
  });
  schedule();
}
