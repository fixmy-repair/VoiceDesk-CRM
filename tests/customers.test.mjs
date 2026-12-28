import { test } from "node:test";
import assert from "node:assert/strict";
import { findCustomers } from "../extension/customers.mjs";
const rows = [
  { id: "a", name: "Chris", phone: "+18015550101", tags: ["VIP", "PS5"] },
  { id: "b", name: "Sam", phone: "+18015550101", tags: ["PS5"] },
  { id: "c", name: "Jamie", phone: "+18015550103", tags: [] },
];
const result = (query, tags = [], mode = "any") =>
  findCustomers(rows, query, new Set(tags), mode).map((r) => r.id);
test("partial phone, clipboard marks, and case insensitive name with filters", () => {
  assert.deepEqual(result("(801) 555-0101\u202c"), ["a", "b"]);
  assert.deepEqual(result("HRi", ["vip"]), ["a"]);
  assert.deepEqual(result("555", ["vip", "ps5"], "all"), ["a"]);
  assert.deepEqual(result("", ["vip", "ps5"]), ["a", "b"]);
  assert.deepEqual(result("", [], "untagged"), ["c"]);
  assert.deepEqual(result("Chris", [], "untagged"), []);
});
