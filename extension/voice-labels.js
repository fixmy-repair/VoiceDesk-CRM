(() => {
  const selector =
    "gv-message-thread-list-item .thread-info-content-call-info > .title > gv-annotation.participants";
  const shown = new Map();
  let account,
    dialerAccount,
    revision = 0,
    frame,
    interval,
    last = [],
    epoch = 0;
  const active = () =>
    account !== undefined &&
    !document.hidden &&
    location.pathname.replace(/\/$/, "") === "/u/" + account + "/messages";
  const send = (payload) =>
    chrome.runtime.sendMessage({ type: "voice-labels", ...payload });
  function restore(title) {
    shown.get(title)?.host.remove();
    title.removeAttribute("data-voicedesk-source");
    shown.delete(title);
  }
  function clear() {
    epoch++;
    last = [];
    for (const title of shown.keys()) restore(title);
  }
  function render(title, raw, item) {
    const signature = JSON.stringify(item);
    const previous = shown.get(title);
    if (!item) {
      if (previous) restore(title);
      return;
    }
    if (previous?.signature === signature) return;
    const host = previous?.host ?? document.createElement("span");
    host.setAttribute("data-voicedesk-label", "");
    const root = previous?.root ?? host.attachShadow({ mode: "closed" });
    const name = previous?.name ?? document.createElement("span");
    if (name.textContent !== item.name) name.textContent = item.name;
    name.style.cssText =
      "display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:21px";
    if (!previous) root.append(name);
    name.title = [item.name, raw, ...item.tags.map((t) => t.name)].join(" · ");
    let strip;
    if (item.tags.length) {
      strip = document.createElement("span");
      strip.style.cssText =
        "display:flex;gap:3px;line-height:16px;font:600 10px/16px system-ui;white-space:nowrap";
      const pill = (text, bg, ink) => {
        const el = document.createElement("span");
        el.style.cssText =
          "border-radius:8px;padding:0 5px;overflow:hidden;text-overflow:ellipsis;min-width:0";
        el.style.backgroundColor = bg;
        el.style.color = ink;
        el.textContent = text;
        strip.append(el);
        return el;
      };
      const first = item.tags[0];
      pill(first.name, first.color, first.ink);
      if (item.tags.length > 1)
        pill("+" + (item.tags.length - 1), "#64748b", "#fff").style.flex =
          "none";
      strip.title = name.title;
    }
    previous?.strip?.remove();
    if (strip) root.append(strip);
    if (!previous) {
      title.after(host);
      title.setAttribute("data-voicedesk-source", "");
    }
    shown.set(title, { raw, host, root, name, strip, signature });
  }
  function scan() {
    frame = null;
    document.documentElement?.toggleAttribute(
      "data-voicedesk-hide-dialer",
      typeof dialerAccount === "string" &&
        location.pathname.replace(/\/$/, "") ===
          "/u/" + dialerAccount + "/messages",
    );
    if (document.hidden) return;
    if (!active()) {
      clear();
      return;
    }
    const entries = [];
    for (const title of document.querySelectorAll(selector)) {
      const row = title.closest("gv-message-thread-list-item");
      const rect = row.getBoundingClientRect();
      if (
        !rect.width ||
        rect.bottom <= 0 ||
        rect.top >= innerHeight ||
        row.querySelectorAll(".participants").length !== 1
      )
        continue;
      const raw = title.textContent.trim();
      if (
        raw.length <= 48 &&
        /^[+()0-9\p{Zs}\p{Bidi_Control}.\u2010-\u2015-]+$/u.test(raw) &&
        raw.replace(/\D/g, "").length >= 7
      )
        entries.push([title, raw]);
      if (entries.length === 50) break;
    }
    for (const [title, value] of shown) {
      if (
        !value.host.isConnected ||
        value.host.previousElementSibling !== title ||
        !entries.some(([t, n]) => t === title && n === value.raw)
      ) {
        restore(title);
        last = [];
      }
    }
    if (
      last.length === entries.length &&
      entries.every(([t, n], i) => last[i][0] === t && last[i][1] === n)
    )
      return;
    last = entries;
    const ticket = ++epoch;
    if (!entries.length) return;
    send({ account, numbers: entries.map(([, n]) => n) })
      .then((items) => {
        if (ticket !== epoch || !active()) return;
        // A failed read isn't an empty match. Wait for the next scheduled check.
        if (items?.retry || items === undefined) return;
        entries.forEach(([t, n], i) => {
          if (t.isConnected && t.textContent.trim() === n)
            render(t, n, items?.[i]);
        });
      })
      .catch(() => {
        if (ticket === epoch && !chrome.runtime?.id) clear();
      });
  }
  function schedule() {
    if ((account !== undefined || typeof dialerAccount === "string") && !frame)
      frame = requestAnimationFrame(scan);
  }
  const observer = new MutationObserver(schedule);
  function invalidate() {
    if (account === undefined) return;
    epoch++;
    last = [];
    schedule();
  }
  async function setup(reset = false) {
    const run = ++revision;
    if (reset) {
      account = undefined;
      clear();
    }
    try {
      const result = await send({});
      if (run !== revision) return;
      observer.disconnect();
      clearInterval(interval);
      if (account !== result?.account) clear();
      account = result?.account;
      dialerAccount = result?.dialerAccount;
      if (typeof dialerAccount !== "string")
        document.documentElement?.removeAttribute("data-voicedesk-hide-dialer");
      if (account === undefined && typeof dialerAccount !== "string") return;
      observer.observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      if (account !== undefined) interval = setInterval(invalidate, 60000);
      if (account !== undefined) invalidate();
      else schedule();
    } catch {}
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.type === "labels-data") {
      invalidate();
      return;
    }
    if (msg?.type !== "labels-changed") return;
    if (msg.refresh) {
      const skip = !!document.querySelector(
        "textarea:focus,textarea:not(:placeholder-shown),[contenteditable=true]:focus,[contenteditable=true]:not(:empty),gv-call-sidebar gv-in-call:not(:has(> gv-make-call-panel:only-child))",
      );
      reply({ skip });
      if (!skip) return;
    }
    setup(msg.reset);
  });
  addEventListener("scroll", schedule, true);
  addEventListener("resize", schedule);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) setup();
  });
  addEventListener("pagehide", clear);
  addEventListener("pageshow", (e) => {
    if (e.persisted) setup();
  });
  setup();
})();
