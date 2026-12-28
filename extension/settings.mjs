import { call } from "./client.mjs";
export function connectionSettings($, reload, send = call) {
  const field = $("apiKey"),
    save = $("testKey"),
    remove = $("forgetKey"),
    status = $("connectionNote");
  const phrase = $("keyPhrase"),
    confirm = $("keyConfirm"),
    protect = $("protectKey"),
    unlock = $("unlockKey"),
    lock = $("lockKey");
  let encrypted = false,
    locked = false;
  function show(result) {
    const { configured } = result;
    encrypted = !!result.protected;
    locked = !!result.locked;
    protect.hidden = !configured || encrypted;
    unlock.hidden = !locked;
    lock.hidden = !encrypted || locked;
    $("confirmLabel").hidden = locked && !field.value;
    field.oninput = () => {
      $("confirmLabel").hidden = locked && !field.value;
    };

    field.placeholder = configured
      ? "Enter a replacement key"
      : "Paste MyRepairApp API key";
    remove.hidden = !configured;
    status.textContent = locked
      ? "Encrypted · Unlock to resume checks."
      : encrypted
        ? "Encrypted · Unlocked for this session."
        : configured
          ? "Saved unencrypted on this device."
          : "Add your API key to connect.";
  }
  async function run(action) {
    const key = field.value.trim(),
      passphrase = phrase.value;
    if (
      action === "protect" ||
      (action === "configure" && (encrypted || passphrase || confirm.value))
    ) {
      if (passphrase.trim().length < 12 || passphrase !== confirm.value) {
        status.textContent =
          "Enter matching passphrases of at least 12 characters.";
        return;
      }
    }
    if (action !== "connection") phrase.value = confirm.value = "";

    if (action === "configure" && !key) {
      status.textContent = "Enter your MyRepairApp API key.";
      return;
    }
    field.value = "";
    save.disabled =
      remove.disabled =
      field.disabled =
      protect.disabled =
      unlock.disabled =
      lock.disabled =
      phrase.disabled =
      confirm.disabled =
        true;
    status.textContent =
      action === "configure"
        ? "Testing customer access…"
        : "Checking connection…";
    try {
      const result = await send({
        action,
        ...(action === "configure" ? { key } : {}),
        ...(["protect", "unlock", "configure"].includes(action)
          ? { passphrase }
          : {}),
      });
      show(result);
      if (action !== "connection") {
        if (action === "configure")
          status.textContent += " " + result.count + " customers.";
        if (action === "forget") status.textContent = "API key removed.";
        try {
          await reload(result.configured && !result.locked);
        } catch {
          status.textContent += " Reopen the sidebar to refresh.";
        }
      }
    } catch (e) {
      status.textContent =
        (action === "configure" ? "Key not saved. " : "") + e.message;
    } finally {
      save.disabled =
        remove.disabled =
        field.disabled =
        protect.disabled =
        unlock.disabled =
        lock.disabled =
        phrase.disabled =
        confirm.disabled =
          false;
    }
  }
  protect.onclick = () => run("protect");
  unlock.onclick = () => run("unlock");
  lock.onclick = () => run("lock");
  phrase.onkeydown = (e) => {
    if (locked && e.key === "Enter" && !field.value) {
      e.preventDefault();
      run("unlock");
    }
  };
  save.onclick = () => run("configure");
  remove.onclick = () => run("forget");
  field.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      run("configure");
    }
  };
  return run("connection");
}

export async function experimentalSettings($, storage, index) {
  const toggle = $("voiceLabels"),
    modal = $("riskDialog"),
    agree = $("acceptRisk"),
    enable = $("enableLabels"),
    status = $("labelsStatus");
  let scope;
  const dialer = $("hideDialer");
  const paintDialer = (value) => {
    dialer.checked = typeof value === "string";
    $("dialerStatus").textContent = dialer.checked
      ? "Idle dialer hidden in Messages for /u/" + value + "/."
      : "Hide the idle dialer in Messages for the selected Voice account. Enabling refreshes Voice.";
  };
  dialer.disabled = true;
  dialer.onchange = async () => {
    const value = dialer.checked ? String(index()) : null;
    dialer.disabled = true;
    try {
      await storage.set({ dialerAccount: value });
      paintDialer(value);
    } catch {
      dialer.checked = !dialer.checked;
      $("dialerStatus").textContent = "Could not save. Try again.";
    } finally {
      dialer.disabled = false;
    }
  };
  function paint(value) {
    toggle.checked = value?.version === 1;
    status.textContent = toggle.checked
      ? "Enabled for Voice account /u/" +
        value.account +
        "/. Turn off to restore numbers."
      : "For numbered conversations in the Messages list only.";
  }
  async function persist(value) {
    toggle.disabled = true;
    try {
      await storage.set({ voiceLabelsConsent: value });
      paint(value);
    } catch {
      toggle.checked = !value;
      status.textContent = "Change failed. Reopen Settings and retry.";
    } finally {
      toggle.disabled = false;
    }
  }
  toggle.disabled = true;
  const options = await storage.get(["voiceLabelsConsent", "dialerAccount"]);
  paint(options.voiceLabelsConsent);
  paintDialer(options.dialerAccount);
  dialer.disabled = false;
  globalThis.chrome?.storage?.onChanged?.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.voiceLabelsConsent) paint(changes.voiceLabelsConsent.newValue);
    if (changes.dialerAccount) paintDialer(changes.dialerAccount.newValue);
  });
  toggle.disabled = false;
  toggle.onchange = () => {
    if (!toggle.checked) return persist(null);
    toggle.checked = false;
    scope = String(index());
    $("scopeNote").textContent =
      "Applies to the Messages list for Voice account /u/" +
      scope +
      "/ in this profile. Enabling refreshes Voice. Verify the account first.";
    agree.checked = false;
    enable.disabled = true;
    modal.showModal();
  };
  agree.onchange = () => (enable.disabled = !agree.checked);
  $("cancelLabels").onclick = () => modal.close();
  enable.onclick = () => {
    if (!modal.open || !agree.checked) return;
    modal.close();
    return persist({ version: 1, account: scope });
  };
}
