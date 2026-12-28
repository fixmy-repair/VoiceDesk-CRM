import { createToast } from "./toast.mjs";
import { call } from "./client.mjs";
import { validLead } from "./leads.mjs";
import { experimentalSettings } from "./settings.mjs";
import { connectionSettings } from "./settings.mjs";
import { chooseFolder, folder, tagFile } from "./files.mjs";
import { notePanel } from "./notes.mjs";
import { syncBackup } from "./backup.mjs";
import { installLens } from "./lens.mjs";
import { appearance } from "./appearance.mjs";
import { findCustomers } from "./customers.mjs";
import { extraFields, displayPhone } from "./customer-fields.mjs";
import { normalize, match, thread } from "./model.mjs";
import { catalog, foreground, key, usage, changeTag } from "./tags.mjs";
import {
  liveDirectory,
  migrate,
  conversation,
  voiceAccount,
} from "./directory.mjs";
import {
  returningIds,
  signals,
  rules,
  upgrade,
  bind,
  labeled,
} from "./automation.mjs";
import { ticketPanel, requestRepairs } from "./repairs.mjs";
import { configureLinks } from "./links.mjs";
const $ = (id) => document.getElementById(id);
const say = (id, value) => ($(id).textContent = value);
const toast = createToast($);
const storage = chrome.storage.local;
const lock = (fn) => navigator.locks.request("fixmy-directory", fn);
let retryPending = false;
const backup = async () => {
  let dir;
  try {
    dir = await folder();
  } catch {
    say("backupStatus", "Folder unavailable. Reconnect your backup folder.");
    retryPending = true;
    return (await storage.get("labelsV8")).labelsV8;
  }
  if (!dir) {
    say(
      "backupStatus",
      "Chrome only · Select a folder before uninstalling to keep your data.",
    );
    return (await storage.get("labelsV8")).labelsV8;
  }
  return syncBackup(
    storage,
    (message) => tagFile(dir, message),
    (note, retry = false) => {
      retryPending = retry;
      say("backupStatus", note);
    },
  );
};
$("retryBackup").onclick = () => lock(backup);
$("chooseBackup").onclick = async () => {
  try {
    await chooseFolder(storage);
    await lock(backup);
    say(
      "backupStatus",
      $("backupStatus").textContent + " Customer notes connected.",
    );
  } catch (e) {
    if (e.name !== "AbortError")
      say(
        "backupStatus",
        e.message === "conflict"
          ? "This folder contains different tags. Both sets were kept."
          : "Could not connect the folder. Choose a writable VoiceDesk CRM folder.",
      );
  }
};
let connectionEpoch = 0;
let state = await lock(async () => {
  const prior = await storage.get("labelsV8");
  if (!prior.labelsV8)
    Object.assign(prior, await storage.get(["rows", "tagLibrary"]));
  const data = upgrade(migrate(prior));
  if (!prior.labelsV8?.rules)
    await storage.set({
      labelsV8: data,
      unconfirmedDefaults:
        !prior.labelsV8 && !prior.rows?.length && !prior.tagLibrary?.length
          ? data.version
          : null,
    });
  return backup();
});
const prefs = await storage.get(["voiceIndex", "appearance"]);
const applyAppearance = appearance($, storage, prefs.appearance);
installLens($("mast"), $("lensArt"), $("primaryTabs"));
let account = prefs.voiceIndex ?? "0";
$("account").value = account;
$("account").onchange = () => {
  const next = $("account").value.trim();
  if (/^\d{1,3}$/.test(next)) {
    account = next;
    storage.set({ voiceIndex: next });
  }
  $("account").value = account;
};

const getRoute = configureLinks($);
let facts = (await storage.get("repairTags")).repairTags ?? {};
function loadRepairs(row, readOnly = false) {
  return requestRepairs(row, !returningIds(facts, state).has(row.id), readOnly);
}
const showNotes = notePanel($, call, toast);
const showRepairs = ticketPanel(
  $,
  loadRepairs,
  getRoute,
  recordStatus,
  showNotes,
);
for (const [value, , title] of [["", "", "Manual only"], ...rules]) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = title;
  $("rule").append(option);
}
async function recordStatus(id, result, started) {
  await lock(async () => {
    const latest = (await storage.get("repairTags")).repairTags ?? {};
    if (latest[id]?.at > started) return;
    const values = signals(
      result.tickets,
      result.returning,
      latest[id]?.signals,
    );
    if (!values.length && !latest[id]) return;
    latest[id] = { at: started, signals: values };
    await storage.set({ repairTags: latest });
    updateFacts(latest);
  });
}
const read = liveDirectory();
const windowId = (await chrome.windows.getCurrent()).id;
let contacts = [],
  rows = [],
  library = catalog([], state.tags),
  number = null,
  selected = null,
  view = "home",
  loading = false,
  failed = false,
  revision = 0;
