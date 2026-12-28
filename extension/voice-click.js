// One trusted gesture per top-level page. No event targets or page content collected.
function openOnClick(event) {
  if (!event.isTrusted) return;
  window.removeEventListener("click", openOnClick, true);
  chrome.runtime.sendMessage({ type: "voice-click" }).catch(() => {});
}
window.addEventListener("click", openOnClick, { capture: true, passive: true });
