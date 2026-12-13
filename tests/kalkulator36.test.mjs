import test from "node:test";
import assert from "node:assert/strict";
import { calculate, roundedAnswer } from "../docs/kafe-kalkulator.js";

test("kalkulatoren avrunder med to desimaler og beholder komma og nuller", () => {
  for (const [source, answer] of [
    ["2/3", "0,67"],
    ["1/3", "0,33"],
    ["2,675", "2,68"],
    ["1,005", "1,01"],
    ["-1,005", "-1,01"],
    ["-0,004", "0,00"],
    ["-0,005", "-0,01"],
    ["5 / 2", "2,50"],
    ["9999,999", "10000,00"],
    ["√25", "5,00"],
  ])
    assert.equal(roundedAnswer(calculate(source)), answer, source);
  assert.equal(calculate("2/3"), 0.6666666666667);
});