const activeLibrary = () => library;
const assigned = (name) => selected?.tags.some((t) => key(t) === key(name));
function chooseTag() {
  const entry = activeLibrary().get($("reuse").value);
  $("tag").disabled = !!entry;
  $("tag").value = entry?.name ?? "";
  $("color").value = entry?.color ?? "#9ce7d6";
  const existing = entry && assigned(entry.name);
  say("apply", existing ? "Save color" : "Add");
  say(
    "hint",
    entry
      ? "Changing this color updates the tag for every customer."
      : "Saved tags apply immediately. Type a new tag and press Add. Click a tag to remove it.",
  );
}
$("reuse").onchange = async () => {
  chooseTag();
  const entry = library.get($("reuse").value);
  if (!entry || !selected || assigned(entry.name)) return;
  if (selected.manual.length >= 30)
    return say("hint", "Remove a tag before adding another.");
  const id = selected.id;
  $("reuse").disabled = $("apply").disabled = true;
  try {
    if (
      (await edit([...selected.manual, entry.name], entry)) &&
      selected?.id === id
    )
      say("hint", entry.name + " added.");
  } finally {
    $("reuse").disabled = $("apply").disabled = false;
  }
};
function populate() {
  const option = (value, label) => {
    const item = document.createElement("option");
    item.value = value;
    item.textContent = label;
    $("reuse").append(item);
  };
  option("", "+ Create new tag");
  for (const { name } of [...activeLibrary().values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    option(key(name), name + (assigned(name) ? "  ✓" : ""));
  }
  $("reuse").value = "";
  chooseTag();
}
function showCustomerDetails() {
  const editingLocal = view === "customers" && person?.local;
  const host = editingLocal ? $("personCard") : $("conversationNotes");
  if ($("notes").parentElement !== host) host.append($("notes"));
  const row = editingLocal
    ? state.locals?.find((r) => r.id === person.id) && person
    : view === "home"
      ? selected
      : null;
  showRepairs(row, !!row);
  if (row?.local) showNotes(row, []);
  else if (!row || !row.pos) showNotes(null);
}
function render() {
  const hit = match(rows, number);
  selected = hit && hit !== "duplicate" ? hit : null;
  showCustomerDetails();
  $("editor").hidden = !selected;
  $("newLocal").hidden = !number || !!hit || loading || failed;
  if ($("localPhone").value !== (number ?? "")) {
    $("localPhone").value = number ?? "";
    $("localName").value = $("localEmail").value = "";
  }
  const local = selected?.local
    ? selected
    : hit === "duplicate"
      ? rows.find((r) => r.local && r.phone === number)
      : null;
  $("localActions").hidden = !local;
  $("editLocal").onclick = () => {
    navigate("customers", false);
    openPerson(local);
  };
  $("syncLocal").onclick = () => reviewSync(local);
  $("chips").replaceChildren();
  say("autoHint", "");
  $("reuse").replaceChildren();
  $("tag").value = "";
  $("state").hidden = !!selected;
  say("state", "MyRepairApp");
  if (!selected) {
    const [title, note] = !number
      ? [
          "Open a conversation",
          "Choose a direct message in Google Voice or select a customer above.",
        ]
      : failed
        ? [
            "Directory unavailable",
            "Check your API key in Settings → Connection.",
          ]
        : loading
          ? ["Checking MyRepairApp…", ""]
          : hit === "duplicate"
            ? [
                "Shared number",
                "Multiple customers match. Repairs and tags are hidden.",
              ]
            : ["No matching customer", "Save this number to start tagging it."];
    say("name", title);
    say("detail", note);
    return;
  }
  say("name", selected.name);
  say("detail", selected.local ? "Local contact · " + selected.phone : "");
  for (const tag of selected.tags) {
    const b = document.createElement("button");
    const color = activeLibrary().get(key(tag)).color;
    b.style.backgroundColor = color;
    b.style.color = foreground(color);
    const automatic = selected.auto.some((t) => key(t) === key(tag)),
      manual = selected.manual.some((t) => key(t) === key(tag));
    b.textContent = tag + (automatic ? " · Auto" : "") + (manual ? " ×" : "");
    b.disabled = !manual;
    if (manual) {
      b.setAttribute("aria-label", "Remove manual " + tag);
      b.onclick = () =>
        edit(selected.manual.filter((t) => key(t) !== key(tag)));
    } else b.title = "Managed by the rule in Tags";
    $("chips").append(b);
  }

  say(
    "autoHint",
    selected.auto.length
      ? "Auto tags follow MyRepairApp. × removes a manual assignment only."
      : "",
  );
  populate();
}
function updateFacts(latest) {
  facts = latest;
  rows = labeled(contacts, state, facts);
  queues();
  if (view === "manage") {
    listTags();
    members();
    return;
  }
  if (view === "customers") {
    if (!person) showResults();
    else {
      const updated = rows.find((r) => r.id === person.id);
      if (updated)
        say(
          "automaticPerson",
          updated.auto.length ? "Automatic · " + updated.auto.join(", ") : "",
        );
    }
    return;
  }
  const updated = match(rows, number);
  if (
    !selected ||
    !updated ||
    selected.id !== updated.id ||
    JSON.stringify(updated.auto) === JSON.stringify(selected.auto)
  )
    return;
  const draft = $("tag").value,
    reuse = $("reuse").value,
    color = $("color").value;
  render();
  if (draft) {
    $("reuse").value = reuse;
    chooseTag();
    $("tag").value = draft;
    $("color").value = color;
  }
}
function display() {
  rows = labeled(contacts, state, facts);
  render();
  queues();
  if (view === "customers" && !person) browse();
  if (view === "manage") {
    listTags();
    members();
  }
}
async function load(force = false, automatic = false) {
  const epoch = connectionEpoch;
  const oldContacts = contacts;
  if (loading) return;
  loading = true;
  if (failed) say("notice", "");
  $("reload").disabled = true;
  say("status", "Checking MyRepairApp…");
  try {
    const data = await read(force);
    if (epoch !== connectionEpoch) return;
    if (
      !automatic ||
      failed ||
      JSON.stringify(contacts) !== JSON.stringify(data.rows)
    )
      contacts = data.rows;
    failed = false;
    say(
      "status",
      "MyRepairApp · " +
        contacts.length +
        " customers · " +
        new Date(data.at).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        }),
    );
  } catch (e) {
    if (epoch !== connectionEpoch) return;
    if (!automatic) contacts = [];
    failed = true;
    say("status", "MyRepairApp unavailable");
    say(
      "notice",
      automatic && contacts.length
        ? "Directory refresh failed. Showing the last available customer list."
        : e.message,
    );
  } finally {
    if (epoch !== connectionEpoch) return;
    loading = false;
    $("reload").disabled = false;
    if (!automatic || contacts !== oldContacts) {
      const draft = automatic &&
        selected && {
          id: selected.id,
          tag: $("tag").value,
          reuse: $("reuse").value,
          color: $("color").value,
        };
      display();
      if (draft && draft.id === selected?.id && draft.tag) {
        $("reuse").value = draft.reuse;
        chooseTag();
        $("tag").value = draft.tag;
        $("color").value = draft.color;
      }
    }
  }
}
$("reload").onclick = () => {
  say("notice", "");
  load(true);
};
async function save(
  assignments,
  entries = library,
  pins = state.pins,
  bindings = state.rules,
  locals = state.locals ?? [],
) {
  const expected = state.version;
  try {
    return await lock(async () => {
      const latest = (await storage.get("labelsV8")).labelsV8;
      if (latest.version !== expected) {
        say("notice", "Tags changed in another window. Review and retry.");
        return false;
      }
      const next = {
        version: crypto.randomUUID(),
        tags: [...entries.values()],
        pins,
        rules: bindings,
        locals,
        noteLinks: latest.noteLinks ?? [],
        assignments: assignments
          .filter((t) => t.tags.length)
          .map(({ id, tags }) => ({ id, tags })),
      };
      await storage.set({ labelsV8: next });
      await backup();
      state = next;
      library = entries;
      display();
      say("notice", "");
      return true;
    });
  } catch {
    say("notice", "Unable to save tags.");
    return false;
  }
}
async function assign(id, tags, entries = library) {
  return save(
    [...state.assignments.filter((r) => r.id !== id), { id, tags }],
    entries,
  );
}
async function edit(tags, entry) {
  const entries = new Map(library);
  if (entry) entries.set(key(entry.name), entry);
  return assign(selected.id, tags, entries);
}
async function refresh() {
  const seq = ++revision;
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (seq !== revision) return;
  const url =
    tab?.pendingUrl || tab?.status === "loading" ? undefined : tab?.url;
  const index = voiceAccount(url);
  if (index && account !== index) {
    account = index;
    $("account").value = index;
    storage.set({ voiceIndex: index });
  }
  const next = thread(url);
  if (next === number) return;
  number = next;
  if (view === "home" && number) {
    contacts = [];
    rows = [];
    load();
    showRepairs(null, false);
  }
  render();
}
async function openVoice(phone) {
  try {
    const url = conversation(phone, account);
    const tabs = await chrome.tabs.query({
      windowId,
      url: "https://voice.google.com/*",
    });
    const target = tabs
      .filter((t) => voiceAccount(t.url) === account)
      .sort((a, b) => Number(b.active) - Number(a.active))[0];
    if (target) await chrome.tabs.update(target.id, { url, active: true });
    else await chrome.tabs.create({ windowId, url, active: true });
    number = null;
    navigate("home");
    refresh();
  } catch {
    say(
      "notice",
      "Could not open the conversation. Check the Voice account index.",
    );
  }
}
function customerButton(row, host) {
  const item = document.createElement("div");
  item.className = "personRow";
  const name = document.createElement("button");
  name.className = "openVoice";
  name.textContent = row.name + (row.local ? " · Local" : "");
  name.title = "Open Google Voice conversation";
  name.onclick = () => openVoice(row.phone);
  item.append(name);
  const edit = document.createElement("button");
  edit.className = "editTags";
  edit.textContent = row.local ? "Edit" : "Edit tags";
  edit.onclick = () => {
    navigate("customers", false);
    openPerson(row);
  };
  item.append(edit);
  for (const phone of [row.phone, row.alternate].filter(Boolean)) {
    const link = document.createElement("button");
    link.className = "number";
    link.textContent = phone;
    link.onclick = () => openVoice(phone);
    item.append(link);
  }
  for (const label of row.tags) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent =
      label + (row.auto.some((a) => key(a) === key(label)) ? " · Auto" : "");
    const color = library.get(key(label)).color;
    badge.style.backgroundColor = color;
    badge.style.color = foreground(color);
    item.append(badge);
  }
  host.append(item);
}
function queues() {
  const bar = $("queues");
  bar.replaceChildren();
  const counts = usage(rows);
  for (const id of state.pins) {
    const tag = library.get(id);
    if (!tag) continue;
    const b = document.createElement("button");
    b.textContent = tag.name + " · " + (counts.get(id) ?? 0);
    b.style.backgroundColor = tag.color;
    b.style.color = foreground(tag.color);
    b.onclick = () => {
      filters.clear();
      filters.add(id);
      $("query").value = "";
      $("filterMode").value = "any";
      limit = 40;
      navigate("customers");
    };
    bar.append(b);
  }
  bar.hidden = view === "preferences" || !bar.children.length;
}
function members() {
  const host = $("tagMembers");
  host.replaceChildren();
  if (!editing) return;
  const found = findCustomers(rows, "", new Set([editing]), "any");
  const label = document.createElement("b");
  label.textContent = customerCount(found.length);
  host.append(label);
  for (const row of found.slice(0, 40)) customerButton(row, host);
  if (found.length > 40) {
    const more = document.createElement("button");
    more.textContent = "View all";
    more.onclick = () => {
      filters.clear();
      filters.add(editing);
      $("query").value = "";
      $("filterMode").value = "any";
      navigate("customers");
    };
    host.append(more);
  }
}
$("add").onsubmit = (e) => {
  e.preventDefault();
  const tag = $("tag").value.trim();
  if (!selected || !tag) return;
  const known = activeLibrary().get(key(tag));
  const current = assigned(tag);
  if (current && !$("reuse").value)
    return say(
      "hint",
      "Already assigned. Choose it from the list to edit its color.",
    );
  if (!current && selected.manual.length >= 30)
    return say("hint", "Remove a tag before adding another.");
  const name = known?.name ?? tag;
  const color = known && !$("reuse").value ? known.color : $("color").value;
  edit(current ? selected.manual : [...selected.manual, name], { name, color });
};
let editing = "",
  pendingLibrary = null,
  busy = false;
