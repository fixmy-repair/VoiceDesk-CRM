export async function syncBackup(storage, send, status) {
  const { labelsV8, backupVersion, unconfirmedDefaults } = await storage.get([
    "labelsV8",
    "backupVersion",
    "unconfirmedDefaults",
  ]);
  try {
    let result;
    if (unconfirmedDefaults === labelsV8.version) {
      const response = await send({ action: "readTags" });
      if (!response || !("backup" in response)) throw Error();
      if (response.backup) {
        const { state, at } = response.backup;
        await storage.set({
          labelsV8: state,
          backupVersion: state.version,
          unconfirmedDefaults: null,
        });
        status(
          "Restored tags from the selected folder · " +
            new Date(at).toLocaleString(),
        );
        return state;
      }
    }
    result = await send({
      action: "saveTags",
      state: labelsV8,
      expected: backupVersion,
    });
    if (result?.conflict) {
      status(
        "A different tag backup exists in the selected folder. Both copies have been kept. Automatic backup paused.",
      );
      return labelsV8;
    }
    if (result?.saved !== labelsV8.version) throw Error();
    await storage.set({
      backupVersion: labelsV8.version,
      unconfirmedDefaults: null,
    });
    status(
      "Backed up in the selected folder · " +
        new Date(result.at).toLocaleString(),
    );
  } catch {
    status(
      "Backup unavailable. Reconnect your folder before uninstalling.",
      true,
    );
  }
  return labelsV8;
}
