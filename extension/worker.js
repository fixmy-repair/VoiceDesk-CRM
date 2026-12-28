import { installDirect } from "./direct.mjs";
installDirect();
import { installSchedule } from "./background.mjs";
installSchedule();
const voice = (url) => url?.startsWith("https://voice.google.com/");
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (
    message?.type !== "voice-click" ||
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !voice(sender.url) ||
    !sender.tab?.active
  )
    return;
  // Call synchronously while Chrome still recognizes the user's gesture.
  chrome.sidePanel.open({ windowId: sender.tab.windowId }).then(
    () => reply(true),
    () => reply(false),
  );
  return true;
});
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== "launch-voice" || !tab) return;
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  if (!voice(tab.url))
    chrome.tabs.create({
      windowId: tab.windowId,
      url: "https://voice.google.com/",
    });
});
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (
    msg?.type !== "board-ready" ||
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !sender.tab?.id ||
    !/^https:\/\/(www\.)?myrepairapp\.com\/checkins\/board\/?([?#]|$)/.test(
      sender.url,
    )
  )
    return;
  const id = "repair:" + sender.tab.id;
  navigator.locks
    .request(id, async () => {
      const pending = (await chrome.storage.session.get(id))[id];
      if (pending) await chrome.storage.session.remove(id);
      reply(pending?.expires > Date.now() ? pending.number : null);
    })
    .catch(() => reply(null));
  return true;
});
chrome.tabs.onRemoved.addListener((tabId) =>
  chrome.storage.session.remove("repair:" + tabId),
);
import { installLabels } from "./overlay.mjs";
installLabels();
