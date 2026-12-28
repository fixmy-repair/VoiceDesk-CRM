import { safeError } from "../extension/api.mjs";
import { direct } from "../extension/direct.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { syncLead } from "../extension/leads.mjs";
import { installLabels, labelsFor } from "../extension/overlay.mjs";
import { upgrade } from "../extension/automation.mjs";
import { migrate } from "../extension/directory.mjs";
import { tagFile } from "../extension/files.mjs";
const lead = {
  id: "local:" + crypto.randomUUID(),
  phone: "+18015550110",
  name: "Test Person",
  email: "person@example.com",
};
const remote = {
  id: "123",
  primaryPhone: lead.phone,
  firstName: "Existing",
  lastName: "Customer",
};
function fixture() {
  const state = {
    ...upgrade(migrate({})),
    locals: [lead],
    assignments: [{ id: lead.id, tags: ["Follow Up"] }],
  };
  const data = { labelsV8: state };
  const storage = {
    get: async () => structuredClone(data),
    set: async (v) => Object.assign(data, v),
    remove: async (k) => delete data[k],
  };
  const records = [],
    writes = [];
  const request = async (url, options) => {
    assert.equal(url, "https://www.myrepairapp.com/api/v2/customers");
    if (options.method === "GET") return Response.json(records);
    const customer = { ...JSON.parse(options.body), id: "new" };
    writes.push(customer);
    records.push(customer);
    return Response.json({ data: customer });
  };
  const run = (overrides = {}, fetcher = request) =>
    syncLead(
      {
        id: lead.id,
        version: state.version,
        action: "syncLead",
        country: "US",
        firstName: "Test",
        lastName: "Person",
        existingId: null,
        ...overrides,
      },
      fetcher,
      storage,
    );
  return { state, records, writes, run, data, request, storage };
}
test("local tag backup and Voice badges work before sync", async () => {
  const { state, data } = fixture();
  const [result] = labelsFor([lead.phone], [], data);
  assert.equal(result.name, lead.name);
  assert.equal(result.tags[0].name, "Follow Up");
  let file;
  const dir = {
    getFileHandle: async (_, options) => {
      if (!file && !options) throw new DOMException("missing", "NotFoundError");
      return {
        createWritable: async () => ({
          write: async (input) => (file = input),
          close: async () => {},
        }),
        getFile: async () => ({ text: async () => file }),
      };
    },
  };
  await tagFile(dir, { action: "saveTags", state });
  assert.deepEqual(
    (await tagFile(dir, { action: "readTags" })).backup.state,
    state,
  );
});
test("review is read-only, confirmed creation verifies ID and retains tags", async () => {
  const { run, writes, data } = fixture();
  assert.deepEqual(await run({ action: "reviewLead" }), { existing: null });
  assert.equal(writes.length, 0);
  assert.equal((await run()).customer.id, "mra:new");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].primaryPhone, "801-555-0110");
  assert.equal(writes[0].email, lead.email);
  assert.equal(writes[0].tags, undefined);
  assert.deepEqual(data.labelsV8.locals, []);
  assert.deepEqual(data.labelsV8.assignments, [
    { id: "mra:new", tags: ["Follow Up"] },
  ]);
  await assert.rejects(run(), /changedLead/);
});
test("match appearing after review requires a new decision and merges existing tags without a POST", async () => {
  const { run, records, writes, data, state } = fixture();
  state.assignments.push({ id: "mra:123", tags: ["Follow Up", "Order Parts"] });
  records.push({
    ...remote,
    primaryPhone: "+18015550111",
    contactPhone: lead.phone,
  });
  await assert.rejects(run(), /changedLead/);
  const { existing } = await run({ action: "reviewLead" });
  await run({ existingId: existing.id });
  assert.equal(writes.length, 0);
  assert.deepEqual(data.labelsV8.assignments, [
    { id: "mra:123", tags: ["Follow Up", "Order Parts"] },
  ]);
});
test("shared, incomplete and uncertain results prevent duplicate writes", async () => {
  const { run, records, writes, data, request } = fixture();
  records.push(remote, { ...remote, id: "other" });
  await assert.rejects(run(), /sharedLead/);
  records.length = 0;
  await assert.rejects(
    run({}, async () => Response.json({ customers: [], hasMore: true })),
    /partial/,
  );
  await assert.rejects(
    run({}, async (url, o) =>
      o.method === "POST" ? Promise.reject(Error("timeout")) : request(url, o),
    ),
    /uncertainLead/,
  );
  await assert.rejects(run(), /uncertainLead/);
  assert.equal(writes.length, 0);
  assert.deepEqual(data.labelsV8.locals, [lead]);
});
test("experiment activation reloads matching account only, skips drafts, does not reload on disable", async () => {
  let change;
  const reloads = [],
    messages = [];
  const tabs = [1, 2, 1].map((n, id) => ({
    id,
    url: "https://voice.google.com/u/" + n + "/messages",
  }));
  globalThis.chrome = {
    storage: { onChanged: { addListener: (fn) => (change = fn) } },
    runtime: { onMessage: { addListener() {} } },
    tabs: {
      query: async () => tabs,
      sendMessage: async (id, msg) => {
        messages.push(msg);
        return { skip: id === 2 };
      },
      get: async (id) => tabs[id],
      reload: async (id) => reloads.push(id),
    },
  };
  installLabels();
  for (const changes of [
    { voiceLabelsConsent: { newValue: { account: "1", version: 1 } } },
    { dialerAccount: { newValue: "1" } },
    { dialerAccount: { newValue: null } },
    { labelsV8: { newValue: {} } },
  ]) {
    change(changes, "local");
    await new Promise(setImmediate);
  }
  assert.deepEqual(reloads, [0, 0]);
  const count = messages.length;
  const consent = { version: 1, account: "1" };
  change(
    { voiceLabelsConsent: { oldValue: consent, newValue: { ...consent } } },
    "local",
  );
  change({ dialerAccount: { oldValue: "1", newValue: "1" } }, "local");
  const facts = (at) => ({ "mra:1": { signals: ["opened"], at } });
  for (let i = 1; i <= 20; i++)
    change(
      { repairTags: { oldValue: facts(i), newValue: facts(i + 1) } },
      "local",
    );
  await new Promise(setImmediate);
  assert.equal(messages.length, count);
  change({ repairTags: { oldValue: facts(21), newValue: {} } }, "local");
  await new Promise(setImmediate);
  assert.equal(messages.length, count + tabs.length);
  assert.ok(
    messages
      .slice(count)
      .every((m) => m.type === "labels-data" && !m.refresh && !m.reset),
  );
  assert.deepEqual(reloads, [0, 0]);
});
test("dialer-only mode applies on Messages without scanning conversation numbers and restores on disable", async () => {
  const { default: vm } = await import("node:vm");
  const { readFileSync } = await import("node:fs");
  let hidden = false,
    listener,
    account = "1";
  const context = {
    document: {
      documentElement: {
        toggleAttribute: (_, v) => (hidden = v),
        removeAttribute: () => (hidden = false),
      },
      querySelectorAll: () => assert.fail(),
      addEventListener() {},
    },
    chrome: {
      runtime: {
        onMessage: { addListener: (fn) => (listener = fn) },
        sendMessage: async () => ({ dialerAccount: account }),
      },
    },
    location: { pathname: "/u/1/messages" },
    MutationObserver: class {
      disconnect() {}
      observe() {}
    },
    clearInterval() {},
    requestAnimationFrame: setImmediate,
    addEventListener() {},
  };
  const flush = async () => {
    await new Promise(setImmediate);
    await new Promise(setImmediate);
  };
  vm.runInNewContext(
    readFileSync(
      new URL("../extension/voice-labels.js", import.meta.url),
      "utf8",
    ),
    context,
  );
  await flush();
  assert.equal(hidden, true);
  account = null;
  listener({ type: "labels-changed" });
  await flush();
  assert.equal(hidden, false);
});

