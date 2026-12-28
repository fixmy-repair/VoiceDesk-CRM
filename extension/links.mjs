// The board uses dialogs. Limit each navigation request to a single new tab.
export const boardURL = "https://www.myrepairapp.com/checkins/board";
export async function openTicket(ticket) {
  const number = String(ticket.number);
  if (!/^\d{1,20}$/.test(number)) throw Error("Invalid ticket number.");
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  const id = "repair:" + tab.id;
  try {
    await chrome.storage.session.set({
      [id]: { number, expires: Date.now() + 90000 },
    });
    await chrome.tabs.update(tab.id, { url: boardURL, active: true });
  } catch (e) {
    await chrome.storage.session.remove(id);
    throw e;
  }
}
export function configureLinks($) {
  return (ticket) =>
    openTicket(ticket).catch(() => {
      $("repairNote").textContent =
        "Could not open ticket #" +
        ticket.number +
        ". Check Chrome permissions.";
    });
}
