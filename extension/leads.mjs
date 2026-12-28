import { extraFields, displayPhone, taxValue } from "./customer-fields.mjs";
import { normalize, match } from "./model.mjs";
import { key } from "./tags.mjs";
import { customers, project, createCustomer } from "./api.mjs";

export function validLead(row) {
  return (
    !!row &&
    typeof row.id === "string" &&
    /^local:[a-f0-9-]{36}$/.test(row.id) &&
    !!row.phone &&
    normalize(row.phone) === row.phone &&
    typeof row.name === "string" &&
    !!row.name.trim() &&
    row.name.length <= 100 &&
    typeof row.email === "string" &&
    row.email.length <= 254 &&
    (!row.email || /^[^\s@]+@[^\s@]+$/.test(row.email))
  );
}
export function linkLead(state, id, target) {
  if (!state.locals?.some((r) => r.id === id) || !target.startsWith("mra:"))
    throw Error("changed");
  const tags = new Map();
  const assignments = state.assignments.filter((row) => {
    if (row.id !== id && row.id !== target) return true;
    for (const tag of row.tags) tags.set(key(tag), tag);
    return false;
  });
  if (tags.size) assignments.push({ id: target, tags: [...tags.values()] });
  return {
    ...state,
    version: crypto.randomUUID(),
    // Commit the handoff with the identity change. A disconnected notes folder can catch up later.
    noteLinks: [
      ...(state.noteLinks ?? []),
      { source: id, target, linkedAt: Date.now() },
    ],
    locals: state.locals.filter((r) => r.id !== id),
    assignments,
  };
}
export async function syncLead(message, request, storage) {
  const { labelsV8: state } = await storage.get("labelsV8");
  const row = state?.locals?.find((r) => r.id === message.id);
  if (!validLead(row) || message.version !== state.version)
    throw Error("changedLead");
  const lookup = async () =>
    match(project(await customers(request)).records, row.phone);
  let found = await lookup();
  if (found === "duplicate") throw Error("sharedLead");
  const marker = "pendingCreate:" + row.id;
  if (message.action === "reviewLead") {
    if (!found && (await storage.get(marker))[marker])
      throw Error("uncertainLead");
    return { existing: found };
  }
  if (
    message.action !== "syncLead" ||
    (found?.id ?? null) !== message.existingId
  )
    throw Error("changedLead");
  if (!found) {
    if ((await storage.get(marker))[marker]) throw Error("uncertainLead");
    const firstName = message.firstName?.trim(),
      lastName = message.lastName?.trim();
    if (
      !firstName ||
      !lastName ||
      firstName.length > 100 ||
      lastName.length > 100
    )
      throw Error("invalidLead");
    const details = message.details ?? {};
    const primaryPhone = (
      details.primaryPhone ?? displayPhone(row.phone)
    ).trim();
    if (normalize(primaryPhone) !== row.phone) throw Error("phoneMismatch");
    const email = (details.email ?? row.email).trim();
    const methods = details.preferredContactMethods ?? [];
    const taxExempt = details.taxExempt ?? "No";
    if (
      (message.country && !/^[A-Z]{2}$/.test(message.country)) ||
      (email && !/^[^\s@]+@[^\s@]+$/.test(email)) ||
      !["No", "Yes"].includes(taxExempt) ||
      !Array.isArray(methods) ||
      methods.some((m) => m !== "phone" && !(m === "email" && email))
    )
      throw Error("invalidDetails");
    const payload = {
      firstName,
      lastName,
      primaryPhone,
      ...(email ? { email } : {}),
      preferredContactMethods: [...new Set(methods)],
      taxExempt: taxValue(taxExempt, details.taxFormat),
      country: message.country ?? "",
    };
    // The customer endpoint requires these keys even when the shop has no address on file.
    for (const field of extraFields) {
      const value = (details[field] ?? "").trim();
      if (field !== "netTerms" || value) payload[field] = value;
    }
    await storage.set({ [marker]: true });
    let response;
    try {
      response = await createCustomer(request, payload);
    } catch (e) {
      if (/^HTTP (400|401|403|422)$/.test(e.message)) {
        await storage.remove(marker);
        if (e.taxFormat === (details.taxFormat ?? "boolean"))
          delete e.taxFormat;
        throw e;
      }
      throw Error("uncertainLead");
    }
    // Once the POST succeeds, a failed verification read must never enable a second POST.
    try {
      const body = response?.data ?? response;
      const created = body?.customer ?? body;
      found = await lookup();
      if (
        !found ||
        found === "duplicate" ||
        !created?.id ||
        found.id !== "mra:" + created.id
      )
        throw Error("uncertainLead");
    } catch {
      throw Error("uncertainLead");
    }
  }
  const latest = (await storage.get("labelsV8")).labelsV8;
  if (state.version !== latest.version) throw Error("changedLead");
  const commit = () =>
    storage.set({ labelsV8: linkLead(latest, row.id, found.id) });
  if (globalThis.navigator?.locks)
    await navigator.locks.request("desk-notes", commit);
  else await commit();
  await storage.remove(marker);
  return { customer: found };
}
