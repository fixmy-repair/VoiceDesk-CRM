const bytes = new TextEncoder();
async function derive(passphrase, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    bytes.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function readKey(
  pref,
  session = globalThis.chrome?.storage.session,
) {
  const record = await pref("apiKey");
  if (!record || typeof record === "string") return record;
  const { deskUnlock } = await session.get("deskUnlock");
  if (!record.id || deskUnlock?.id !== record.id) throw Error("locked");
  return deskUnlock.key;
}
export async function vault(
  action,
  pref,
  passphrase,
  key,
  session = globalThis.chrome?.storage.session,
) {
  const record = await pref("apiKey");
  if (action === "connection") {
    if (!record || typeof record === "string") return { configured: !!record };
    return {
      configured: true,
      protected: true,
      locked: !(await readKey(pref, session).catch(() => null)),
    };
  }
  if (action === "forget" || action === "lock") {
    if (action === "forget") await pref("apiKey", null);
    await session?.remove("deskUnlock");
    return vault("connection", pref, undefined, undefined, session);
  }
  if (action === "unlock") {
    if (!record?.id) throw Error("configuration");
    let plain;
    try {
      const secret = await derive(passphrase, record.salt);
      plain = new TextDecoder().decode(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: record.iv },
          secret,
          record.cipher,
        ),
      );
    } catch {
      throw Error("unlock");
    }
    await session.set({ deskUnlock: { key: plain, id: record.id } });
  } else if (action === "protect" || passphrase || record?.id) {
    if (typeof passphrase !== "string" || passphrase.trim().length < 12)
      throw Error("passphrase");
    if (action === "protect") {
      if (typeof record !== "string") throw Error("configuration");
      key = record;
    }
    const salt = crypto.getRandomValues(new Uint8Array(16)),
      iv = crypto.getRandomValues(new Uint8Array(12)),
      id = crypto.randomUUID();
    const cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await derive(passphrase, salt),
      bytes.encode(key),
    );
    await pref("apiKey", { id, salt, iv, cipher, version: 1 });
    await session.set({ deskUnlock: { key, id } });
  } else await pref("apiKey", key);
  return vault("connection", pref, undefined, undefined, session);
}