test("worker routes local customer review, creation and existing links through authenticated sync", async (t) => {
  const prior = globalThis.chrome;
  t.after(() => {
    globalThis.chrome = prior;
  });
  for (const existing of [false, true]) {
    const { state, storage, request, records, writes, data } = fixture();
    globalThis.chrome = { storage: { local: storage } };
    if (existing) records.push(remote);
    const methods = [];
    const send = (action, fields = {}) =>
      direct(
        { action, id: lead.id, version: state.version, ...fields },
        async () => "test-key",
        async (url, options) => {
          assert.equal(options.headers["X-Api-Key"], "test-key");
          methods.push(options.method);
          return request(url, options);
        },
      );
    const review = await send("reviewLead");
    assert.deepEqual(methods, ["GET"]);
    assert.equal(review.existing?.id ?? null, existing ? "mra:123" : null);
    const result = await send("syncLead", {
      existingId: review.existing?.id ?? null,
      country: "US",
      firstName: "Test",
      lastName: "Person",
    });
    assert.deepEqual(
      methods,
      existing ? ["GET", "GET"] : ["GET", "GET", "POST", "GET"],
    );
    assert.equal(data.labelsV8.assignments[0].id, result.customer.id);
    assert.equal(data.labelsV8.noteLinks[0].target, result.customer.id);
    assert.equal(data.labelsV8.locals.length, 0);
    await assert.rejects(send("syncLead"), /changedLead/);
    assert.equal(writes.length, existing ? 0 : 1);
  }
});
test("customer validation identifies fields, protects values and permits a corrected manual submission", async () => {
  const { run, request, writes, data } = fixture();
  let attempts = 0;
  const reject = async (url, options) => {
    if (options.method === "GET") return request(url, options);
    attempts++;
    return Response.json(
      {
        message: "Validation error",
        errors: {
          email: ["Invalid email person@example.com"],
          "address.zipCode": ["ZIP code must have 5 digits"],
          preferredContactMethods: ["Must contain at least 1 item"],
          company: ["Required"],
          street1: ["Required"],
          street2: ["Invalid"],
          secret: ["private key"],
        },
      },
      { status: 400 },
    );
  };
  await assert.rejects(run({}, reject), (e) => {
    const msg = safeError(e);
    assert.match(msg, /HTTP 400/);
    assert.match(msg, /Email/);
    assert.match(msg, /Postal code — must have 5 digits/);
    assert.match(msg, /Preferred contact methods/);
    assert.match(msg, /Company — required/);
    assert.match(msg, /Street address — required/);
    assert.match(msg, /Address line 2 — invalid format/);
    assert.doesNotMatch(msg, /person@example.com|private key|API access/);
    return true;
  });
  assert.equal(attempts, 1);
  assert.equal(data.labelsV8.locals.length, 1);
  await run({
    details: {
      company: "Example",
      postalCode: "84062",
      preferredContactMethods: ["phone"],
      email: "",
      street1: "123 Main",
      storeCredit: 200,
    },
  });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].storeCredit, undefined);
  assert.equal(writes[0].email, undefined);
  assert.equal(writes[0].postalCode, "84062");
  assert.equal(writes[0].company, "Example");
  assert.deepEqual(writes[0].preferredContactMethods, ["phone"]);
});
test("failed read after successful POST cannot result in a second create", async () => {
  const { run, request, writes, records } = fixture();
  await assert.rejects(
    run({}, async (url, options) =>
      writes.length
        ? Response.json({ message: "invalid query" }, { status: 400 })
        : request(url, options),
    ),
    /uncertainLead/,
  );
  records.length = 0;
  await assert.rejects(run(), /uncertainLead/);
  assert.equal(writes.length, 1);
});
test("review allows reformatting the same number but rejects unrelated numbers", async () => {
  const { run, writes } = fixture();
  await assert.rejects(
    run({ details: { primaryPhone: "8015550199" } }),
    /phoneMismatch/,
  );
  assert.equal(writes.length, 0);
  await run({ details: { primaryPhone: "8015550110" } });
  assert.equal(writes[0].primaryPhone, "8015550110");
});

