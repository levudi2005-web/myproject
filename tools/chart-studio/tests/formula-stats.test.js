import test from "node:test";
import assert from "node:assert/strict";
import { compileFormula, evaluateFormula, testFormula, FORMULA_FUNCTIONS } from "../js/data/formula.js";
import {
  mean, median, mode, variance, stddev, quantile, quartiles, correlation, covariance, linearRegression, histogram, sum, min, max, aggregateValues
} from "../js/data/stats.js";

const columns = [
  { id: "c_a", name: "Month", type: "category" },
  { id: "c_b", name: "Sales", type: "decimal" },
  { id: "c_c", name: "Qty", type: "integer" }
];

test("formula parser handles precedence, unary and parentheses", () => {
  assert.equal(evaluateFormula(compileFormula("2 + 3 * 4 ^ 2 - (10 - 4) / 2", columns), {}), 2 + 3 * 16 - 3);
  assert.equal(evaluateFormula(compileFormula("-Sales + 10", columns), { c_b: 4 }), 6);
  assert.equal(evaluateFormula(compileFormula("2 ^ 3 ^ 2", columns), {}), 512);
});

test("formula supports bracketed column names, strings, comparisons and logic", () => {
  const brackets = compileFormula("[Monthly Sales] * 2", [{ id: "x", name: "Monthly Sales", type: "decimal" }]);
  assert.equal(evaluateFormula(brackets, { x: 21 }), 42);
  const logic = compileFormula('IF(Sales > 100 && Month != "Feb", "high", "low")', columns);
  assert.equal(evaluateFormula(logic, { c_a: "Jan", c_b: 150 }), "high");
  assert.equal(evaluateFormula(logic, { c_a: "Feb", c_b: 150 }), "low");
  assert.equal(evaluateFormula(logic, { c_a: "Jan", c_b: 50 }), "low");
});

test("formula functions cover numeric, text and date helpers", () => {
  const cases = [
    ["ROUND(Sales / 3, 2)", { c_b: 10 }, 3.33],
    ["MAX(Sales, Qty, 5)", { c_b: 2, c_c: 9 }, 9],
    ["LEN(TRIM(\"  abc  \"))", {}, 3],
    ["UPPER(LEFT(Month, 2))", { c_a: "march" }, "MA"],
    ["CONCAT(Month, \"-\", TEXT(Qty))", { c_a: "Jan", c_c: 5 }, "Jan-5"],
    ["YEAR(\"2024-03-15\")", {}, 2024],
    ["DATEDIFF(\"2024-03-15\", \"2024-03-10\")", {}, 5],
    ["ISBLANK(Sales)", { c_b: null }, true],
    ["COALESCE(Sales, 7)", { c_b: null }, 7]
  ];
  for (const [source, row, expected] of cases) {
    assert.equal(evaluateFormula(compileFormula(source, columns), row), expected, source);
  }
  assert.ok(FORMULA_FUNCTIONS.includes("IF"));
});

test("formula rejects unknown columns, functions and dangerous identifiers", () => {
  assert.throws(() => compileFormula("Missing + 1", columns), /unknown_column/);
  assert.throws(() => compileFormula("EVIL(1)", columns), /unknown_function/);
  assert.throws(() => compileFormula("Sales +", columns), /unexpected_end/);
  assert.throws(() => compileFormula("", columns), /empty_formula/);
  assert.equal(testFormula("__proto__.polluted", columns).ok, false);
  assert.equal(testFormula("constructor.constructor('alert(1)')()", columns).ok, false);
  assert.equal(testFormula("1".repeat(3000), columns).ok, false);
});

test("formula reports sample values for the formula editor", () => {
  const result = testFormula("Sales * 2", columns, [{ c_b: 5 }, { c_b: 7 }]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.sample, [10, 14]);
  const bad = testFormula("Nope + 1", columns);
  assert.equal(bad.ok, false);
  assert.equal(bad.code, "unknown_column");
});

test("statistics helpers match known values", () => {
  const values = [2, 4, 4, 4, 5, 5, 7, 9];
  assert.equal(sum(values), 40);
  assert.equal(mean(values), 5);
  assert.equal(median(values), 4.5);
  assert.equal(mode(values), "4");
  assert.equal(min(values), 2);
  assert.equal(max(values), 9);
  assert.equal(variance(values), 4.571428571428571);
  assert.ok(Math.abs(stddev(values) - Math.sqrt(4.571428571428571)) < 1e-9);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.deepEqual(quartiles([1, 2, 3, 4]), { q1: 1.75, q2: 2.5, q3: 3.25 });
  assert.equal(aggregateValues(["1", "2", "x"], "sum"), 3);
  assert.equal(aggregateValues(["a", "b", "a", null], "distinct"), 2);
});

test("correlation, covariance and regression", () => {
  const xs = [1, 2, 3, 4, 5];
  const ys = [2, 4, 6, 8, 10];
  assert.ok(Math.abs(correlation(xs, ys) - 1) < 1e-9);
  assert.equal(covariance(xs, ys), 5);
  const reg = linearRegression(xs, ys);
  assert.ok(Math.abs(reg.slope - 2) < 1e-9);
  assert.ok(Math.abs(reg.intercept) < 1e-9);
  assert.ok(Math.abs(reg.r2 - 1) < 1e-9);
  assert.equal(reg.predict(6), 12);
  assert.equal(correlation([1, 2], [1, 1]), null);
});

test("histogram buckets all values", () => {
  const h = histogram([1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5);
  assert.equal(h.bins.length, 5);
  assert.equal(h.bins.reduce((total, bin) => total + bin.count, 0), 11);
  assert.equal(h.min, 1);
  assert.equal(h.max, 10);
});
