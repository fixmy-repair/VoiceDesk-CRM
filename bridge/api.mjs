import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";
import * as api from "../extension/api.mjs";
export {
  project,
  safeError,
  repairSummary,
  previousRepair,
} from "../extension/api.mjs";
function authenticated(request) {
  const file = join(homedir(), "Dev/sites/fixmy.repair/.env.production.local");
  const token =
    process.env.POS_API_KEY || parseEnv(readFileSync(file, "utf8")).POS_API_KEY;
  if (!token) throw Error("configuration");
  return (url, options) =>
    request(url, {
      ...options,
      headers: { ...options.headers, "X-Api-Key": token },
    });
}
export const customers = (request = fetch) =>
  api.customers(authenticated(request));
export const openRepairs = (message, request = fetch) =>
  api.openRepairs(message, authenticated(request));
export const hasHistory = (message, request = fetch) =>
  api.hasHistory(message, authenticated(request));
export const interveningRepair = (message, request = fetch) =>
  api.interveningRepair(message, authenticated(request));
export const ticketNotes = (message, request = fetch) =>
  api.ticketNotes(message, authenticated(request));
