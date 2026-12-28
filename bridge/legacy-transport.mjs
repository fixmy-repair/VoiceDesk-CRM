export function receive(port) {
  return new Promise((resolve, reject) => {
    const contacts = [];
    const timer = setTimeout(() => finish("MyRepairApp timed out."), 50000);
    let done = false;
    function finish(error, info) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      port.disconnect();
      if (error) reject(Error(error));
      else resolve({ contacts, skipped: info.skipped });
    }
    port.onDisconnect.addListener(() => {
      void globalThis.chrome?.runtime?.lastError;
      finish(
        "Bridge unavailable. Run the Mac installer with this extension ID.",
      );
    });
    port.onMessage.addListener((message) => {
      if (message?.error) return finish(message.error);
      if (Array.isArray(message?.batch)) {
        contacts.push(...message.batch);
        return;
      }
      if (message?.total !== contacts.length)
        return finish("Incomplete directory. Retry sync.");
      finish(null, message);
    });
    port.postMessage({ action: "customers" });
  });
}
