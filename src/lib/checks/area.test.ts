import assert from "node:assert/strict";
import test from "node:test";
import { parseAreaSquareMetres } from "./area.ts";

test("parses hectare.are.square-metre notation", () => {
  assert.equal(parseAreaSquareMetres("0.82.00 H.R"), 8_200);
  assert.equal(parseAreaSquareMetres("१.०५.२५"), 10_525);
});

test("parses explicit hectare, are, and square-metre units", () => {
  assert.equal(parseAreaSquareMetres("1.25 hectares"), 12_500);
  assert.equal(parseAreaSquareMetres("82 are"), 8_200);
  assert.equal(parseAreaSquareMetres("1250 sq. m"), 1_250);
});

test("rejects ambiguous or invalid areas rather than guessing", () => {
  assert.equal(parseAreaSquareMetres("0.82"), null);
  assert.equal(parseAreaSquareMetres("0.100.00 H.R"), null);
  assert.equal(parseAreaSquareMetres("-1 hectares"), null);
  assert.equal(parseAreaSquareMetres(null), null);
});
