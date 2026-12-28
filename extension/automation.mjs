import { key } from "./tags.mjs";
import { withTags } from "./directory.mjs";

export const rules = [
  ["returning", "Returning Customer", "Previous closed repair", "#91dfca"],
  ["opened", "Open Repair", "Any open repair", "#c7dafc"],
  ["diagnosis", "Diagnostics", "Diagnosis", "#c6d3e3"],
  ["repair", "In Repair", "In repair", "#86cfff"],
  ["approval", "Awaiting Approval", "Waiting for approval", "#c7afff"],
  ["parts", "Waiting for Parts", "Waiting for parts", "#ffd198"],
  ["order", "Order Parts", "Needs parts ordered", "#ffad50"],
  ["ordered", "Parts Ordered", "Parts ordered", "#94c9ff"],
  ["pickup", "Ready for Pickup", "Ready for pickup", "#89e698"],
  ["payment", "Awaiting Payment", "Waiting for payment", "#ffa5ad"],
  ["customer", "Waiting on Customer", "Waiting on customer", "#f6c8ed"],
  ["warranty", "Warranty", "Warranty repair", "#b5b4ff"],
  ["estimate", "Estimate Sent", "Estimate sent", "#92dce9"],
  ["follow", "Follow Up", "Follow-up required", "#ffdc69"],
];
const statuses = new Map();
for (const [rule, names] of Object.entries({
  diagnosis: [
    "diagnosis",
    "indiagnosis",
    "diagnostics",
    "diagnosing",
    "waitingfordiagnosis",
    "pendingdiagnosis",
  ],
  repair: ["repair", "inrepair", "repairing", "underrepair"],
  approval: [
    "awaitingapproval",
    "pendingapproval",
    "waitingforapproval",
    "awaitingcustomerapproval",
    "waitingforcustomerapproval",
  ],
  parts: ["waitingforparts", "waitingforpart", "awaitingparts", "awaitingpart"],
  order: ["orderparts", "needtoorderparts", "partsneeded", "needsparts"],
  ordered: ["partsordered", "partordered"],
  pickup: ["readyforpickup", "readyforcollection"],
  payment: ["awaitingpayment", "pendingpayment", "waitingforpayment"],
  customer: [
    "waitingoncustomer",
    "waitingforcustomer",
    "awaitingcustomer",
    "awaitingcustomerresponse",
  ],
  warranty: ["warranty", "warrantyrepair"],
  estimate: ["estimatesent", "quotesent"],
  follow: ["followup", "needsfollowup", "followuprequired"],
}))
  for (const name of names) statuses.set(name, rule);
const normalize = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
export function signals(tickets, returning, prior = []) {
  const result = new Set();
  if (
    returning === true ||
    (typeof returning !== "boolean" && prior.includes("returning"))
  )
    result.add("returning");
  for (const t of tickets) {
    result.add("opened");
    if (t.warranty) result.add("warranty");
    const main = normalize(t.status);
    const stages = new Set(
      t.devices.map((d) => statuses.get(normalize(d.status))).filter(Boolean),
    );
    const overall = statuses.get(main);
    // A specific ticket stage takes precedence over an older device status.
    if (overall) result.add(overall);
    else for (const stage of stages) result.add(stage);
    if (
      t.waiting &&
      overall !== "pickup" &&
      !(stages.size === 1 && stages.has("pickup") && !overall)
    )
      result.add("parts");
  }
  return [...result];
}
export function upgrade(state) {
  if (state.rules) return state;
  const tags = [...state.tags],
    bindings = [];
  for (const [rule, name, , color] of rules) {
    const id = key(name);
    if (!tags.some((t) => key(t.name) === id)) tags.push({ name, color });
    bindings.push([id, rule]);
  }
  return { ...state, tags, rules: bindings };
}
export function bind(rules, original, name, rule) {
  const bindings = new Map(rules);
  if (original) bindings.delete(original);
  if (name && rule) bindings.set(key(name), rule);
  return [...bindings];
}
export function labeled(contacts, state, facts) {
  const labels = state.tags.map((t) => [key(t.name), t.name]);
  const bindings = new Map(state.rules);
  return withTags(
    [
      ...contacts,
      ...(state.locals ?? []).map(({ id, name, phone, email }) => ({
        id,
        name,
        phone,
        email,
        local: true,
        pos: false,
      })),
    ],
    state,
  ).map((row) => {
    const values = facts[row.id]?.signals ?? [];
    const auto = labels
      .filter(([id]) => values.includes(bindings.get(id)))
      .map(([, name]) => name);
    const manual = row.tags;
    const tags = [
      ...new Map(
        [...auto, ...manual].map((name) => [key(name), name]),
      ).values(),
    ];
    return { ...row, manual, auto, tags };
  });
}

// A manual label can suppress a lookup without inventing verified repair history.
export function returningIds(facts, state = {}) {
  const known = new Set(
    Object.keys(facts).filter((id) => facts[id].signals.includes("returning")),
  );
  const names = new Set([
    "returning customer",
    ...(state.rules ?? [])
      .filter(([, rule]) => rule === "returning")
      .map(([name]) => name),
  ]);
  for (const row of state.assignments ?? [])
    if (row.tags?.some((name) => names.has(key(name)))) known.add(row.id);
  return known;
}
