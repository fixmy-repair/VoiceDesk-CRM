import { call } from "./client.mjs";
// Only render text. MyRepairApp also returns formatted notes from its web editor.
export function readableNote(value) {
  return value
    .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(
      /&(nbsp|amp|lt|gt|quot|#39|#x27);/gi,
      (_, key) =>
        ({
          nbsp: " ",
          amp: "&",
          lt: "<",
          gt: ">",
          quot: '"',
          "#39": "'",
          "#x27": "'",
        })[key.toLowerCase()],
    )
    .trim();
}
export function notePanel($, send = call, notify) {
  const menu = $("noteTarget"),
    list = $("noteList"),
    input = $("noteText"),
    save = $("saveNote"),
    retry = $("noteReload");
  const queueChoices = new Map();
  const drafts = new Map(),
    pending = new Map(),
    uncertain = new Map();
  let visibleKeys = new Set(),
    editing = false;
  let current,
    targets = [],
    generation = 0,
    ready = false,
    signature = "";
  const status = (text) => ($("noteStatus").textContent = text);
  function success(message) {
    if (!notify) return status(message);
    status("");
    notify(message);
  }
  function controls() {
    const busy = pending.has(current?.key);
    input.disabled = !current || busy || editing;
    $("queueNote").disabled = busy || editing;
    save.disabled =
      !ready ||
      editing ||
      busy ||
      !input.value.trim() ||
      uncertain.has(current?.key);
    retry.disabled = !current || busy || editing;
    menu.disabled = editing;
  }
  function localActions(item, entry, stamp) {
    const target = current;
    if (!entry.key) return;
    const labels = {
      sent: "Copied to #" + entry.number,
      queued: target.local
        ? "Waiting for sync and the next ticket"
        : "Waiting for next ticket",
      review: "Choose a ticket",
      checking: "Checking transfer",
      uncertain: "Check #" + entry.number + " before adding again",
      local: "device only",
      paused: "Transfer paused",
    };
    stamp.textContent += " · " + labels[entry.status];
    if (!["local", "queued", "review", "paused"].includes(entry.status)) return;
    const bar = document.createElement("div");
    bar.className = "noteActions";
    const epoch = generation;
    const active = () => current === target && generation === epoch;
    const mutate = async (action, changes = {}) => {
      const result = await send({
        action,
        id: target.id,
        key: entry.key,
        revision: entry.revision,
        ...changes,
      });
      if (
        result?.customerId !== target.id ||
        (action === "deleteCustomerNote"
          ? result.deleted
          : result.saved?.key) !== entry.key
      )
        throw Error();
      return result.saved;
    };
    function button(label, handler) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.onclick = handler;
      bar.append(b);
      return b;
    }
    async function begin(removing) {
      if (!active() || editing || pending.has(target.key)) return;
      editing = true;
      controls();
      const resume = entry.status === "queued";
      if (resume) {
        try {
          await mutate("pauseCustomerNote");
        } catch {
          if (active()) {
            await open(target);
            status("Note changed or transfer started. Check the latest notes.");
          }
          return;
        }
      }
      if (!active()) return;
      const hint = document.createElement("div");
      hint.textContent = removing
        ? "Delete this customer note permanently?"
        : resume
          ? "Transfer paused while editing."
          : "Edit customer note";
      bar.replaceChildren(hint);
      const field = document.createElement("textarea");
      if (!removing) {
        field.value = entry.note;
        field.maxLength = 4000;
        field.rows = 3;
        field.setAttribute("aria-label", "Edit customer note");
        bar.append(field);
      }
      let working = false;
      async function finish(cancel) {
        if (working || !active()) return;
        if (!cancel && !removing && !field.value.trim()) {
          hint.textContent = "Enter a note or choose Delete.";
          return;
        }
        working = true;
        for (const el of bar.children) el.disabled = true;
        try {
          let saved;
          if (cancel && resume)
            await mutate("queueCustomerNote", { queued: true });
          else if (!cancel)
            saved = removing
              ? await mutate("deleteCustomerNote")
              : await mutate("editCustomerNote", {
                  note: field.value.trim(),
                  queued: resume,
                });
          if (!active()) return;
          const notes = await open(target);
          if (!notes || current !== target || cancel) return;
          const fresh = notes.find((n) => n.key === entry.key);
          const verified = removing
            ? !fresh
            : fresh?.revision === saved.revision &&
              fresh.note === field.value.trim();
          if (verified)
            success(
              removing
                ? "Customer note deleted."
                : "Changes saved and verified.",
            );
          else status("Couldn’t verify the change. Reload notes.");
        } catch {
          if (active()) {
            working = false;
            for (const el of bar.children) el.disabled = false;
            hint.textContent =
              "Couldn’t make the change. Cancel and check the latest notes.";
            if (cancel) await open(target);
          }
        }
      }
      const confirm = button(removing ? "Confirm delete" : "Save changes", () =>
        finish(false),
      );
      if (removing) confirm.className = "deleteNote";
      const cancel = button("Cancel", () => finish(true));
      (removing ? cancel : field).focus();
      bar.scrollIntoView({ block: "nearest" });
    }
    button("Edit", () => begin(false));
    button("Delete", () => begin(true)).className = "deleteNote";
    if (entry.status === "paused")
      action("Resume transfer", { action: "queueCustomerNote", queued: true });
    function action(text, message) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.onclick = async () => {
        if (!active() || editing || pending.has(target.key)) return;
        for (const button of bar.children) button.disabled = true;
        status("Updating note…");
        try {
          const result = await send({
            ...message,
            id: target.id,
            key: entry.key,
            revision: entry.revision,
          });
          if (
            result?.customerId !== target.id ||
            result.saved?.key !== entry.key
          )
            throw Error();
          if (active()) await open(target);
        } catch {
          if (active()) status("Check the note status with Reload notes.");
        }
      };
      bar.append(b);
    }
    if (entry.status === "queued")
      action("Keep on device only", {
        action: "queueCustomerNote",
        queued: false,
      });
    if (entry.status === "local" && targets.length === 1)
      action("Queue for next ticket", {
        action: "queueCustomerNote",
        queued: true,
      });
    for (const t of targets.filter((t) => t.ticketId)) {
      action("Copy to #" + t.number + " · Off invoice", {
        action: "copyCustomerNote",
        number: t.number,
        ticketId: t.ticketId,
      });
    }
    item.append(bar);
  }
  function paint(entries) {
    visibleKeys = new Set(entries.map((n) => n.key));
    list.replaceChildren();
    for (const entry of entries) {
      const item = document.createElement("div"),
        stamp = document.createElement("time"),
        body = document.createElement("div");
      const at = Date.parse(entry.createdAt);
      stamp.textContent =
        (Number.isFinite(at) ? new Date(at).toLocaleString() : "") +
        (entry.invoice ? " · On invoice" : "");
      body.textContent = current.ticketId
        ? readableNote(entry.note)
        : entry.note;
      item.append(stamp, body);
      if (!current.ticketId) localActions(item, entry, stamp);
      list.append(item);
    }
    list.scrollTop = 0;
  }
  async function request(target, note) {
    const { id, number, ticketId } = target;
    const action = ticketId
      ? note === undefined
        ? "readTicketNotes"
        : "addTicketNote"
      : note === undefined
        ? "readCustomerNotes"
        : "addCustomerNote";
    const result = await send({
      action,
      id,
      ...(ticketId ? { number, ticketId } : {}),
      ...(note === undefined ? {} : { note }),
      ...(action === "addCustomerNote"
        ? { queued: $("queueNote").checked }
        : {}),
    });
    if (
      !result ||
      result.error ||
      result.customerId !== id ||
      result.number !== number ||
      result.ticketId !== ticketId
    )
      throw Error();
    return result;
  }
  function verified(entries, attempt) {
    return entries.find(
      (n) =>
        n.key &&
        !attempt.before.has(n.key) &&
        (!attempt.key || n.key === attempt.key) &&
        n.note === attempt.note &&
        (!attempt.ticket || n.invoice === false),
    );
  }
  async function open(target) {
    editing = false;
    const run = ++generation;
    current = target;
    ready = false;
    input.value = drafts.get(target.key) || "";
    $("queueRow").hidden = !!target.ticketId;
    $("queueNote").checked =
      queueChoices.get(target.key) ?? !!target.queueDefault;
    list.replaceChildren();
    $("noteScope").textContent = target.ticketId
      ? "Internal MyRepairApp note · Excluded from invoices"
      : target.local
        ? "Saved locally. Queued notes copy to the first new repair after sync and stay off the invoice."
        : "Keep the original on this device. Copies are internal MyRepairApp notes.";
    save.textContent = target.ticketId
      ? "Add to ticket #" + target.number
      : "Save customer note";
    status("Loading notes…");
    controls();
    if (pending.has(target.key)) await pending.get(target.key);
    if (run !== generation) return;
    input.value = drafts.get(target.key) || "";
    try {
      const result = await request(target);
      if (run !== generation) return;
      const notes = result.notes.sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      );
      paint(notes);
      ready = true;
      const attempt = uncertain.get(target.key);
      if (attempt) {
        uncertain.delete(target.key);
        if (verified(notes, attempt) && input.value.trim() === attempt.note) {
          drafts.delete(target.key);
          input.value = "";
        }
        status("Check the latest notes before adding another.");
      } else
        status(
          result.more
            ? "Showing recent notes only."
            : notes.length
              ? ""
              : "No notes yet.",
        );
      return notes;
    } catch {
      if (run === generation)
        status(
          target.local
            ? "Couldn’t read local notes. Check your backup folder and reload."
            : "Couldn’t read notes. Check Settings → Connection and reload.",
        );
    } finally {
      if (run === generation) controls();
    }
  }
  $("queueNote").onchange = () => {
    if (current && !current.ticketId)
      queueChoices.set(current.key, $("queueNote").checked);
  };
  input.oninput = () => {
    if (!current) return;
    if (input.value) drafts.set(current.key, input.value);
    else drafts.delete(current.key);
    controls();
  };
  menu.onchange = () => open(targets.find((t) => t.key === menu.value));
  retry.onclick = () => current && open(current);
  save.onclick = async () => {
    if (!current || save.disabled || pending.has(current.key)) return;
    const target = current,
      run = generation,
      note = input.value.trim();
    drafts.set(target.key, input.value);
    status("Saving…");
    const attempt = { note, ticket: !!target.ticketId, before: visibleKeys };
    const task = (async () => {
      try {
        const result = await request(target, note);
        if (result.saved?.key) attempt.key = result.saved.key;
      } catch {
        // A lost write response can still mean success. Only retry reads.
      }
      try {
        if (run === generation) status("Verifying saved note…");
        let entries, found;
        for (let i = 0; i < (target.ticketId ? 3 : 1); i++) {
          if (i) await new Promise((resolve) => setTimeout(resolve, 400 * i));
          const result = await request(target);
          entries = result.notes.sort(
            (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
          );
          found = verified(entries, attempt);
          if (found) break;
        }
        if (run === generation) paint(entries);
        if (!found) throw Error();
        drafts.delete(target.key);
        queueChoices.delete(target.key);
        if (run !== generation) return;
        input.value = "";
        success(
          target.ticketId
            ? "Verified on #" + target.number + " · Off invoice"
            : found.status === "queued"
              ? target.local
                ? "Verified · Waiting for sync and a new ticket."
                : "Verified · Waiting for the next repair ticket."
              : "Verified on this device.",
        );
      } catch {
        uncertain.set(target.key, attempt);
        if (run === generation)
          status("Save not confirmed. Reload notes before trying again.");
      }
    })();
    pending.set(target.key, task);
    controls();
    await task;
    pending.delete(target.key);
    controls();
  };
  const show = (customer, tickets) => {
    if (!customer) {
      generation++;
      current = null;
      signature = "";
      ready = false;
      $("notes").hidden = true;
      list.replaceChildren();
      menu.replaceChildren();
      input.value = "";
      status("");
      controls();
      return;
    }
    if (tickets === null && current?.id === customer.id) return;
    const id = customer.id;
    const choices = (tickets ?? [])
      .filter((t) => t.ticketId)
      .map(({ number, ticketId }) => ({
        id,
        number,
        ticketId,
        key: JSON.stringify([id, ticketId]),
        label: "Ticket #" + number + " · MyRepairApp",
      }));
    const local = {
      id,
      key: JSON.stringify([id]),
      local: !!customer.local,
      label: customer.local ? "Local customer" : "Customer · This device",
      queueDefault: tickets?.length === 0,
    };
    const next = [...choices, local];
    const sig = JSON.stringify(next);
    if (sig === signature) return;
    signature = sig;
    const prior = next.find((t) => t.key === current?.key);
    targets = next;
    menu.replaceChildren();
    for (const t of targets) {
      const option = document.createElement("option");
      option.value = t.key;
      option.textContent = t.label;
      menu.append(option);
    }
    const selected =
      prior ??
      (current?.id !== id && tickets?.length === 1 && choices.length === 1
        ? choices[0]
        : local);
    menu.value = selected.key;
    $("notes").hidden = false;
    if (!prior || (!prior.ticketId && !editing)) open(selected);
    if (tickets?.length > choices.length)
      $("noteScope").textContent += " Some tickets have no usable ID.";
  };
  show.hasPending = (id) => {
    const key = JSON.stringify([id]);
    return (
      !!drafts.get(key)?.trim() ||
      pending.has(key) ||
      uncertain.has(key) ||
      (current?.id === id && editing)
    );
  };
  return show;
}