function listTags() {
  const list = $("tagList");
  list.replaceChildren();
  const counts = usage(rows);
  const query = key($("filterTags").value);
  say("totalTags", "Saved tags (" + library.size + ")");
  let shown = 0;
  for (const [id, entry] of [...library].sort((a, b) =>
    a[1].name.localeCompare(b[1].name),
  )) {
    if (!id.includes(query)) continue;
    shown++;
    const button = document.createElement("button");
    button.className = "tagRow";
    button.setAttribute("aria-pressed", String(editing === id));
    button.setAttribute("aria-label", "Edit " + entry.name);
    const dot = document.createElement("span");
    dot.style.backgroundColor = entry.color;
    const name = document.createElement("span");
    name.textContent = entry.name;
    const total = document.createElement("span");
    total.textContent = customerCount(counts.get(id) ?? 0) + " ›";
    for (const child of [dot, name, total]) button.append(child);
    button.onclick = () => {
      if (!busy) {
        startEdit(id);
        $("labelName").focus();
        $("labelName").select();
      }
    };
    list.append(button);
  }
  if (!shown)
    say(
      "tagList",
      query ? "No matching tags." : "Create your first tag above.",
    );
}
function customerCount(n) {
  return n + (n === 1 ? " customer" : " customers");
}
function startEdit(id = "") {
  const entry = library.get(id);
  editing = entry ? id : "";
  pendingLibrary = library;
  $("manageForm").hidden = false;
  $("warning").hidden = true;
  $("labelName").value = entry?.name ?? "";
  $("labelColor").value = entry?.color ?? "#9ce7d6";
  $("cancelEdit").hidden = $("deleteTag").hidden = !entry;
  say("formTitle", entry ? "Edit tag" : "New tag");
  say("commit", entry ? "Save" : "Create tag");
  $("pinTag").checked = state.pins.includes(editing);
  $("rule").value = new Map(state.rules).get(editing) ?? "";
  members();
  say("feedback", "");
  listTags();
}
const filters = new Set();
let limit = 40,
  person = null,
  draftTags = new Set(),
  baseline = null;
