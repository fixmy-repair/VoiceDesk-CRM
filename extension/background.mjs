import { runDirectBatch } from "./direct.mjs";
import { returningIds } from "./automation.mjs";
const minute = 60000;
const alarm = "fixmy-open-repairs";
export function mergeChecks(current, updates) {
  const next = { ...current };
  for (const row of updates) {
    if (
      !row.id?.startsWith("mra:") ||
      !Number.isFinite(row.at) ||
      !Array.isArray(row.signals)
    )
      throw Error("Invalid repair response.");
    const prior = next[row.id];
    if (prior?.at > row.at) continue;
    const stages = row.openFailed ? (prior?.signals ?? []) : row.signals;
    const signals = [
      ...new Set(stages.filter((value) => value !== "returning")),
    ];
    if (
      row.returning === true ||
      (typeof row.returning !== "boolean" &&
        prior?.signals.includes("returning"))
    )
      signals.push("returning");
    if (signals.length || prior) next[row.id] = { at: row.at, signals };
  }
  return next;
}
export async function runBatch(
  storage,
  request = runDirectBatch,
  now = Date.now,
  lock = (fn) => navigator.locks.request("fixmy-directory", fn),
) {
  const {
    backgroundEnabled = true,
    repairScan: old = {},
    repairTags = {},
    labelsV8,
  } = await storage.get([
    "backgroundEnabled",
    "repairScan",
    "repairTags",
    "labelsV8",
  ]);
  if (!backgroundEnabled || now() < (old.nextAt || 0)) return;
  const start = now();
  const priority = Object.keys(repairTags)
    .filter((id) => repairTags[id].signals.includes("opened"))
    .sort((a, b) => repairTags[a].at - repairTags[b].at)
    .slice(0, 6);
  const running = {
    ...old,
    running: true,
    started: start,
    nextAt: start + minute,
  };
  await storage.set({ repairScan: running });
  try {
    const batch = await request({
      action: "openSweep",
      knownReturning: [...returningIds(repairTags, labelsV8)],
      after: old.after || "",
      priority,
    });
    await lock(async () => {
      const latest = await storage.get([
        "backgroundEnabled",
        "repairTags",
        "repairScan",
      ]);
      if (
        latest.backgroundEnabled === false ||
        latest.repairScan?.started !== start
      )
        return;
      const { updates, checked, total, skipped, after, failures, warning } =
        batch;
      if (
        !Array.isArray(updates) ||
        !Number.isInteger(total) ||
        !total ||
        !Number.isInteger(checked) ||
        checked > total ||
        checked < 0
      )
        throw Error("Invalid scan result.");
      const errorCount = (old.after ? old.errorCount || 0 : 0) + failures;
      const finished = checked === total;
      const scan = {
        running: false,
        checked,
        total,
        skipped,
        after,
        errorCount,
        warning: warning || "",
        started: start,
        updated: now(),
        completed: finished && !errorCount ? now() : old.completed || 0,
        nextAt: warning
          ? now() + 5 * minute
          : finished
            ? start + 5 * minute
            : start + minute - 2000,
      };
      const next = { repairScan: scan };
      if (updates.length)
        next.repairTags = mergeChecks(latest.repairTags || {}, updates);
      await storage.set(next);
    });
  } catch (e) {
    await storage.set({
      repairScan: {
        ...old,
        running: false,
        warning: e.message,
        nextAt: now() + 5 * minute,
      },
    });
  }
}
export function installSchedule() {
  const storage = chrome.storage.local;
  let active = false;
  const tick = async () => {
    if (active) return;
    active = true;
    try {
      await navigator.locks.request(
        "fixmy-scanning",
        { ifAvailable: true },
        async (token) => {
          if (token) await runBatch(storage);
        },
      );
    } finally {
      active = false;
    }
  };
  async function schedule() {
    const { backgroundEnabled = true } = await storage.get("backgroundEnabled");
    if (!backgroundEnabled) {
      await chrome.alarms.clear(alarm);
      return;
    }
    if (!(await chrome.alarms.get(alarm)))
      await chrome.alarms.create(alarm, { periodInMinutes: 1 });
    await tick();
  }
  chrome.runtime.onInstalled.addListener(schedule);
  chrome.runtime.onStartup.addListener(schedule);
  chrome.alarms.onAlarm.addListener((event) => {
    if (event.name === alarm) tick();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.backgroundEnabled) schedule();
  });
}
