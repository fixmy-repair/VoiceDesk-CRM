// A single confirmation at a time. Validation and recovery messages stay inline.
export function createToast($, clock = globalThis) {
  const box = $("toast"),
    message = $("toastMessage"),
    close = $("dismissToast");
  let timer,
    hover = false,
    focused = false;
  function dismiss() {
    clock.clearTimeout(timer);
    box.hidden = true;
    message.textContent = "";
    hover = focused = false;
  }
  function schedule() {
    clock.clearTimeout(timer);
    if (!box.hidden && !hover && !focused)
      timer = clock.setTimeout(dismiss, 4000);
  }
  box.onmouseenter = () => {
    hover = true;
    schedule();
  };
  box.onmouseleave = () => {
    hover = false;
    schedule();
  };
  close.onfocus = () => {
    focused = true;
    schedule();
  };
  close.onblur = () => {
    focused = false;
    schedule();
  };
  close.onclick = dismiss;
  close.onkeydown = (e) => {
    if (e.key === "Escape") dismiss();
  };
  return (text) => {
    box.hidden = false;
    message.textContent = text;
    schedule();
  };
}