function navigate(destination, request = true) {
  if (busy) return;
  $("workspace").scrollTop = 0;
  view = destination;

  $("queues").hidden = view === "preferences" || !$("queues").children.length;
  person = null;
  if (request) load();
  for (const [button, section] of [
    ["home", "customerView"],
    ["customers", "people"],
    ["manage", "manager"],
    ["preferences", "settings"],
  ]) {
    $(section).hidden = button !== view;
    $(button).setAttribute("aria-pressed", String(button === view));
  }
  showCustomerDetails();
  if (view === "manage") {
    $("filterTags").value = "";
    startEdit();
  }
  if (view === "customers") browse();
}
$("preferences").onclick = () =>
  navigate(view === "preferences" ? "home" : "preferences", false);
$("customers").onclick = () => navigate("customers");
$("home").onclick = () => navigate("home");
$("manage").onclick = () => navigate($("manager").hidden ? "manage" : "home");

function choices(container, set, action) {
  const target = $(container);
  target.replaceChildren();
  if (!library.size) say(container, "Create a tag under Tags to get started.");
  for (const [id, tag] of [...library].sort((a, b) =>
    a[1].name.localeCompare(b[1].name),
  )) {
    const button = document.createElement("button");
    button.type = "button";
    const mark = () => {
      const on = set.has(id);
      button.setAttribute("aria-pressed", String(on));
      button.textContent = (on ? "✓ " : "") + tag.name;
      button.style.backgroundColor = on ? tag.color : "";
      button.style.color = on ? foreground(tag.color) : "";
    };
    mark();
    button.onclick = () => {
      if (busy) return;
      if (set.has(id)) set.delete(id);
      else set.add(id);
      mark();
      action();
    };
    target.append(button);
  }
}
function showResults() {
  const mode = $("filterMode").value;
  $("filterChoices").hidden = mode === "untagged";
  say(
    "filterTitle",
    mode === "untagged"
      ? "No tags assigned"
      : filters.size
        ? (mode === "all" ? "All of " : "Any of ") +
          [...filters].map((id) => library.get(id)?.name).join(", ")
        : "Filter by tag",
  );
  const hits = findCustomers(rows, $("query").value, filters, mode);
  say("found", hits.length + " of " + customerCount(rows.length));
  $("results").replaceChildren();
  $("more").hidden = hits.length <= limit;
  if (!hits.length)
    say(
      "results",
      rows.length
        ? "No customers match. Try resetting the filters."
        : "No MyRepairApp customers available.",
    );
  for (const row of hits.slice(0, limit)) customerButton(row, $("results"));
}
function searchPeople() {
  limit = 40;
  say("personFeedback", "");
  showResults();
}
function browse() {
  person = null;
  showCustomerDetails();
  baseline = null;
  $("browsePeople").hidden = false;
  $("personCard").hidden = true;
  for (const id of filters) if (!library.has(id)) filters.delete(id);
  choices("filterChoices", filters, searchPeople);
  say("personFeedback", "");
  showResults();
}
$("query").oninput = searchPeople;
$("filterMode").onchange = searchPeople;
$("clearFilters").onclick = () => {
  filters.clear();
  $("query").value = "";
  $("filterMode").value = "any";
  limit = 40;
  browse();
};
$("more").onclick = () => {
  limit += 40;
  showResults();
};
function openPerson(row) {
  if (busy) return;
  $("workspace").scrollTop = 0;
  person = row;
  showCustomerDetails();
  baseline = library;
  draftTags = new Set(row.manual.map(key));
  say(
    "automaticPerson",
    row.auto.length ? "Automatic · " + row.auto.join(", ") : "",
  );
  $("browsePeople").hidden = true;
  $("personCard").hidden = false;
  $("personForm").hidden = false;
  say("sourceInfo", row.name);
  $("localFields").hidden = !row.local;
  $("editLocalName").value = row.local ? row.name : "";
  $("editLocalEmail").value = row.email ?? "";
  $("personSync").onclick = () => {
    if (
      row.name !== $("editLocalName").value.trim() ||
      row.email !== $("editLocalEmail").value.trim() ||
      JSON.stringify([...draftTags]) !== JSON.stringify(row.manual.map(key))
    )
      return say("personFeedback", "Save changes before syncing.");
    return reviewSync(row);
  };
  choices("personTags", draftTags, () => say("personFeedback", ""));
}
$("cancelPerson").onclick = () => browse();
$("personForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!person || baseline !== library)
    return say(
      "personFeedback",
      "Reopen this customer to review the latest tags.",
    );
  if (draftTags.size > 30)
    return say("personFeedback", "Choose at most 30 tags.");
  if (person.local) {
    const updated = {
      id: person.id,
      phone: person.phone,
      name: $("editLocalName").value.trim() || person.phone,
      email: $("editLocalEmail").value.trim(),
    };
    if (!validLead(updated))
      return say("personFeedback", "Check the name and email.");
    const assignments = state.assignments.filter((r) => r.id !== person.id);
    assignments.push({
      id: person.id,
      tags: [...draftTags].map((id) => library.get(id).name),
    });
    if (
      await save(
        assignments,
        library,
        state.pins,
        state.rules,
        state.locals.map((r) => (r.id === person.id ? updated : r)),
      )
    ) {
      browse();
      toast("Local contact saved.");
    }
    return;
  }

  if (
    await assign(
      person.id,
      [...draftTags].map((id) => library.get(id).name),
    )
  ) {
    browse();
    toast("Customer tags saved.");
  }
};
$("filterTags").oninput = listTags;
$("cancelEdit").onclick = () => startEdit();
$("deleteTag").onclick = () => {
  if (!library.has(editing) || pendingLibrary !== library)
    return say("feedback", "Tags changed. Select the tag again.");
  $("manageForm").hidden = true;
  $("warning").hidden = false;
  say(
    "impact",
    "“" +
      library.get(editing).name +
      "” will be removed from your saved tags and " +
      customerCount(usage(rows).get(editing) ?? 0) +
      ". Customer records will stay in place.",
  );
  say("feedback", "");
};
$("keep").onclick = () => {
  $("warning").hidden = true;
  $("manageForm").hidden = false;
};
async function commitTag(replacement) {
  if (busy) return;
  if (editing && pendingLibrary !== library)
    return say("feedback", "Tags changed. Select the tag again.");
  if (!replacement && !editing) return;
  busy = true;
  const message = !replacement
    ? "Tag deleted."
    : editing
      ? "Changes saved."
      : "Tag created.";
  try {
    const { next, entries } = changeTag(
      state.assignments,
      library,
      editing,
      replacement,
    );
    const pins = state.pins.filter((id) => id !== editing);
    if (replacement && $("pinTag").checked)
      pins.splice(
        state.pins.includes(editing)
          ? state.pins.indexOf(editing)
          : pins.length,
        0,
        key(replacement.name),
      );
    if (
      await save(
        next,
        entries,
        pins,
        bind(state.rules, editing, replacement?.name, $("rule").value),
      )
    ) {
      $("filterTags").value = "";
      startEdit();
      toast(message);
    }
  } catch (error) {
    say("feedback", error.message);
  } finally {
    busy = false;
  }
}
$("manageForm").onsubmit = (e) => {
  e.preventDefault();
  return commitTag({
    name: $("labelName").value,
    color: $("labelColor").value,
  });
};
$("confirmDelete").onclick = () => commitTag(null);

