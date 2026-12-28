import { customers, openRepairs, hasHistory } from "./api.mjs";
import { sweep as scan } from "../extension/sweep.mjs";
export { plan } from "../extension/sweep.mjs";
export const sweep = (message, options = {}) =>
  scan(message, {
    read: customers,
    lookup: openRepairs,
    history: hasHistory,
    ...options,
  });
