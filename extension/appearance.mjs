import { foreground } from "./tags.mjs";
const defaults = {
  brand: "VoiceDesk CRM",
  theme: "default",
  logo: "",
};
const colors = [
  "headerColor",
  "accentColor",
  "logoColor",
  "backgroundColor",
  "surfaceColor",
  "fieldColor",
  "textColor",
  "mutedColor",
  "linkColor",
];
const presets = {
  default: {
    light: [
      "#182238",
      "#244dbc",
      "#63e2cd",
      "#f5f6fa",
      "#ffffff",
      "#ffffff",
      "#192238",
      "#526079",
      "#244dbc",
    ],
    dark: [
      "#121a2b",
      "#90b5ff",
      "#60e2c2",
      "#0f1520",
      "#1b2333",
      "#111827",
      "#f1f5ff",
      "#b5c2d7",
      "#90b5ff",
    ],
  },
  glass: {
    light: [
      "#7970ed",
      "#4241bf",
      "#56d9cf",
      "#ecf3ff",
      "#ffffff",
      "#ffffff",
      "#16213d",
      "#364460",
      "#2a328c",
    ],
    dark: [
      "#7060d8",
      "#bbaaff",
      "#55e7d2",
      "#0c1020",
      "#192440",
      "#121830",
      "#f5f7ff",
      "#c5d1ed",
      "#c4beff",
    ],
  },
  soft: {
    light: [
      "#dce4f0",
      "#3753b9",
      "#85d5ca",
      "#e7edf5",
      "#e7edf5",
      "#e7edf5",
      "#192238",
      "#465570",
      "#233974",
    ],
    dark: [
      "#242e3e",
      "#93baff",
      "#6ad6c9",
      "#1d2635",
      "#1d2635",
      "#1d2635",
      "#f1f5ff",
      "#b5c2d7",
      "#b6ceff",
    ],
  },
};
const modes = ["light", "dark"];
function palette(theme, mode, input = {}) {
  const opacity = input.palettes?.[theme]?.[mode]?.logoOpacity;
  const result = Object.fromEntries(
    colors.map((id, i) => {
      const custom = input.palettes?.[theme]?.[mode]?.[id];
      // Ignore the old factory colors when migrating, so the new theme defaults are visible.
      const legacy =
        !input.palettes &&
        input[id]?.toLowerCase?.() !== presets.default.light[i]
          ? input[id]
          : undefined;
      const color = custom ?? legacy;
      return [
        id,
        /^#[0-9a-f]{6}$/i.test(color) ? color : presets[theme][mode][i],
      ];
    }),
  );
  result.logoOpacity = Number.isFinite(opacity)
    ? Math.min(100, Math.max(0, Math.round(opacity)))
    : 100;
  return result;
}
const inputId = (mode, id) => mode + "_" + id;
export function normalizeStyle(input = {}) {
  const value = { ...defaults, modes: {}, palettes: {} };
  for (const theme of ["default", "glass", "soft"]) {
    value.palettes[theme] = Object.fromEntries(
      modes.map((m) => [m, palette(theme, m, input)]),
    );
    const mode = input.modes?.[theme];
    value.modes[theme] = ["light", "dark"].includes(mode) ? mode : "system";
  }
  if (["glass", "soft"].includes(input.theme)) value.theme = input.theme;
  if (typeof input.brand === "string" && input.brand.trim())
    value.brand = input.brand.trim().slice(0, 32);
  if (
    typeof input.logo === "string" &&
    input.logo.startsWith("data:image/png;base64,") &&
    input.logo.length < 150000
  )
    value.logo = input.logo;
  return value;
}
async function thumbnail(file) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 2 * 1024 * 1024
  )
    throw Error();
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const scale = 128 / Math.max(img.width, img.height);
    const w = img.width * scale,
      h = img.height * scale;
    canvas.getContext("2d").drawImage(img, (128 - w) / 2, (128 - h) / 2, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    img.close();
  }
}
export function appearance($, storage, initial) {
  let current;
  const system = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
  function renderMode() {
    const choice = current.modes[current.theme];
    const active =
      choice === "system" ? (system?.matches ? "dark" : "light") : choice;
    const root = document.documentElement;
    root.dataset.mode = active;
    const pair = current.palettes[current.theme];
    for (const id of colors) {
      root.style.setProperty("--" + id, pair[active][id]);
      root.style.setProperty("--" + id + "Ink", foreground(pair[active][id]));
    }
    root.style.setProperty("--logoOpacity", pair[active].logoOpacity + "%");
    root.dataset.clearLogo = String(pair[active].logoOpacity === 0);
    for (const mode of modes) {
      const opacity = pair[mode].logoOpacity;
      $(inputId(mode, "logoOpacity")).value = String(opacity);
      $(mode + "OpacityValue").textContent = opacity + "%";
      $(mode + "Active").hidden = active !== mode;
      for (const id of colors) {
        const field = $(inputId(mode, id));
        if ((field.value ?? "").toLowerCase() !== pair[mode][id].toLowerCase())
          field.value = pair[mode][id];
      }
    }
    $("colorMode").value = choice;
    $("modeNote").textContent =
      choice === "system"
        ? "Following system · " + (active === "dark" ? "Dark" : "Light")
        : "Saved for this theme.";
  }
  system?.addEventListener("change", () => {
    if (current.modes[current.theme] === "system") renderMode();
  });
  function apply(value) {
    current = normalizeStyle(value);
    const root = document.documentElement;
    root.dataset.theme = current.theme;
    renderMode();
    for (const id of ["brand", "theme"])
      if (document.activeElement !== $(id)) $(id).value = current[id];
    $("brandName").textContent = current.brand;
    $("brandMark").style.display = current.logo ? "none" : "";
    $("brandImage").hidden = !current.logo;
    if (current.logo) $("brandImage").src = current.logo;
    else $("brandImage").removeAttribute("src");
    $("clearLogo").disabled = !current.logo;
  }
  async function save(value) {
    const prior = current;
    apply(value);
    try {
      await storage.set({ appearance: current });
      $("styleNote").textContent = "Appearance saved.";
    } catch {
      apply(prior);
      $("styleNote").textContent = "Could not save appearance.";
    }
  }
  apply(initial);
  $("colorMode").onchange = () =>
    save({
      ...current,
      modes: { ...current.modes, [current.theme]: $("colorMode").value },
    });
  for (const id of ["brand", "theme"]) {
    $(id).onchange = () => {
      const value = normalizeStyle({ ...current, [id]: $(id).value });
      $(id).value = value[id];
      return save(value);
    };
  }
  for (const mode of modes) {
    const update = (changes) => ({
      ...current,
      palettes: {
        ...current.palettes,
        [current.theme]: {
          ...current.palettes[current.theme],
          [mode]: changes,
        },
      },
    });
    for (const id of colors) {
      const field = $(inputId(mode, id));
      const edit = () =>
        update({ ...current.palettes[current.theme][mode], [id]: field.value });
      field.oninput = () => apply(edit());
      field.onchange = () => save(edit());
    }
    const opacity = $(inputId(mode, "logoOpacity"));
    const adjust = () =>
      update({
        ...current.palettes[current.theme][mode],
        logoOpacity: Number(opacity.value),
      });
    opacity.oninput = () => apply(adjust());
    opacity.onchange = () => save(adjust());
    $(mode + "Reset").onclick = () =>
      save(update(palette(current.theme, mode)));
  }
  $("resetColors").onclick = () =>
    save({
      ...current,
      palettes: {
        ...current.palettes,
        [current.theme]: normalizeStyle().palettes[current.theme],
      },
    });
  $("resetStyle").onclick = () => save(defaults);
  $("chooseLogo").onclick = () => $("logoFile").click();
  $("clearLogo").onclick = () => save({ ...current, logo: "" });
  $("logoFile").onchange = async () => {
    const file = $("logoFile").files[0];
    if (!file) return;
    try {
      const logo = await thumbnail(file);
      await save({ ...current, logo });
    } catch {
      $("styleNote").textContent =
        "Choose a valid PNG, JPEG or WebP up to 2 MB.";
    } finally {
      $("logoFile").value = "";
    }
  };
  return apply;
}