async function showBackground() {
  const { backgroundEnabled = true, repairScan: s = {} } = await storage.get([
    "backgroundEnabled",
    "repairScan",
  ]);
  $("backgroundEnabled").checked = backgroundEnabled;
  const progress = s.total
    ? s.checked + " of " + s.total + " customer records processed."
    : "";
  const note =
    s.running && Date.now() - s.started < 120000
      ? "Checking MyRepairApp…"
      : s.warning
        ? "Retrying automatically. " + s.warning
        : s.updated
          ? "Updated " + new Date(s.updated).toLocaleString() + "."
          : "Waiting for the first batch.";
  say(
    "backgroundStatus",
    backgroundEnabled
      ? [
          note,
          progress,
          s.skipped ? s.skipped + " without usable contact details." : "",
          s.errorCount
            ? s.errorCount + " failed checks. Previous tags kept."
            : "",
        ]
          .filter(Boolean)
          .join(" ")
      : "Background checks paused.",
  );
}
$("backgroundEnabled").onchange = async () => {
  await storage.set({ backgroundEnabled: $("backgroundEnabled").checked });
  await showBackground();
};
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.appearance)
    applyAppearance(changes.appearance.newValue);
  if (area === "local" && (changes.backgroundEnabled || changes.repairScan))
    showBackground();
  if (area === "local" && changes.repairTags) {
    updateFacts(changes.repairTags.newValue ?? {});
  }
  const next = changes.labelsV8?.newValue;
  if (area === "local" && next && next.version !== state.version) {
    state = next;
    library = catalog([], state.tags);
    display();
  }
});
chrome.tabs.onActivated.addListener((info) => {
  if (info.windowId === windowId) refresh();
});
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (tab.windowId === windowId && tab.active && (change.url || change.status))
    refresh();
});
showBackground();
display();
refresh();
experimentalSettings($, storage, () => account);
connectionSettings($, async (connected) => {
  connectionEpoch++;
  loading = false;
  read.clear();
  contacts = [];
  display();
  $("reload").disabled = false;
  if (connected) {
    await storage.set({ repairScan: {} });
    say("notice", "");
    await load(true);
  } else {
    failed = true;
    display();
    say("status", "Disconnected");
  }
});
load();
setInterval(refresh, 1200);
function autoLoad(force) {
  if (document.hidden || busy) return;
  if (retryPending && force) lock(backup);
  load(force, true);
}
setInterval(() => autoLoad(true), 60000);
document.addEventListener?.("visibilitychange", () => autoLoad(false));
setInterval(() => {
  if (
    !document.hidden &&
    view === "home" &&
    selected &&
    !$("refreshRepairs").disabled
  )
    $("refreshRepairs").click();
}, 300000);

