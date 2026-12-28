// Only extension pages use this channel. The worker rejects content script senders.
export async function call(message) {
  const response = await chrome.runtime.sendMessage({
    type: "voiceDesk",
    message,
  });
  if (!response || response.error)
    throw Object.assign(
      Error(
        response?.error ||
          "Connection unavailable. Check Settings → Connection.",
      ),
      response?.taxFormat ? { taxFormat: response.taxFormat } : {},
    );
  return response;
}
