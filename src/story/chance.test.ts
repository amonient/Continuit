import { afterEach, expect, it, vi } from "vitest";
import { roll, share } from "./chance";
import { exits, reachesEnd } from "./links";
import type { ChanceBlock } from "./model";

const odds = (...weights: number[]) => weights.map((weight, index) => ({ id: `out_${index}`, weight }));
const shares = (...weights: number[]) => {
  const all = odds(...weights);
  return all.map((one) => share(one, all));
};

afterEach(() => vi.restoreAllMocks());

it("says how likely each outcome is", () => {
  expect(shares(30, 70)).toEqual(["30%", "70%"]);
  expect(shares(1, 1, 1)).toEqual(["33%", "33%", "33%"]);
  expect(shares(5)).toEqual(["100%"]);
  expect(shares(1, 15)).toEqual(["6.3%", "94%"]);
  // Something that can happen is never 0%, nor is it certain next to that.
  expect(shares(1, 999)).toEqual(["under 1%", "over 99%"]);
});

it("picks by the odds", () => {
  const all = odds(1, 2, 1);
  const random = vi.spyOn(Math, "random");
  const at = (value: number) => {
    random.mockReturnValue(value);
    return roll(all)!.id;
  };
  expect([0, 0.24, 0.25, 0.74, 0.75, 0.999].map(at)).toEqual(["out_0", "out_0", "out_1", "out_1", "out_2", "out_2"]);
  expect(roll([])).toBeUndefined();
});

it("goes on after a chance that can be passed over or that continues", () => {
  const chance: ChanceBlock = { type: "chance", id: "blk_a", outcomes: [{ id: "out_a", weight: 1, to: "leave" }] };
  expect(reachesEnd([chance])).toBe(false);
  expect(exits({ name: "", blocks: [chance] }).map((e) => e.from)).toEqual([{ type: "outcome", share: "100%" }]);
  expect(reachesEnd([{ ...chance, when: { type: "flag", flag: "flg_a", is: true } }])).toBe(true);
  expect(reachesEnd([{ ...chance, outcomes: [{ id: "out_a", weight: 1, to: "continue" }] }])).toBe(true);
});