let scanning = false,
  stopScan = false;
$("scan").onclick = async () => {
  if (scanning) {
    stopScan = true;
    say("scanProgress", "Stopping after the current check…");
    return;
  }
  if (!contacts.length) {
    say("scanProgress", "Load the customer directory first.");
    return;
  }
  scanning = true;
  stopScan = false;
  say("scan", "Stop check");
  say("scanProgress", "Waiting for any current background batch…");
  await navigator.locks.request("fixmy-scanning", async () => {
    const queue = [...contacts];
    let checked = 0,
      partial = 0;
    try {
      for (const row of queue) {
        if (stopScan) break;
        say(
          "scanProgress",
          "Checking " + (checked + 1) + " of " + queue.length + "…",
        );
        const started = Date.now();
        const result = await loadRepairs(row, true);
        if (!result.historySkipped && typeof result.returning !== "boolean")
          partial++;
        await recordStatus(row.id, result, started);
        checked++;
        if (partial >= 3 && partial === checked)
          throw Error("History unavailable. Check MyRepairApp API access.");
        if (!stopScan && checked < queue.length)
          await new Promise((resolve) =>
            setTimeout(
              resolve,
              Math.max(
                0,
                (result.historySkipped ? 1600 : 3200) - (Date.now() - started),
              ),
            ),
          );
      }
      say(
        "scanProgress",
        (stopScan ? "Stopped. " : "") +
          "Checked " +
          checked +
          " of " +
          queue.length +
          ". " +
          partial +
          " history checks unavailable.",
      );
    } catch (e) {
      say("scanProgress", "Stopped after " + checked + " checks. " + e.message);
    } finally {
      scanning = false;
      say("scan", "Check all customers");
    }
  });
};