test("minimal entry sends every field flagged by MyRepairApp without inventing customer details", async () => {
  const { run, writes, state } = fixture();
  state.locals = [{ ...lead, email: "" }];
  await run({
    country: "",
    details: {
      primaryPhone: "801-555-0110",
      email: "",
      company: " ",
      preferredContactMethods: [],
      netTerms: "",
      city: "",
      state: "",
      postalCode: "",
      billingAgent: "",
      street1: "",
      street2: "",
    },
  });
  assert.deepEqual(writes, [
    {
      id: "new",
      firstName: "Test",
      lastName: "Person",
      company: "",
      billingAgent: "",
      country: "",
      preferredContactMethods: [],
      taxExempt: false,
      postalCode: "",
      street1: "",
      street2: "",
      state: "",
      city: "",
      primaryPhone: "801-555-0110",
    },
  ]);
});

test("email remains visible between phone and the collapsed optional details", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(
    new URL("../extension/panel.html", import.meta.url),
    "utf8",
  );
  const form = html.slice(
    html.indexOf('id="syncNames"'),
    html.indexOf('id="syncWebHelp"'),
  );
  assert.match(
    form,
    /id="syncPhone"[\s\S]*?Email \(optional\)[\s\S]*?id="syncEmail"[\s\S]*?<details id="syncExtras">/,
  );
  assert.equal(form.match(/id="syncEmail"/g).length, 1);
});
test("email and explicitly entered customer fields survive sync", async () => {
  const { run, writes } = fixture();
  await run({
    details: {
      email: "new@example.com",
      preferredContactMethods: ["email"],
      company: "Sample",
      street2: "Unit 2",
      netTerms: "30",
      taxExempt: "Yes",
    },
  });
  assert.equal(writes[0].email, "new@example.com");
  assert.equal(writes[0].taxExempt, true);
  assert.equal(writes[0].street2, "Unit 2");
  assert.equal(writes[0].netTerms, "30");
  assert.deepEqual(writes[0].preferredContactMethods, ["email"]);
});
test("tax validation keeps expected type and never repeats a rejected write automatically", async () => {
  const { run, request, writes } = fixture();
  let attempts = 0;
  const reject = async (url, options) => {
    if (options.method !== "POST") return request(url, options);
    attempts++;
    assert.equal(JSON.parse(options.body).taxExempt, false);
    return Response.json(
      {
        errors: {
          taxExempt: [
            'Invalid option: expected one of "yes"|"no", received private value',
          ],
        },
      },
      { status: 400 },
    );
  };
  let format;
  await assert.rejects(run({}, reject), (e) => {
    format = e.taxFormat;
    assert.match(safeError(e), /lowercase/);
    assert.doesNotMatch(safeError(e), /private/);
    return format === "lower";
  });
  assert.equal(attempts, 1);
  await run({ details: { taxExempt: "No", taxFormat: format } });
  assert.equal(writes[0].taxExempt, "no");
});
test("tax encoding preserves the selected status and reports type errors safely", async () => {
  const { taxValue, customerValidation } =
    await import("../extension/customer-fields.mjs");
  assert.equal(taxValue("No"), false);
  assert.equal(taxValue("Yes"), true);
  assert.throws(() => taxValue("false"));
  assert.match(
    customerValidation({
      errors: { taxExempt: ["Expected boolean, received string"] },
    }),
    /expected a boolean/,
  );
  assert.match(
    customerValidation({
      errors: { taxExempt: ["Expected string, received boolean"] },
    }),
    /expected a string/,
  );
  assert.equal(taxValue("No", "number"), 0);
  assert.equal(taxValue("Yes", "text"), "true");
});
