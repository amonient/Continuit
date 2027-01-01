import { expect, it } from "vitest";
import { readExpression, type Dialect } from "./expression";
import { oddsOf, type Literal } from "./random";

const literal = (of: ReturnType<typeof readExpression>): Literal | undefined =>
  of.type === "number" || of.type === "string" || of.type === "boolean" ? of.value : undefined;
const odds = (code: string, dialect: Dialect = "sugarcube") => {
  const found = oddsOf(readExpression(code, dialect), literal);
  return found && Object.fromEntries([...found].map(([value, often]) => [String(value), often]));
};

it("works out the usual ways to roll", () => {
  expect(odds("random(1, 3)")).toEqual({ 1: 1, 2: 1, 3: 1 });
  expect(odds("random(1)")).toEqual({ 0: 50, 1: 50 });
  expect(odds("random(1, 100) <= 30")).toEqual({ true: 30, false: 70 });
  expect(odds('either("a", "b", "a", "a")')).toEqual({ a: 75, b: 25 });
  expect(odds('["a", "b"].random()')).toEqual({ a: 50, b: 50 });
  expect(odds("(random: 1, 6) + (random: 1, 6) is 12", "harlowe")).toEqual({ true: 1, false: 35 });
  expect(odds("random.d4 > 1", "plain")).toEqual({ true: 75, false: 25 });
  expect(odds("random.coinFlip", "plain")).toEqual({ true: 50, false: 50 });
});

it("works out the usual ways with any number between two others", () => {
  expect(odds("Math.random() < 0.3")).toEqual({ true: 30, false: 70 });
  expect(odds("0.3 < Math.random()")).toEqual({ true: 70, false: 30 });
  expect(odds("Math.floor(Math.random() * 4) + 1")).toEqual({ 1: 25, 2: 25, 3: 25, 4: 25 });
  expect(odds("Math.ceil(Math.random() * 2)")).toEqual({ 1: 50, 2: 50 });
  // The first and last get only half as much of it.
  expect(odds("Math.round(Math.random() * 2)")).toEqual({ 0: 25, 1: 50, 2: 25 });
  expect(odds("randomFloat(2, 4) >= 3.5")).toEqual({ true: 25, false: 75 });
  expect(odds("Math.random() > 2")).toEqual({ false: 100 });
});

it("leaves alone what depends on more than chance", () => {
  expect(odds("random(1, 6) + $bonus")).toBeUndefined();
  expect(odds("$a and random(1, 2) is 1")).toBeUndefined();
  expect(odds("Math.random()")).toBeUndefined();
  expect(odds("1 + 1")).toBeUndefined();
});
