// Structured cloning preserves a user-selected directory handle across worker restarts.
// These values never enter the JSON backups or chrome.storage.sync.
export async function preference(name, ...update) {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open("VoiceDesk-private", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("preferences");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        "preferences",
        update.length ? "readwrite" : "readonly",
      );
      const store = tx.objectStore("preferences");
      const r = !update.length
        ? store.get(name)
        : update[0] == null
          ? store.delete(name)
          : store.put(update[0], name);
      tx.oncomplete = () => resolve(r.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
