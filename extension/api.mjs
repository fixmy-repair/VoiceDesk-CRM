import { customerValidation } from "./customer-fields.mjs";
export function customers(request) {
  return api("customers", request);
}
export function createCustomer(request, customer) {
  return api("customers", request, customer);
}
async function api(path, request, note) {
  const response = await request("https://www.myrepairapp.com/api/v2/" + path, {
    method: note === undefined ? "GET" : "POST",
    ...(note === undefined
      ? {}
      : {
          body: JSON.stringify(
            path === "customers" ? note : { note, displayOnInvoice: false },
          ),
        }),
    headers: {
      ...(note === undefined ? {} : { "Content-Type": "application/json" }),
      Accept: "application/json",
    },
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) {
    const error = Error("HTTP " + response.status);
    if (
      path === "customers" &&
      note !== undefined &&
      [400, 422].includes(response.status)
    ) {
      let body;
      try {
        body = await response.json();
      } catch {}
      error.validation = customerValidation(body, error);
    }
    throw error;
  }
  return response.json();
}
import { normalize } from "./model.mjs";
const text = (v) => (typeof v === "string" ? v.trim() : "");
export function project(data) {
  const body = data?.data ?? data;
  const list = Array.isArray(body)
    ? body
    : (body?.customers ?? body?.items ?? body?.results);
  if (!Array.isArray(list) || data?.success === false) throw Error("format");
  for (const meta of [
    data,
    body,
    data?.pagination,
    body?.pagination,
    data?.meta,
  ]) {
    if (
      meta?.hasMore ||
      meta?.nextPage ||
      meta?.nextCursor ||
      meta?.totalPages > 1 ||
      meta?.totalCount > list.length ||
      meta?.total > list.length
    )
      throw Error("partial");
  }
  const records = [];
  for (const c of list) {
    const id = c?.id;
    if (!(
      (typeof id === "string" && id.trim() && id.length <= 128) ||
      Number.isSafeInteger(id)
    ))
      throw Error("format");
    const phone = normalize(c.primaryPhone),
      other = normalize(c.contactPhone);
    if (!phone && !other) continue;
    const name =
      [text(c.firstName), text(c.lastName)].filter(Boolean).join(" ") ||
      text(c.company) ||
      "Unnamed customer";
    const record = {
      id: "mra:" + String(id).trim(),
      name: name.slice(0, 100),
      phone: phone || other,
    };
    if (phone && other && phone !== other) record.alternate = other;
    records.push(record);
  }
  return { records, skipped: list.length - records.length };
}
export function safeError(e) {
  if (e.validation && /^HTTP (400|422)$/.test(e.message))
    return (
      "MyRepairApp rejected the customer (" + e.message + ").\n" + e.validation
    );
  if (e.message === "HTTP 400")
    return "MyRepairApp rejected the request (HTTP 400). Check the submitted information.";
  if (e.message === "phoneMismatch")
    return "Use the same phone number as the local contact. Only the formatting can change.";
  if (e.message === "invalidDetails")
    return "Review the customer details and preferred contact methods.";
  if (e.message === "uncertainLead")
    return "Creation unverified. Check MyRepairApp before continuing. If needed, create the customer there, then sync again to link.";
  if (e.message === "sharedLead")
    return "Multiple MyRepairApp customers share this number. Resolve the duplicate before syncing.";
  if (e.message === "changedLead")
    return "Customer or tags changed. Close this window and review again.";
  if (e.message === "invalidLead") return "Enter both first and last names.";
  if (e.message === "locked")
    return "Unlock MyRepairApp in Settings → Connection.";
  if (e.message === "unlock") return "Could not unlock. Check the passphrase.";
  if (e.message === "passphrase")
    return "Enter a passphrase of at least 12 characters.";
  if (/^HTTP \d{3}$/.test(e.message))
    return (
      "MyRepairApp returned " + e.message + ". Check API access and try again."
    );
  if (e.message === "partial")
    return "MyRepairApp returned incomplete results. Try again.";
  if (e.message === "format") return "Unexpected MyRepairApp response.";
  if (e.message === "configuration" || ["ENOENT", "EACCES"].includes(e.code))
    return "Enter your MyRepairApp API key in Settings → Connection.";
  return "Could not reach MyRepairApp. Check the connection and retry.";
}

const identifier = (value) =>
  Number.isSafeInteger(value) ? String(value) : text(value);
function ticketList(data) {
  const body = data?.data ?? data;
  const list = Array.isArray(body)
    ? body
    : (body?.tickets ?? body?.checkinTickets ?? body?.results);
  if (!Array.isArray(list) || data?.success === false) throw Error("format");
  for (const meta of [
    data,
    body,
    data?.pagination,
    body?.pagination,
    data?.meta,
  ]) {
    if (
      meta?.hasMore ||
      meta?.nextPage ||
      meta?.nextCursor ||
      meta?.totalPages > 1 ||
      meta?.totalCount > list.length ||
      meta?.total > list.length
    )
      throw Error("partial");
  }
  return list;
}
function ownerId(t) {
  const owner = identifier(t.customerId),
    nested = identifier(t.customer?.id);
  if (!(owner || nested) || (owner && nested && owner !== nested))
    throw Error("format");
  return owner || nested;
}
const statusKey = (v) =>
  text(v)
    .toLowerCase()
    .replace(/[^a-z]/g, "");
function excluded(t) {
  return (
    t.isReturn === true ||
    t.isCancelled === true ||
    t.isCanceled === true ||
    t.isVoided === true ||
    t.isDeleted === true ||
    t.cancelledAt ||
    t.canceledAt ||
    t.voidedAt ||
    t.deletedAt ||
    /^(cancelled|canceled|void|voided|deleted|refunded|returned|declined|unrepairable|norepair|beyondeconomicalrepair)$/.test(
      statusKey(t.status),
    )
  );
}
export function previousRepair(data, id) {
  const list = ticketList(data);
  for (const t of list) {
    if (!t || typeof t !== "object") throw Error("format");
    if (
      text(t.type).toLowerCase() !== "repair" ||
      excluded(t) ||
      t.active === false ||
      ownerId(t) !== id
    )
      continue;
    const date =
      typeof t.closedAt === "number" ? t.closedAt : Date.parse(t.closedAt);
    if (!Number.isFinite(date) || date <= 0 || date > Date.now()) continue;
    if (
      ![
        "closed",
        "complete",
        "completed",
        "repaired",
        "pickedup",
        "collected",
        "delivered",
      ].includes(statusKey(t.status))
    )
      continue;
    const devices = Array.isArray(t.checkinDevices) ? t.checkinDevices : [];
    if (
      devices.length &&
      devices.every((d) => !d || excluded(d) || d.active === false)
    )
      continue;
    return true;
  }
  return false;
}
export function repairSummary(data, id) {
  const list = ticketList(data);
  const found = new Map();
  for (const t of list) {
    if (!t || typeof t !== "object") throw Error("format");
    if (text(t.type).toLowerCase() !== "repair") continue;
    if (
      t.closedAt != null ||
      t.active === false ||
      t.closed === true ||
      /^(closed|cancelled|canceled|void|voided|deleted)$/i.test(text(t.status))
    )
      continue;
    if (excluded(t) || ownerId(t) !== id) continue;
    if (t.active !== true || t.closedAt !== null) throw Error("format");
    const number = identifier(t.ticketNumber ?? t.number);
    if (!/^\d{1,20}$/.test(number)) throw Error("format");
    const devices = Array.isArray(t.checkinDevices) ? t.checkinDevices : [];
    const createdAt =
      typeof t.createdAt === "number" ? t.createdAt : Date.parse(t.createdAt);
    found.set(number, {
      ...(Number.isFinite(createdAt) && createdAt > 0 ? { createdAt } : {}),
      number,
      ...(identifier(t.id) ? { ticketId: identifier(t.id) } : {}),
      status: text(t.status).slice(0, 80) || "Status unavailable",
      waiting: t.waitingForPart === true,
      ...(t.isWarranty === true ? { warranty: true } : {}),
      devices: devices
        .filter((d) => d && d.active !== false && !excluded(d))
        .map((d) => ({
          name: (
            text(d.item) ||
            text(d.model) ||
            text(d.deviceType) ||
            "Device"
          ).slice(0, 100),
          status: text(d.status).slice(0, 80),
        })),
    });
  }
  return [...found.values()].sort((a, b) =>
    b.number.localeCompare(a.number, "en", { numeric: true }),
  );
}
async function search({ id, phone }, closed, request) {
  if (
    typeof id !== "string" ||
    !/^mra:[^\x00-\x1f]{1,128}$/.test(id) ||
    !phone ||
    normalize(phone) !== phone
  )
    throw Error("format");
  // Use the synced POS phone to search, never the Voice URL. Verify ownership separately.
  const query = phone.startsWith("+1") ? phone.slice(2) : phone.slice(1);
  const params = new URLSearchParams({
    query,
    closed: String(Boolean(closed)),
  });
  const data = await api("checkin-ticket?" + params, request);
  if (closed === "dates")
    return ticketList(data)
      .filter(
        (t) =>
          text(t.type).toLowerCase() === "repair" && ownerId(t) === id.slice(4),
      )
      .map((t) =>
        typeof t.createdAt === "number" ? t.createdAt : Date.parse(t.createdAt),
      );
  return closed
    ? previousRepair(data, id.slice(4))
    : repairSummary(data, id.slice(4));
}

export const openRepairs = (message, request) =>
  search(message, false, request);
export const hasHistory = (message, request) => search(message, true, request);

// Prevent a missed, already-closed repair from routing an old note to a later visit.
export const interveningRepair = (row, request) =>
  search(row, "dates", request);

function projectNote(entry, ticketId) {
  if (
    identifier(entry?.checkinTicketId) !== ticketId ||
    typeof entry.note !== "string"
  )
    throw Error("format");
  return {
    key: identifier(entry.id),
    note: entry.note,
    createdAt: text(entry.createdAt),
    invoice: entry.displayOnInvoice === true,
  };
}
export async function ticketNotes(message, request) {
  const { id, number, ticketId, action, note } = message;
  if (
    !["readTicketNotes", "addTicketNote"].includes(action) ||
    typeof id !== "string" ||
    !/^mra:[^\x00-\x1f]{1,128}$/.test(id) ||
    typeof number !== "string" ||
    !/^\d{1,20}$/.test(number) ||
    typeof ticketId !== "string" ||
    !/^[-a-zA-Z0-9_]{1,128}$/.test(ticketId)
  )
    throw Error("format");
  const add = action === "addTicketNote";
  if (add && (typeof note !== "string" || !note.trim() || note.length > 4000))
    throw Error("format");
  const data = await api(
    "checkin-ticket?query=" + number + "&closed=false",
    request,
  );
  const matches = ticketList(data).filter(
    (t) =>
      identifier(t?.id) === ticketId &&
      identifier(t.ticketNumber ?? t.number) === number,
  );
  if (matches.length !== 1 || repairSummary(matches, id.slice(4)).length !== 1)
    throw Error("format");
  const target = { customerId: id, ticketId, number };
  if (!add) {
    const raw = matches[0].checkinNotes;
    if (!Array.isArray(raw)) throw Error("format");
    const notes = raw.map((entry) => projectNote(entry, ticketId));
    if (new TextEncoder().encode(JSON.stringify(notes)).length > 950000)
      throw Error("partial");
    return { ...target, notes };
  }
  // A failure after dispatch can be ambiguous. Never retry POST automatically.
  try {
    const response = await api(
      "checkin-ticket/" + ticketId + "/note",
      request,
      note.trim(),
    );
    const saved = response?.data ?? response;
    if (
      response?.success === false ||
      !identifier(saved?.id) ||
      saved.displayOnInvoice !== false ||
      saved.note !== note.trim()
    )
      throw Error("format");
    return { ...target, saved: projectNote(saved, ticketId) };
  } catch {
    return { ...target, uncertain: true };
  }
}