$("newLocal").onsubmit = async (e) => {
  e.preventDefault();
  if (
    !number ||
    loading ||
    failed ||
    match(rows, number) ||
    number !== $("localPhone").value
  )
    return;
  const local = {
    id: "local:" + crypto.randomUUID(),
    name: $("localName").value.trim() || number,
    phone: number,
    email: $("localEmail").value.trim(),
  };
  if (!validLead(local)) return say("notice", "Check the name and email.");
  $("saveLocal").disabled = true;
  try {
    if (
      await save(state.assignments, library, state.pins, state.rules, [
        ...(state.locals ?? []),
        local,
      ])
    )
      toast("Saved locally. You can assign tags now.");
  } finally {
    $("saveLocal").disabled = false;
  }
};
let reviewGeneration = 0;
async function reviewSync(row) {
  const dialog = $("leadDialog"),
    confirm = $("confirmSync"),
    cancel = $("cancelSync");
  if (showNotes.hasPending(row.id))
    return say(
      view === "customers" ? "personFeedback" : "notice",
      "Save or clear the note draft and finish editing before syncing.",
    );
  const run = ++reviewGeneration;
  const lead = state.locals?.find((r) => r.id === row.id);
  if (!lead || lead.name !== row.name || lead.email !== row.email)
    return say("notice", "Reopen this contact to review changes.");
  const ref = { id: row.id, version: state.version };
  confirm.disabled = true;
  cancel.disabled = false;
  cancel.onclick = () => dialog.close();
  dialog.oncancel = null;
  $("syncNames").hidden = true;
  say(
    "syncIdentity",
    [row.name === row.phone ? "" : row.name, row.phone, row.email]
      .filter(Boolean)
      .join(" · "),
  );
  say("syncStatus", "Checking MyRepairApp for duplicates…");
  say("confirmSync", "Confirm");
  dialog.showModal();
  try {
    const { existing } = await call({ ...ref, action: "reviewLead" });
    if (!dialog.open || run !== reviewGeneration) return;
    $("syncNames").hidden = !!existing;
    const [first, ...rest] = (row.name === row.phone ? "" : row.name).split(
      /\s+/,
    );
    $("syncCountry").value = "";
    $("syncWebHelp").hidden = true;
    $("syncPhone").value = displayPhone(row.phone);
    $("syncEmail").value = row.email;
    $("preferPhone").checked = $("preferEmail").checked = false;
    $("syncExtras").open = false;
    $("syncTax").value = "No";
    let taxFormat = "boolean";
    for (const field of extraFields) $("sync_" + field).value = "";
    $("syncFirst").value = first;
    $("syncLast").value = rest.join(" ");
    say(
      "syncStatus",
      existing
        ? "Link to " +
            existing.name +
            " in MyRepairApp? Their existing details will be kept. Local name and email will be replaced."
        : "Review the contact details. Tax exemption defaults to No.",
    );
    say("confirmSync", existing ? "Link customer" : "Create customer");
    confirm.disabled = false;
    confirm.onclick = async () => {
      if (confirm.disabled || !dialog.open) return;
      const firstName = $("syncFirst").value.trim(),
        lastName = $("syncLast").value.trim();
      if (!existing && (!firstName || !lastName))
        return say("syncStatus", "Enter both first and last names.");
      const country = $("syncCountry").value.trim().toUpperCase();
      if (!existing && country && !/^[A-Z]{2}$/.test(country))
        return say("syncStatus", "Enter the two-letter country code.");
      const details = {
        primaryPhone: $("syncPhone").value.trim(),
        email: $("syncEmail").value.trim(),
        taxExempt: $("syncTax").value,
        taxFormat,
        preferredContactMethods: [],
      };
      if ($("preferPhone").checked)
        details.preferredContactMethods.push("phone");
      if ($("preferEmail").checked)
        details.preferredContactMethods.push("email");
      for (const field of extraFields)
        details[field] = $("sync_" + field).value.trim();
      if (!existing) {
        if (normalize(details.primaryPhone) !== row.phone)
          return say(
            "syncStatus",
            "Only change the phone format. Keep the same number.",
          );
        if (
          !$("syncEmail").checkValidity() ||
          ($("preferEmail").checked && !details.email)
        )
          return say("syncStatus", "Enter a valid email or uncheck Email.");
      }
      confirm.disabled = cancel.disabled = true;
      dialog.oncancel = (e) => e.preventDefault();
      say("syncStatus", "Checking and verifying MyRepairApp…");
      try {
        const result = await call({
          ...ref,
          action: "syncLead",
          details,
          country,
          firstName,
          lastName,
          existingId: existing?.id ?? null,
        });
        read.clear();
        connectionEpoch++;
        loading = false;
        state = await lock(backup);
        library = catalog([], state.tags);
        if (view === "customers") browse();
        dialog.close();
        await load(true);
        toast(
          "Linked to " + result.customer.name + ". Tags kept in VoiceDesk.",
        );
      } catch (e) {
        say("syncStatus", e.message);
        if (!existing && /^MyRepairApp rejected the customer/.test(e.message)) {
          if (e.taxFormat) {
            taxFormat = e.taxFormat;
            say(
              "syncStatus",
              e.message +
                "\nTry again will use the requested format and keep your Yes or No selection.",
            );
          }
          $("syncExtras").open = true;
          $("syncWebHelp").hidden = false;
          confirm.disabled = false;
          say("confirmSync", "Try again");
        }
        dialog.scrollTop = 0;
      } finally {
        cancel.disabled = false;
        dialog.oncancel = null;
      }
    };
  } catch (e) {
    if (run === reviewGeneration) say("syncStatus", e.message);
  }
}
