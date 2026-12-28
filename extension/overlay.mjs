import { liveDirectory, migrate } from "./directory.mjs";
import { direct } from "./direct.mjs";
import { labeled, upgrade } from "./automation.mjs";
import { catalog, key, foreground } from "./tags.mjs";
import { match, normalize } from "./model.mjs";

export function labelsFor(numbers, contacts, data) {
  const state = upgrade(migrate(data));
  const rows = labeled(contacts, state, data.repairTags ?? {});
  const colors = catalog(rows, state.tags);
  return numbers.map((raw) => {
    const row = match(rows, normalize(raw));
    if (!row || row === "duplicate") return null;
    return {
      name: row.name,
      tags: [...row.tags]
        .sort(
          (a, b) =>
            Number(state.pins?.includes(key(b)) ?? false) -
            Number(state.pins?.includes(key(a)) ?? false),
        )
        .map((name) => {
          const { color } = colors.get(key(name));
          return { name, color, ink: foreground(color) };
        }),
    };
  });
}

function signalsChanged(change) {
  if (!change) return false;
  const before = change.oldValue ?? {},
    after = change.newValue ?? {};
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[id]?.signals ?? [],
      b = after[id]?.signals ?? [];
    if (a.length !== b.length || a.some((signal) => !b.includes(signal)))
      return true;
  }
  return false;
}
export function installLabels() {
  const read = liveDirectory(() => direct({ action: "customers" }));
  let generation = 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const {
      voiceLabelsConsent: labels,
      dialerAccount: dialer,
      connectionRevision: connection,
      labelsV8: tags,
      repairTags: repairs,
    } = changes;
    const accountOf = (c) => (c?.version === 1 ? c.account : undefined);
    const oldLabels = accountOf(labels?.oldValue),
      newLabels = accountOf(labels?.newValue);
    const oldDialer = dialer?.oldValue ?? undefined,
      newDialer = dialer?.newValue ?? undefined;
    const settings = oldLabels !== newLabels || oldDialer !== newDialer;
    // Background scans also write timestamps. Only changed signals affect badges.
    if (!settings && !connection && !tags && !signalsChanged(repairs)) return;
    if (settings || connection) generation++;
    if (
      labels ||
      connection ||
      tags?.oldValue?.locals?.length > tags?.newValue?.locals?.length
    )
      read.clear();
    const enabled = new Set();
    if (oldLabels === undefined && newLabels !== undefined)
      enabled.add(newLabels);
    if (oldDialer === undefined && newDialer !== undefined)
      enabled.add(newDialer);
    chrome.tabs.query({ url: "https://voice.google.com/*" }).then((tabs) =>
      Promise.all(
        tabs.map(async (tab) => {
          const index =
            tab.url &&
            new URL(tab.url).pathname.match(/^\/u\/(\d+)\/messages\/?$/)?.[1];
          const refresh = enabled.has(index);
          const type =
            settings || connection ? "labels-changed" : "labels-data";
          const result = await chrome.tabs
            .sendMessage(tab.id, {
              type,
              refresh,
              reset: !!connection || oldLabels !== newLabels,
            })
            .catch(() => null);
          if (refresh && result?.skip === false) {
            const current = await chrome.tabs.get(tab.id).catch(() => null);
            if (current?.url === tab.url)
              await chrome.tabs.reload(tab.id).catch(() => {});
          }
        }),
      ),
    );
  });
  async function lookup(msg) {
    const epoch = generation;
    const { voiceLabelsConsent: c, dialerAccount } =
      await chrome.storage.local.get(["voiceLabelsConsent", "dialerAccount"]);
    if (!msg.numbers)
      return {
        account: c?.version === 1 ? c.account : undefined,
        dialerAccount,
      };
    if (c?.version !== 1 || !/^\d{1,3}$/.test(c.account)) return null;

    if (
      msg.account !== c.account ||
      !Array.isArray(msg.numbers) ||
      msg.numbers.length > 50 ||
      !msg.numbers.every((n) => typeof n === "string" && n.length <= 48)
    )
      return null;
    const connection = await direct({ action: "connection" });
    if (!connection.configured || connection.locked) return [];
    const { rows } = await read();
    const data = await chrome.storage.local.get([
      "voiceLabelsConsent",
      "labelsV8",
      "repairTags",
    ]);
    if (
      epoch !== generation ||
      data.voiceLabelsConsent?.version !== 1 ||
      data.voiceLabelsConsent.account !== c.account
    )
      return [];
    return labelsFor(msg.numbers, rows, data);
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (
      msg?.type !== "voice-labels" ||
      sender.id !== chrome.runtime.id ||
      sender.frameId !== 0 ||
      !sender.tab?.id ||
      !sender.url?.startsWith("https://voice.google.com/")
    )
      return;
    lookup(msg).then(reply, () => reply(msg.numbers ? { retry: true } : null));
    return true;
  });
}
