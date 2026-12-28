import { call } from "./client.mjs";
const readable = (s) =>
  s.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ");
export async function requestRepairs(
  customer,
  history = true,
  readOnly = false,
) {
  const response = await call({
    action: "tickets",
    id: customer.id,
    phone: customer.phone,
    history,
    ...(readOnly ? { readOnly: true } : {}),
  });
  if (response?.customerId !== customer.id || !Array.isArray(response.tickets))
    throw Error("Ticket response could not be verified.");
  return history
    ? response
    : { ...response, returning: null, historySkipped: true };
}
export function ticketPanel(
  $,
  load = requestRepairs,
  openTicket = () => {},
  onResult = async () => {},
  showNotes = () => {},
) {
  let active = "",
    generation = 0,
    customer = null,
    timer;
  const clear = () => {
    $("repairList").replaceChildren();
    $("repairNote").textContent = "";
  };
  function line(parent, tag, style, value) {
    const element = document.createElement(tag);
    element.className = style;
    element.textContent = value;
    parent.append(element);
    return element;
  }
  async function update() {
    if (!customer) return;
    const request = ++generation;
    clearTimeout(timer);
    $("refreshRepairs").disabled = true;
    clear();
    $("repairLoading").hidden = false;
    try {
      const started = Date.now();
      const response = await load(customer);
      const tickets = response.tickets;
      if (request !== generation) return;
      let warning = response.noteWarning
        ? " Check customer note transfers."
        : "";
      try {
        await onResult(customer.id, response, started);
      } catch {
        warning = " Could not store automatic tags.";
      }
      if (!response.historySkipped && typeof response.returning !== "boolean")
        warning +=
          " History unavailable. Previous history tag kept if present.";
      if (request !== generation) return;
      showNotes(customer, tickets);
      for (const ticket of tickets) {
        const box = line($("repairList"), "div", "repair", "");
        const head = line(box, "div", "repairHead", "");
        const link = line(
          head,
          "button",
          "ticketNumber",
          "#" + ticket.number + " ↗",
        );
        link.title = "Open in MyRepairApp";
        link.onclick = () => openTicket(ticket);
        line(head, "span", "ticketStatus", readable(ticket.status));
        for (const d of ticket.devices) {
          const device = line(box, "div", "repairDevice", "");
          line(device, "span", "deviceName", d.name);
          if (d.status) line(device, "b", "deviceStatus", readable(d.status));
        }
        if (ticket.waiting) line(box, "p", "waiting", "Waiting for parts");
      }
      const time = new Date().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      });
      $("repairNote").textContent =
        (tickets.length ? "" : "No open repairs found. ") +
        ("Checked " + time) +
        warning;
    } catch (e) {
      if (request === generation) {
        clear();
        showNotes(customer, null);
        $("repairNote").textContent = "Couldn’t load repairs. " + e.message;
      }
    } finally {
      if (request === generation) {
        $("refreshRepairs").disabled = false;
        $("repairLoading").hidden = true;
      }
    }
  }
  $("refreshRepairs").onclick = update;
  return function select(row, visible) {
    const next =
      visible && row?.pos && !row.missing
        ? JSON.stringify([row.id, row.phone])
        : "";
    $("repairs").hidden = !next;
    if (next === active) return;
    active = next;
    showNotes(null);
    generation++;
    clearTimeout(timer);
    clear();
    customer = next ? row : null;

    if (!next) {
      $("repairLoading").hidden = true;
      return;
    }
    $("refreshRepairs").disabled = true;
    $("repairLoading").hidden = false;

    timer = setTimeout(update, 250);
  };
}
