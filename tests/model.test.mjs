import test from "node:test";
import assert from "node:assert/strict";
import { match, thread, normalize } from "../extension/model.mjs";
const samples = [{ phone: "+18015550101", name: "Avery Chen" }];
const url = "https://voice.google.com/u/1/messages?itemId=t.%2B18015550101";
test("Voice URL and exact local hit", () =>
  assert.equal(match(samples, thread(url)).name, "Avery Chen"));
test("wrong sites, routes, groups, malformed and repeated IDs", () => {
  for (const s of [
    undefined,
    url.replace("https", "http"),
    url.replace(".com", ".com.example.org"),
    url.replace("messages", "calls"),
    url.replace("t.%", "g.%"),
    url + "a",
    url + "&itemId=x",
    url.replace("%2B", "%252B"),
    url.replace("0101", ""),
  ])
    assert.equal(thread(s), null);
});
test("phone formatting", () => {
  assert.equal(normalize("(801) 555-0101"), thread(url));
  assert.equal(normalize("+44 20 7946 0123"), "+442079460123");
  assert.equal(normalize("8015550101x22"), null);
});
test("duplicates and misses", () => {
  assert.equal(match([...samples, ...samples], thread(url)), "duplicate");
  assert.equal(match(samples, "+18015550199"), null);
});
test("pasted phone with trailing PDF marker matches Voice thread", () => {
  const pasted = "18015550101\u202c ";
  assert.equal(normalize(pasted), thread(url));
});
test("handles clipboard spacing and direction markers without accepting letters", () => {
  assert.equal(
    normalize("\u2066+1\u00a0801\u202f555\u20110101\u2069"),
    samples[0].phone,
  );
  assert.equal(normalize("801555\u202c0101 ext 1"), null);
});
