// Only recognized customer fields and validation rules may leave the worker.
export const extraFields = [
  "company",
  "billingAgent",
  "netTerms",
  "street1",
  "street2",
  "city",
  "state",
  "postalCode",
];
const fields = {
  firstName: "First name",
  lastName: "Last name",
  primaryPhone: "Phone",
  contactPhone: "Contact phone",
  email: "Email",
  country: "Country",
  company: "Company",
  billingAgent: "Billing agent",
  netTerms: "Payment terms",
  street1: "Street address",
  street2: "Address line 2",
  city: "City",
  state: "State",
  postalCode: "Postal code",
  preferredContactMethods: "Preferred contact methods",
  taxExempt: "Tax exemption",
  storeCredit: "Store credit",
};
export function displayPhone(phone) {
  return phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");
}
function fieldName(path) {
  const compact = String(path)
    .replace(/\[\d+\]$/, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
  if (compact.endsWith("zipcode")) return "postalCode";
  return Object.keys(fields).find((k) => compact.endsWith(k.toLowerCase()));
}
function reason(text) {
  if (/already|duplicate|in use|unique/i.test(text)) return "already in use";
  const size = text.match(
    /(at least|exactly|at most|maximum of|minimum of|must have|must be|contain)\s+(\d{1,3})\s+(digits?|characters?|items?)/i,
  );
  if (size) return size[0].toLowerCase();
  if (/required|missing|empty|blank|undefined|nonempty|at least 1/i.test(text))
    return "required";
  if (/enum|allowed|one of|expected value/i.test(text))
    return "choose an accepted value";
  if (/invalid|format|expected|valid/i.test(text)) return "invalid format";
  return "check this value";
}
export function customerValidation(body, hint = {}) {
  const problems = new Set();
  function add(path, value) {
    const text =
      typeof value === "string" ? value : String(value?.message ?? "");
    const id =
      fieldName(path) ??
      Object.keys(fields).find((k) =>
        text
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .includes(k.toLowerCase()),
      ) ??
      (/phone/i.test(text)
        ? "primaryPhone"
        : /zip code/i.test(text)
          ? "postalCode"
          : null);
    if (id === "taxExempt") {
      const spec = expectedTaxFormat(text);
      if (spec?.id) hint.taxFormat = spec.id;
      problems.add(
        "Tax exemption — " +
          (spec ? "expected " + spec.description : reason(text)),
      );
    } else if (id) problems.add(fields[id] + " — " + reason(text));
    else if (/duplicate|already exists/i.test(text))
      problems.add(
        "Possible duplicate customer. Check MyRepairApp before retrying.",
      );
  }
  const errors =
    body?.errors ??
    body?.error?.errors ??
    body?.issues ??
    body?.error?.issues ??
    body?.details?.fieldErrors ??
    body?.details;
  if (Array.isArray(errors))
    for (const issue of errors) add(issue?.path ?? issue?.field, issue);
  else if (errors && typeof errors === "object")
    for (const [field, messages] of Object.entries(errors)) {
      for (const message of Array.isArray(messages) ? messages : [messages])
        add(field, message);
    }
  if (!problems.size) add("", body?.message ?? body?.error ?? body);
  return (
    [...problems].join("\n") ||
    "No specific field was identified. Review the phone, contact preferences and customer details."
  );
}

// Keep the user's tax choice independent of the API's wire format.
// Only use an alternative if the validation response explicitly names it.
const taxFormats = [
  {
    id: "boolean",
    values: [false, true],
    description: "a boolean (false or true)",
  },
  {
    id: "lower",
    values: ["no", "yes"],
    description: 'lowercase "no" or "yes"',
  },
  {
    id: "upper",
    values: ["NO", "YES"],
    description: 'uppercase "NO" or "YES"',
  },
  { id: "title", values: ["No", "Yes"], description: '"No" or "Yes"' },
  {
    id: "text",
    values: ["false", "true"],
    description: 'the text "false" or "true"',
  },
  { id: "digits", values: ["0", "1"], description: 'the text "0" or "1"' },
  { id: "number", values: [0, 1], description: "the number 0 or 1" },
];
export function taxValue(choice, format = "boolean") {
  const spec = taxFormats.find((f) => f.id === format);
  if (!spec || !["No", "Yes"].includes(choice)) throw Error("invalidDetails");
  return spec.values[choice === "Yes" ? 1 : 0];
}
function expectedTaxFormat(text) {
  const rule = text.split(/[,;]?\s*(?:received|got|provided)\b/i)[0];
  if (!/expected|must be|allowed|one of|valid values/i.test(rule)) return;
  if (/\bboolean\b/i.test(rule)) return taxFormats[0];
  const tokens = Array.from(
    rule.matchAll(/["'`](yes|no|true|false|1|0)["'`]/gi),
    (m) => m[1],
  );
  const pair = taxFormats.find((f) =>
    f.values.every((v) => tokens.includes(v)),
  );
  if (pair) return pair;
  if (/\b(?:0\s*(?:or|\||,)\s*1|1\s*(?:or|\||,)\s*0)\b/i.test(rule))
    return taxFormats.find((f) => f.id === "number");
  if (/\bstring\b/i.test(rule)) return { description: "a string" };
}
