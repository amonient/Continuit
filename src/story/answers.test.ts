import { expect, test } from "vitest";
import list from "../../crates/continuit-core/tests/fixtures/answers.json";
import { accepts, answered } from "./answers";
import type { ChoiceBlock } from "./model";

test.each(list)("$typed for $answers: $is", ({ answers, typed, is }) => {
  expect(accepts(answers, typed)).toBe(is);
});

test("takes the first option that is offered and accepts it, and any other answer after that", () => {
  const block: ChoiceBlock = {
    type: "choice",
    id: "blk_a",
    typed: true,
    options: [
      { id: "opt_other", text: "", anyOther: true },
      { id: "opt_hidden", text: "bell" },
      { id: "opt_bell", text: "bell, {itm_bell}" },
    ],
  };
  const answer = (typed: string, offered = ["opt_other", "opt_bell"]) =>
    answered(block, offered, typed, ({ text }) => text.replace("{itm_bell}", "3"))?.id;
  expect([answer("Bell"), answer("3"), answer("drum")]).toEqual(["opt_bell", "opt_bell", "opt_other"]);
  expect([answer(" "), answer("drum", ["opt_bell"])]).toEqual([undefined, undefined]);
});
