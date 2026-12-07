import { test } from "node:test";
import assert from "node:assert/strict";
import { compareNames, compareAll, phoneticKey } from "./nameMatch.ts";

const v = (a: string, b: string) => compareNames(a, b).verdict;

test("exact, case-insensitive", () => {
  assert.equal(v("Ramesh Dattu Patil", "RAMESH DATTU PATIL"), "EXACT");
});
test("honorific ignored", () => {
  assert.equal(v("Shri Ramesh Patil", "Ramesh Patil"), "EXACT");
  assert.equal(v("सौ. सुनीता पाटील", "Sunita Patil"), "TRANSLITERATION_VARIANT");
});
test("surname-first order is a format difference", () => {
  assert.equal(v("Patil Ramesh Dattu", "Ramesh Dattu Patil"), "FORMAT_DIFF");
});
test("Devanagari vs Latin transliteration", () => {
  assert.equal(v("रमेश दत्तू पाटील", "Ramesh Dattu Patil"), "TRANSLITERATION_VARIANT");
  assert.equal(v("संपत", "Sampat"), "TRANSLITERATION_VARIANT");
  assert.equal(v("मोहम्मद", "Mohammad"), "TRANSLITERATION_VARIANT");
});
test("Patil vs Patel is NOT treated as the same", () => {
  const r = compareNames("Ramesh Patil", "Ramesh Patel");
  assert.equal(r.verdict, "SPELLING_DIFFERENCE");
  assert.equal(r.severity, "HIGH");
});
test("Dnyaneshwar spelling family collapses", () => {
  const k = ["ज्ञानेश्वर", "Dnyaneshwar", "Gyaneshwar", "Jnaneshwar", "Gnyaneshwar"].map(phoneticKey);
  assert.equal(new Set(k).size, 1, JSON.stringify(k));
});
test("initials vs full name", () => {
  assert.equal(v("R. D. Patil", "Ramesh Dattu Patil"), "FORMAT_DIFF");
});
test("missing middle/father name", () => {
  assert.equal(v("Ramesh Patil", "Ramesh Dattu Patil"), "MISSING_OR_EXTRA_NAME");
});
test("different first name, same surname is a mismatch (not a near-match)", () => {
  const r = compareNames("Suresh Patil", "Ramesh Patil");
  assert.equal(r.verdict, "MISMATCH");
  assert.equal(r.severity, "CRITICAL");
  assert.ok(r.hints.includes("possible_mutation_or_tenancy_proof"));
});
test("Mohd abbreviation surfaces as variant, not exact", () => {
  assert.equal(v("Mohd Aslam", "Mohammad Aslam"), "TRANSLITERATION_VARIANT");
});
test("relation suffix (S/o ...) is not part of the name", () => {
  assert.equal(v("Ramesh Patil S/o Dattu Patil", "Ramesh Patil"), "EXACT");
});
test("empty is critical", () => {
  assert.equal(compareNames("", "Ramesh").severity, "CRITICAL");
});
test("compareAll reports the worst pair across three documents", () => {
  const { worst } = compareAll([
    { source: "aadhaar", value: "Ramesh Dattu Patil" },
    { source: "bank", value: "RAMESH D PATIL" },
    { source: "land_7_12", value: "रमेश दत्तू पाटील" },
  ]);
  assert.ok(worst);
  assert.equal(worst!.result.severity, "WARN");
});
