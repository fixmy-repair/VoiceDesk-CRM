import { localId } from "./files.mjs";
import { syncLead } from "./leads.mjs";
import { readKey, vault } from "./vault.mjs";
import { preference } from "./preferences.mjs";
import {
  customers,
  project,
  openRepairs,
  hasHistory,
  ticketNotes,
  safeError,
} from "./api.mjs";
import { localNotes } from "./local-notes.mjs";
import { sweep } from "./sweep.mjs";

export function authorized(key, transport = fetch) {
  if (
    typeof key !== "string" ||
    !key.trim() ||
    key.length > 4096 ||
    /[\r\n]/.test(key)
  )
    throw Error("configuration");
  return (url, options) => {
    const target = new URL(url);
    if (
      target.origin !== "https://www.myrepairapp.com" ||
      !target.pathname.startsWith("/api/v2/")
    )
      throw Error("format");
    return transport(url, {
      ...options,
      redirect: "error",
      credentials: "omit",
      headers: { ...options.headers, "X-Api-Key": key.trim() },
    });
  };
}
async function connected(pref, transport) {
  const key = await readKey(pref);
  const request = authorized(key, transport);
  return async (url, options) => {
    if ((await readKey(pref)) !== key) throw Error("configuration");
    return request(url, options);
  };
}
export async function direct(message, pref = preference, transport = fetch) {
  const { action } = message;
  if (
    ["connection", "lock", "unlock", "protect", "forget", "configure"].includes(
      action,
    )
  ) {
    const run = async () => {
      let count;
      if (action === "configure")
        count = project(await customers(authorized(message.key, transport)))
          .records.length;
      const result = await vault(
        action,
        pref,
        message.passphrase,
        message.key?.trim(),
      );
      return count === undefined ? result : { ...result, count };
    };
    return globalThis.navigator?.locks
      ? navigator.locks.request("desk-key", run)
      : run();
  }
  // Review and sync start with a local ID but require authenticated directory access.
  if (action === "reviewLead" || action === "syncLead") {
    const request = await connected(pref, transport);
    return navigator.locks.request("fixmy-directory", () =>
      syncLead(message, request, chrome.storage.local),
    );
  }
  if (localId(message.id)) {
    if (
      ![
        "readCustomerNotes",
        "addCustomerNote",
        "editCustomerNote",
        "deleteCustomerNote",
        "pauseCustomerNote",
        "queueCustomerNote",
      ].includes(action)
    )
      throw Error("format");
    // Local notes remain available while the API key is locked.
    return localNotes(() => {
      throw Error("format");
    }).handle(message);
  }
  const request = await connected(pref, transport);
  if (action === "customers") {
    const { records, skipped } = project(await customers(request));
    return { contacts: records, skipped };
  }
  if (action === "readTicketNotes" || action === "addTicketNote")
    return ticketNotes(message, request);
  const notes = localNotes(request);
  if (action === "tickets") {
    const [tickets, returning] = await Promise.all([
      openRepairs(message, request),
      message.history
        ? hasHistory(message, request).catch(() => null)
        : undefined,
    ]);
    let noteWarning = false;
    if (!message.readOnly && tickets.length)
      try {
        await notes.transfer(message, tickets);
      } catch {
        noteWarning = true;
      }
    return { customerId: message.id, tickets, returning, noteWarning };
  }
  return notes.handle(message);
}
export async function runDirectBatch(message) {
  const request = await connected(preference, fetch).catch(() => {
    throw Error("Connect MyRepairApp in Settings.");
  });
  const notes = localNotes(request);
  const queued = await notes.waiting().catch(() => null);
  const result = await sweep(message, {
    read: () => customers(request),
    lookup: (row) => openRepairs(row, request),
    history: (row) => hasHistory(row, request),
    hasQueuedNote: (id) => queued?.has(id),
    transfer: (row, tickets) =>
      queued?.has(row.id) ? notes.transfer(row, tickets) : undefined,
  });
  if (!queued)
    result.warning = "Reconnect your backup folder to transfer customer notes.";
  return result;
}
export function trustedPanel(sender, runtime) {
  return (
    sender?.id === runtime.id &&
    sender.url === runtime.getURL("panel.html") &&
    (sender.frameId === undefined || sender.frameId === 0)
  );
}
export function installDirect() {
  chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  chrome.runtime.onMessage.addListener((payload, sender, reply) => {
    if (payload?.type !== "voiceDesk" || !trustedPanel(sender, chrome.runtime))
      return;
    direct(payload.message).then(
      (result) => {
        if (
          ["configure", "lock", "unlock", "forget", "protect"].includes(
            payload.message.action,
          )
        )
          chrome.storage.local.set({ connectionRevision: crypto.randomUUID() });
        reply(result);
      },
      (e) =>
        reply({
          ...(e.taxFormat ? { taxFormat: e.taxFormat } : {}),
          error:
            e.message === "folder"
              ? "Reconnect the backup folder in Settings."
              : safeError(e),
        }),
    );
    return true;
  });
}
