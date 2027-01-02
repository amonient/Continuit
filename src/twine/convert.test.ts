import { describe, expect, it } from "vitest";
import type { Condition } from "../story/model";
import { outline } from "../test/outline";
import { importTwine } from "./convert";
import { readTwine } from "./file";

function imported(format: string, passages: string) {
  const data = `:: StoryData\n{"format":"${format}","start":"Start"}\n\n`;
  return importTwine(readTwine(data + passages)[0]!, "Test");
}

/** The scenes and what they need, with what did not carry over at the end. */
function read(format: string, passages: string): string[] {
  const { project, left } = imported(format, passages);
  return [
    ...outline(project).split("\n"),
    ...left.map(({ why, code }) => `left: ${why}, ${code}`),
  ];
}

const harlowe = (passages: string) => read("Harlowe", passages);
const sugarcube = (passages: string) => read("SugarCube", passages);
const chapbook = (passages: string) => read("Chapbook", passages);
const snowman = (passages: string) => read("Snowman", passages);

describe("Text and links", () => {
  it("makes a line of each paragraph, and options of the links", () => {
    expect(harlowe(":: Start\nA mill.\nIt is //old//.\n\nIt has a [[door->Hall]].\n\n[[Knock->Hall]] or [[wait<-Start]]\n[[Start]]\n\n:: Hall\n(empty)")).toEqual([
      "# Start (start)",
      '"A mill. / It is *old*."',
      '"It has a door."',
      "* door -> Hall",
      "* Knock -> Hall",
      "* Start -> unset",
      "* Start -> Start",
      "# Hall",
      '"(empty)"',
      "-> ending",
      "left: missing, [[wait<-Start]]",
    ]);
  });

  it("keeps passages that have the same name", () => {
    const passages = ":: Start\n[[Hall]]\n\n:: Hall\nOne.\n\n:: Hall (2)\nOther.\n\n:: Hall\nTwo.\n\n:: Hall\nTwo.";
    expect(harlowe(passages)).toEqual([
      "# Start (start)",
      "* Hall -> Hall",
      "# Hall (3)",
      '"One."',
      "-> ending",
      "# Hall (2)",
      '"Other."',
      "-> ending",
      "# Hall",
      '"Two."',
      "-> ending",
      "left: double, Hall",
    ]);
    const { project, left } = imported("Harlowe", passages);
    expect(project.scenes[left[0]!.scene!]!.name).toBe("Hall (3)");
  });

  it("follows links as each format does when a name begins with a space", () => {
    const story = readTwine(
      `<tw-storydata name="x" startnode="1" format="FORMAT"><tw-passagedata pid="1" name="Start">[[Go-&gt; Hall]]</tw-passagedata>
      <tw-passagedata pid="2" name="Hall">One</tw-passagedata><tw-passagedata pid="3" name=" Hall">Two</tw-passagedata></tw-storydata>`,
    )[0]!;
    const link = (format: string) => outline(importTwine({ ...story, format }, "Test").project).split("\n")[1];
    expect(link("Harlowe")).toBe("* Go ->  Hall");
    expect(link("Chapbook")).toBe("* Go ->  Hall");
    expect(link("SugarCube")).toBe("* Go -> Hall");
  });

  it("keeps signs that mean something here as they were", () => {
    const { project } = imported("Harlowe", ":: Start\nIt costs 5 * 2 {coins}. ''Now**''");
    const [block] = Object.values(project.scenes)[0]!.blocks;
    expect(block).toMatchObject({ text: "It costs 5 \\* 2 coins. **Now\\*\\***" });
  });

  it("reads bold and italic in every format", () => {
    const line = '"**b** *i* ***x***"';
    expect(harlowe(":: Start\n''b'' //i// ***x***")).toContain(line);
    expect(harlowe(":: Start\n**b** *i* <b><i>x</i></b>")).toContain(line);
    expect(sugarcube(":: Start\n''b'' //i// ''//x//''")).toContain(line);
    expect(chapbook(":: Start\n__b__ _i_ **_x_**")).toContain(line);
    expect(snowman(":: Start\n**b** *i* <strong><em>x</em></strong>")).toContain(line);
  });

  it("leaves out comments and how things look", () => {
    expect(harlowe(':: Start\n<!-- no -->(font: "Arial")[One] (text-colour: red)[two].')).toContain('"One two."');
    expect(sugarcube(":: Start\n/* no */One /% no %/<span class=\"x\">two</span> @@color:red;three@@")).toContain('"One two three"');
    expect(chapbook(":: Start\n[note to self]\nNo\n\n[align center]\nOne")).toContain('"One"');
  });

  it("keeps unclosed and unknown signs as text", () => {
    for (const text of ["He said (or: not", "A [ b", "1 < 2 and 3 > 2", "a // b", "''", "$5 and _"]) {
      expect(harlowe(`:: Start\n${text}`)).toContain(`"${text}"`);
    }
    expect(sugarcube(":: Start\nA << b, $$5 and https://x.y/z")).toContain('"A << b, $5 and https://x.y/z"');
  });
});

describe("Values", () => {
  it("makes flags and stats, which begin at what the first passage sets", () => {
    expect(
      harlowe(":: Start\n(set: $gold to 10, $key to true)You have $gold.\n[[Buy]]\n\n:: Buy\n(set: $gold to it - 4)(if: $gold >= 5 and not $key)[Fine.]"),
    ).toEqual([
      "flag key, on",
      "stat gold -4 to 10, from 10",
      "# Start (start)",
      '"You have {gold}."',
      "* Buy -> Buy",
      "# Buy",
      "! gold - 4",
      '"Fine." if (gold >= 5 and not key)',
      "-> ending",
    ]);
  });

  it("sets them again when the first passage comes back", () => {
    expect(harlowe(":: Start\n(set: $gold to 3)\n[[Again->Start]]")).toEqual([
      "stat gold 0 to 10, from 0",
      "# Start (start)",
      "! gold - 10, gold + 3",
      "* Again -> Start",
    ]);
  });

  it("starts with what StoryInit sets", () => {
    const lines = sugarcube(
      ":: StoryInit\n<<set $hp = 7; $name to 'Ann'; $bag to ['rope']>><<set $p to {brave: true}>>\n\n:: Start\n$name: $hp. <<if $p.brave>>Brave.<</if>><<if $bag.includes('rope')>>Rope.<</if>>",
    );
    expect(lines.slice(0, 3)).toEqual(["flag p.brave, on", "item rope, has it", "stat hp 0 to 10, from 7"]);
    expect(lines).toContain('"Ann: {hp}."');
    expect(lines.filter((line) => line.startsWith("left"))).toEqual([]);
  });

  it("keeps a word or a list as a flag for each", () => {
    expect(
      harlowe(
        ':: Start\n(set: $job to "spy")(set: $seen to it + (a: "cat"))(if: $job is "spy" or "thief")[Sly.](if: $seen contains "cat")[Meow.](if: $job is not "spy")[No.]\n[[Start]]',
      ).slice(0, 8),
    ).toEqual([
      "flag job: spy",
      "flag job: thief",
      "flag seen: cat",
      "# Start (start)",
      "! job: thief = false, job: spy = true, seen: cat = true",
      '"Sly." if (job: spy or job: thief)',
      '"Meow." if seen: cat',
      '"No." if not job: spy',
    ]);
  });

  it("knows a word that is only ever compared through something that never changes", () => {
    const passages =
      ':: StoryInit\n<<set $secret to "thief">><<set $job to "">>\n\n' +
      ':: Start\n<<set $job to "spy">>\n<<if $job is $secret>>It is you.<</if>>\n\n<<if "master " + $secret isnot $job>>Not yet.<</if>>';
    const { project, left } = imported("SugarCube", passages);
    expect(left).toEqual([]);
    expect(project.world.flags.map(({ name }) => name).sort()).toEqual(["job: master thief", "job: spy", "job: thief"]);
    const flag = (word: string) => project.world.flags.find(({ name }) => name === `job: ${word}`)!.id;
    const lines = Object.values(project.scenes)[0]!.blocks.filter((block) => block.type === "dialogue");
    expect(lines.map(({ text, when }) => [text, when])).toEqual([
      ["It is you.", { type: "flag", flag: flag("thief"), is: true }],
      ["Not yet.", { type: "flag", flag: flag("master thief"), is: false }],
    ]);
  });

  it("keeps numbers between limits of their own", () => {
    expect(
      sugarcube(":: Start\n[[A|Start][$hp to Math.max(0, $hp - 3)]]\n[[B|B]]\n\n:: B\n<<set $hp to Math.min(20, $hp + 5)>><<if $hp > 30>>Odd.<</if>>"),
    ).toEqual([
      "stat hp 0 to 30, from 0",
      "# Start (start)",
      "* A -> Start (hp - 3)",
      "* B -> B",
      "# B",
      "! hp + 5",
      "! hp - 30, hp + 20 if hp > 20",
      '"Odd." if hp > 30',
      "-> ending",
    ]);
  });

  it("takes away what has a minus before it", () => {
    const lines = sugarcube(":: Start\n[[Hall]]\n\n:: Hall\n<<set $hp += -$cost>>\n[[Start]]\n\n:: StoryInit\n<<set $cost to 2>>");
    expect(lines).toContain("! hp - 2");
  });

  it("turns a flag around", () => {
    const lines = sugarcube(":: Start\n<<set $on to !$on>><<if $on>>On.<</if>>\n[[Start]]");
    expect(lines.slice(3, 7)).toEqual([
      "! on: next = false",
      "! on: next = true if not on",
      "! on = false",
      "! on = true if on: next",
    ]);
  });

  it("lists what it cannot do, and leaves the rest of the change alone", () => {
    const lines = sugarcube(
      ":: Start\n<<set $a to 1, $b to random(1, 100), $c to $a + $d>>You have $b, and <<= $a * 2>>.<<if $a gt $d>>More.<</if>>\n[[Start]]",
    );
    expect(lines).toContain("! a - 10, a + 1");
    expect(lines).toContain('"You have $b, and $a \\* 2."');
    expect(lines).toContain('"More." if $a gt $d');
    expect(lines.filter((line) => line.startsWith("left"))).toEqual([
      "left: random, $b to random(1, 100)",
      "left: change, $c to $a + $d",
      "left: value, $b",
      "left: value, $a * 2",
      "left: condition, $a gt $d",
    ]);
  });
});

describe("Conditions", () => {
  /** The lines of a passage that has only text. */
  const says = (text: string) => sugarcube(`:: Start\n${text}`).filter((line) => line.startsWith('"'));

  it("makes words that vary of what depends on something in a sentence", () => {
    expect(harlowe(":: Start\nThe door is (if: $open)[open](else:)[shut].")).toEqual([
      "flag open",
      "# Start (start)",
      '"The door is {open if open | shut}."',
      "-> ending",
    ]);
    expect(says("It is <<if $a>>one<<elseif $b>>''two''<<else>>''three''<</if>> now.")).toEqual([
      '"It is {one if a | **two** if b | **three**} now."',
    ]);
    expect(says("You <<if $a>>see <<if $b>>two<<else>>one<</if>> <</if>>go.")).toEqual([
      '"You {see two  if (a and b) | see one  if a | }go."',
    ]);
  });

  it("leaves no double spaces where there is nothing to say", () => {
    expect(says("You have <<if $a>>old<</if>> boots.")).toEqual(['"You have {old  if a | }boots."']);
    expect(says("You wait <<if $a>>again<</if>>")).toEqual(['"You wait{ again if a | }"']);
    expect(says("<<if $a>>Well,<</if>> come in.")).toEqual(['"{Well,  if a | }come in."']);
  });

  it("says the same as Twine, whatever holds", () => {
    const parts = ["", " ", "<<if $a>>x<</if>>", "<<if $b>>y <</if>>", "<<if $a>> z<<else>>w<</if>>", "<<if $b>><<if $a>>u<</if>> <</if>>", ", and"];
    let compared = 0;
    for (const one of parts) for (const two of parts) for (const three of parts) for (const end of ["go", " go", ""]) {
      const text = `You ${one}${two}${three}${end}`;
      const { project } = imported("SugarCube", `:: Start\n${text}`);
      const flag = (name: string) => project.world.flags.find((f) => f.name === name)?.id;
      for (const a of [true, false]) for (const b of [true, false]) {
        const on = new Map([[flag("a"), a], [flag("b"), b]]);
        const holds = (when?: Condition): boolean => {
          if (!when) return true;
          if (when.type === "all") return when.of.every(holds);
          if (when.type === "flag") return on.get(when.flag) === when.is;
          throw Error(when.type);
        };
        const said = Object.values(project.scenes)[0]!.blocks.flatMap((block) => {
          if (block.type !== "dialogue" || !holds(block.when)) return [];
          return block.text.replace(/\{(\w+)\}/g, (_, id: string) => {
            const wording = project.world.wordings.find((w) => w.id === id)!;
            return (wording.cases!.find((c) => holds(c.when)) ?? wording).text ?? "";
          });
        });
        const inTwine = text
          .replaceAll("<<if $b>><<if $a>>u<</if>> <</if>>", b ? `${a ? "u" : ""} ` : "")
          .replaceAll("<<if $a>> z<<else>>w<</if>>", a ? " z" : "w")
          .replaceAll("<<if $a>>x<</if>>", a ? "x" : "")
          .replaceAll("<<if $b>>y <</if>>", b ? "y " : "");
        // Twine has two spaces in a row too where conditions next to each other say nothing.
        const tidy = (words: string) => words.replace(/ {2,}/g, " ").trim();
        expect(tidy(said.join("")), text).toBe(tidy(inTwine));
        compared++;
      }
    }
    expect(compared).toBe(4116);
  });

  it("uses the same words again, and names them by what they say", () => {
    const { project } = imported("SugarCube", ":: Start\nA <<if $a>>b<<else>>c<</if>> d.\n\nE <<if $a>>b<<else>>c<</if>> f.");
    expect(project.world.wordings.map(({ name }) => name)).toEqual(["b or c"]);
  });

  it("writes a sentence once for each way it can go when all of it depends on something", () => {
    expect(says("<<if $a>>she waves<<else>>she leaves<</if>>")).toEqual(['"she waves" if a', '"she leaves" if not a']);
  });

  it("keeps whole sentences apart", () => {
    expect(sugarcube(":: Start\nHi. <<if $a>>One.<<elseif $b>>Two.<<else>>Three.<</if>> Bye.")).toEqual([
      "flag a",
      "flag b",
      "# Start (start)",
      '"Hi."',
      '"One." if a',
      '"Two." if (not a and b)',
      '"Three." if (not a and not b)',
      '"Bye."',
      "-> ending",
    ]);
  });

  it("remembers an answer that changes on the way", () => {
    expect(harlowe(":: Start\n(if: $key)[You use it. (set: $key to false) It breaks.](else:)[Locked.]")).toEqual([
      "flag key",
      "flag Start: $key",
      "# Start (start)",
      "! Start: $key = false",
      "! Start: $key = true if key",
      '"You use it." if Start: $key',
      "! key = false if Start: $key",
      '"It breaks." if Start: $key',
      '"Locked." if not Start: $key',
      "-> ending",
    ]);
  });

  it("knows whether the player was somewhere before", () => {
    const text = (test: string) => harlowe(`:: Start\n(if: ${test})[Yes.]\n[[Hall]]\n\n:: Hall\n[[Start]]`)[1];
    expect(text("visits is 1")).toBe('"Yes." if not played Start');
    expect(text("visits > 1")).toBe('"Yes." if played Start');
    expect(text('(history:) contains "Hall"')).toBe('"Yes." if played Hall');
    expect(sugarcube(':: Start\n<<if visited("Hall")>>Yes.<</if>>\n[[Hall]]\n\n:: Hall\nHi')[1]).toBe('"Yes." if played Hall');
    // Twine counts the visit that is going on.
    expect(text("visits is 3")).toBe('"Yes." if played Start == 2');
    expect(text("3 > visits")).toBe('"Yes." if played Start < 2');
    expect(text("not (visits >= 3)")).toBe('"Yes." if played Start < 2');
    expect(text("visits > 1.5")).toBe('"Yes." if played Start');
    expect(harlowe(":: Start\n(if: visits > 2.5)[Yes.]")).toContain("left: condition, visits > 2.5");
    expect(sugarcube(':: Start\n<<if visited("Hall") gt 2>>Yes.<</if>>\n[[Hall]]\n\n:: Hall\nHi')[1]).toBe('"Yes." if played Hall > 2');
  });

  it("leaves a flag in place of a condition it cannot read", () => {
    expect(harlowe(":: Start\n(if: (random: 1,$x) is 1)[Heads.](else:)[Tails.]")).toEqual([
      "flag (random: 1,$x) is 1",
      "# Start (start)",
      '"Heads." if (random: 1,$x) is 1',
      '"Tails." if not (random: 1,$x) is 1',
      "-> ending",
      "left: condition, (random: 1,$x) is 1",
    ]);
  });

  it("reads the comparisons of each format", () => {
    const words = ["is", "eq", "==", "===", "gte", ">=", "neq", "isnot", "lt"];
    const signs = ["==", "==", "==", "==", ">=", ">=", "!=", "!=", "<"];
    words.forEach((word, index) => {
      expect(sugarcube(`:: Start\n<<if $n ${word} 3>>Yes.<</if>>`)[2]).toBe(`"Yes." if n ${signs[index]} 3`);
    });
    expect(sugarcube(":: Start\n<<if -$n gt 3>>Yes.<</if>>")[2]).toBe('"Yes." if n < -3');
    expect(sugarcube(":: Start\n<<if 3 is -$n>>Yes.<</if>>")[2]).toBe('"Yes." if n == -3');
    expect(sugarcube(":: Start\n<<if $n is -2>>Yes.<</if>>")[2]).toBe('"Yes." if n == -2');
    expect(harlowe(":: Start\n(if: -$n is > 2 and < 5)[Yes.]")[2]).toBe('"Yes." if (n < -2 and n > -5)');
    expect(harlowe(":: Start\n(if: $n is > 2 and < 5)[Yes.]")[2]).toBe('"Yes." if (n > 2 and n < 5)');
    expect(chapbook(":: Start\n[if n > 2 || !(n !== 1)]\nYes.")[2]).toBe('"Yes." if (n > 2 or n == 1)');
  });
});

describe("Questions that the player types an answer to", () => {
  const asks = [
    '"A gate. Password?"',
    "* types lantern -> continue (word: lantern = true)",
    "* types anything else -> continue (word: lantern = false)",
    "* Say it -> Gate",
  ];
  const gate = ["# Gate", '"It opens." if word: lantern', '"It stays shut." if not word: lantern', "-> ending"];

  it("knows the answers from what the story compares them with", () => {
    const after = (is: string) => `\n\n[[Say it->Gate]]\n\n:: Gate\n(if: $word is ${is})[It opens.](else:)[It stays shut.]`;
    const all = ["flag word: lantern", "# Start (start)", ...asks, ...gate];
    expect(harlowe(`:: Start\nA gate. Password?\n(input-box: bind $word)${after('"lantern"')}`)).toEqual(all);
    expect(
      sugarcube(
        ':: Start\nA gate. Password?\n<<textbox "$word" "">>\n\n[[Say it->Gate]]\n\n:: Gate\n<<if $word is "lantern">>It opens.<<else>>It stays shut.<</if>>',
      ),
    ).toEqual(all);
    expect(
      chapbook(":: Start\nA gate. Password?\n{text input for: 'word'}\n\n[[Say it->Gate]]\n\n:: Gate\n[if word === 'lantern']\nIt opens.\n[else]\nIt stays shut."),
    ).toEqual(expect.arrayContaining(["# Start (start)", ...asks]));
  });

  it("makes one answer of words that only differ in capitals, and keeps commas", () => {
    expect(
      harlowe(':: Start\n(input-box: bind $w)[[Go->Hall]]\n\n:: Hall\n(if: $w is "Yes" or $w is "yes")[A](if: $w is "no, sir")[B]').slice(3, 8),
    ).toEqual([
      "# Start (start)",
      "* types Yes -> continue (w: Yes = true, w: yes = true, w: no, sir = false)",
      "* types no\\, sir -> continue (w: Yes = false, w: yes = false, w: no, sir = true)",
      "* types anything else -> continue (w: Yes = false, w: yes = false, w: no, sir = false)",
      "* Go -> Hall",
    ]);
  });

  it("goes on to the passage that a text box leads to", () => {
    expect(
      sugarcube(':: Start\n<<textbox "$w" "" "Hall">>\n\n:: Hall\n<<if $w is "bell">>Ding.<</if>>').slice(1, 5),
    ).toEqual([
      "# Start (start)",
      "* types bell -> continue (w: bell = true)",
      "* types anything else -> continue (w: bell = false)",
      "* Go on -> Hall",
    ]);
  });

  it("remembers what is only shown", () => {
    const all = [
      "answer name, Ash until then",
      "# Start (start)",
      '"Your name?"',
      "* types anything else, kept as name -> continue",
      "* Go -> Hall",
      "# Hall",
      '"Hello, *{name}*."',
      "-> ending",
    ];
    expect(harlowe(':: Startup [startup]\n(set: $name to "Ash")\n\n:: Start\nYour name?\n(input-box: bind $name)[[Go->Hall]]\n\n:: Hall\nHello, //$name//.')).toEqual(all);
    expect(sugarcube(':: StoryInit\n<<set $name to "Ash">>\n\n:: Start\nYour name?\n<<textbox "$name" "Ash">>\n[[Go->Hall]]\n\n:: Hall\nHello, //$name//.')).toEqual(all);
    // Something else says what it is as well, so it is not that simple.
    expect(
      harlowe(':: Start\n(input-box: bind $n)[[Go->Hall]]\n\n:: Hall\n(set: $n to "Bo")Hi $n.').filter((line) => line.startsWith("left")),
    ).toHaveLength(3);
  });

  it("leaves out what has no answers, is picked, or is only sometimes asked", () => {
    const left = (passages: string) => harlowe(passages).filter((line) => /^left|types/.test(line));
    const after = "[[Go->Hall]]\n\n:: Hall\n";
    expect(left(`:: Start\n(input-box: bind $n)${after}(if: $n is > 3)[Hi.]`)).toEqual(["left: input, (input-box: bind $n)"]);
    expect(left(`:: Start\n(dropdown: bind $w, "a", "b")${after}(if: $w is "a")[A]`)).toEqual([
      'left: input, (dropdown: bind $w, "a", "b")',
    ]);
    expect(left(`:: Start\n(if: visits > 1)[(input-box: bind $w)]${after}(if: $w is "a")[A] [[Start]]`)).toEqual([
      "left: input, (input-box: bind $w)",
    ]);
  });
});

describe("Chance", () => {
  it("rolls for a condition, and remembers how it went", () => {
    expect(harlowe(":: Start\n(if: (random: 1,10) <= 3)[Heads.](else:)[Tails.]")).toEqual([
      "flag Start: (random: 1,10) <= 3",
      "# Start (start)",
      "% chance",
      "% 30 -> continue (Start: (random: 1,10) <= 3 = true)",
      "% 70 -> continue (Start: (random: 1,10) <= 3 = false)",
      '"Heads." if Start: (random: 1,10) <= 3',
      '"Tails." if not Start: (random: 1,10) <= 3',
      "-> ending",
    ]);
    // The rest of a condition stays as it is.
    expect(sugarcube(":: Start\n<<if $key and Math.random() < 0.5>>Yes.<</if>>").at(-2)).toBe(
      '"Yes." if (key and Start: $key and Math.random() < 0.5)',
    );
  });

  it("sets a value to whatever comes up", () => {
    expect(sugarcube(":: Hall\n<<if $hp > 2>><<set $hp -= random(1, 2)>><</if>>[[Hall]]")).toEqual([
      "stat hp -2 to 10, from 0",
      "# Hall",
      "% chance if hp > 2",
      "% 50 -> continue (hp - 1)",
      "% 50 -> continue (hp - 2)",
      "* Hall -> Hall",
    ]);
    expect(sugarcube(':: Hall\n<<set $who to either("Ann", "Bo")>><<if $who is "Bo">>Hi.<</if>>\n[[Hall]]').slice(3, 7)).toEqual([
      "% chance",
      "% 50 -> continue (who: Bo = false, who: Ann = true)",
      "% 50 -> continue (who: Ann = false, who: Bo = true)",
      '"Hi." if who: Bo',
    ]);
  });

  it("goes to one of several passages", () => {
    const more = "\n\n:: A\nHi\n\n:: B\nHo";
    expect(harlowe(`:: Start\nRun! (goto: (either: "A","A","A","B"))${more}`).slice(0, 5)).toEqual([
      "# Start (start)",
      '"Run!"',
      "% chance",
      "% 75 -> A",
      "% 25 -> B",
    ]);
    // After a click, it is decided in a scene in between.
    const lines = sugarcube(`:: Start\n[[Run|either("A", "B")]]${more}`);
    expect(lines.slice(0, 2)).toEqual(["# Start (start)", "* Run -> Start: Run"]);
    const at = lines.indexOf("# Start: Run");
    expect(lines.slice(at, at + 4)).toEqual(["# Start: Run", "% chance", "% 50 -> A", "% 50 -> B"]);
  });

  it("makes random words of texts that are as likely as each other", () => {
    expect(harlowe(':: Start\nIt is (either: "hot","*cold*","wet").')).toEqual([
      "# Start (start)",
      '"It is {random: hot | \\*cold\\* | wet}."',
      "-> ending",
    ]);
  });

  it("remembers what came up when some texts come up more often", () => {
    expect(harlowe(':: Start\nIt is (either: "hot","hot","cold","wet").')).toEqual([
      "flag Start: hot",
      "flag Start: cold",
      "# Start (start)",
      "% chance",
      "% 50 -> continue (Start: hot = true, Start: cold = false)",
      "% 25 -> continue (Start: hot = false, Start: cold = true)",
      "% 25 -> continue (Start: hot = false, Start: cold = false)",
      '"It is {hot if Start: hot | cold if Start: cold | wet}."',
      "-> ending",
    ]);
    expect(sugarcube(":: Start\nYou see <<= random(1, 50)>> birds.")).toContain("left: random, random(1, 50)");
  });
});

describe("Moving on", () => {
  it("goes on by itself, after a look at the conditions", () => {
    expect(harlowe(':: Start\n(if: $hp < 1)[(go-to: "End")](else-if: $hp < 5)[(go-to: "Start")](else:)[(goto: "Mid")]\n\n:: Mid\nHi (goto: "End")\n\n:: End\nBye')).toEqual([
      "stat hp 0 to 10, from 0",
      "# Start (start)",
      "? -> End if hp < 1",
      "? -> Start if hp < 5",
      "? -> Mid",
      "# Mid",
      '"Hi"',
      "-> End",
      "# End",
      '"Bye"',
      "-> ending",
    ]);
  });

  it("changes values with a click", () => {
    const wanted = ["* Take it -> Hall (gold + 1)"];
    expect(harlowe(':: Start\n(link: "Take it")[(set: $gold to it + 1)(go-to: "Hall")]\n\n:: Hall\nHi')).toEqual(expect.arrayContaining(wanted));
    expect(harlowe(':: Start\n(link-reveal-goto: "Take it", "Hall")[(set: $gold to it + 1)]\n\n:: Hall\nHi')).toEqual(expect.arrayContaining(wanted));
    expect(sugarcube(':: Start\n<<link "Take it" "Hall">><<set $gold += 1>><</link>>\n\n:: Hall\nHi')).toEqual(expect.arrayContaining(wanted));
    expect(sugarcube(":: Start\n<<button [[Take it|Hall]]>><<set $gold++>><</button>>\n\n:: Hall\nHi")).toEqual(expect.arrayContaining(wanted));
    expect(sugarcube(":: Start\n[[Take it|Hall][$gold += 1]]\n\n:: Hall\nHi")).toEqual(expect.arrayContaining(wanted));
  });

  it("puts a scene in between when a click has to look at something", () => {
    expect(harlowe(':: Start\n(link: "Jump")[(if: $brave)[(goto: "Over")](else:)[(goto: "Start")]]\n\n:: Over\nHi')).toEqual([
      "flag brave",
      "# Start (start)",
      "* Jump -> Start: Jump",
      "# Start: Jump",
      "? -> Over if brave",
      "? -> Start",
      "# Over",
      '"Hi"',
      "-> ending",
    ]);
  });

  it("shows more after a click, with the other links still there", () => {
    expect(harlowe(':: Start\n(link: "Look")[A cat. [[Pet it->Hall]]]\n[[Leave->Hall]]\n\n:: Hall\nHi')).toEqual([
      "# Start (start)",
      "* Look -> continue",
      "* Leave -> Hall",
      '"A cat. Pet it"',
      "* Leave -> Hall",
      "* Pet it -> Hall",
      "# Hall",
      '"Hi"',
      "-> ending",
    ]);
  });

  it("lets several of those be clicked in any order", () => {
    expect(sugarcube(':: Start\n<<linkreplace "One">>First.<</linkreplace>> <<linkreplace "Two">>Second. [[Up|Hall]]<</linkreplace>>\n[[Leave|Hall]]\n\n:: Hall\nHi')).toEqual([
      "flag Start: One",
      "flag Start: Two",
      "# Start (start)",
      "! Start: One = false, Start: Two = false",
      "-> Start: links",
      "# Start: links",
      "* One -> Start: One (Start: One = true) if not Start: One",
      "* Two -> Start: Two (Start: Two = true) if not Start: Two",
      "* Leave -> Hall",
      "* Up -> Hall if Start: Two",
      "# Start: One",
      '"First."',
      "-> Start: links",
      "# Start: Two",
      '"Second. Up"',
      "-> Start: links",
      "# Hall",
      '"Hi"',
      "-> ending",
    ]);
  });

  it("goes back when there is only one way that led there", () => {
    const back = "\n\n:: Map\nA map.\n<<return>>";
    expect(sugarcube(`:: Start\n[[Map]]${back}`)).toContain("* Return -> Start");
    const two = sugarcube(`:: Start\n[[Map]] [[Hall]]\n\n:: Hall\n[[Map]]${back}`);
    expect(two).toContain("* Return -> unset");
    expect(two).toContain("left: target, <<return>>");
  });

  it("puts in passages that show inside others", () => {
    expect(chapbook(":: Start\nHi.\n\n{embed passage: 'Sky'}\n\n:: Sky\nBlue.")).toEqual([
      "# Start (start)",
      '"Hi."',
      '"Blue."',
      "-> ending",
    ]);
    // One that shows itself would never end.
    expect(harlowe(':: Start\nHi. (display: "Start")')).toContain("left: code, Start");
  });

  it("does not end a story that could go on in a way it cannot read", () => {
    expect(sugarcube(':: Start\nHi. <<myLink "Hall">>')).toEqual([
      "# Start (start)",
      '"Hi."',
      "-> unset",
      'left: code, <<myLink "Hall">>',
    ]);
  });
});

describe("The four formats", () => {
  it("reads Chapbook", () => {
    expect(
      chapbook(
        ":: Start\nseeds: 3\nopen: false\nconfig.style.page.font: 'Arial'\n--\nYou have {seeds}.\n\n[unless open]\nShut.\n\n[else]\nOpen.\n\n[cont]\n> [[Plant->Bed]]\n\n:: Bed\nseeds: seeds - 1\nopen (seeds === 0): true\n--\n{link to: 'Bed', label: 'More'}",
      ),
    ).toEqual([
      "flag open",
      "stat seeds -1 to 10, from 3",
      "# Start (start)",
      '"You have {seeds}."',
      '"Shut." if not open',
      '"Open." if open',
      "* Plant -> Bed",
      "# Bed",
      "! seeds - 1",
      "! open = true if seeds == 0",
      "* More -> Bed",
    ]);
  });

  it("reads the plain parts of Snowman", () => {
    expect(snowman(":: Start\n<% s.gold = 5; %>You have <%= s.gold %>.\n<% if (x) { go() } %>\n[[On|Start]]")).toEqual([
      "stat gold 0 to 10, from 0",
      "# Start (start)",
      "! gold - 10, gold + 5",
      '"You have {gold}."',
      "* On -> Start",
      "left: code, <% if (x) { go() } %>",
    ]);
  });

  it("tells them apart when the file does not say", () => {
    expect(read("", ":: Start\n<<if $a>>Yes.<</if>>")).toContain('"Yes." if a');
    expect(read("", ":: Start\n(if: $a)[Yes.]")).toContain('"Yes." if a');
    expect(read("", ":: Start\n[if a]\nYes.")).toContain('"Yes." if a');
  });
});

describe("The project", () => {
  it("keeps the map, with room for every scene", () => {
    const place = (x: number, y: number) => `{"position":"${x},${y}"}`;
    const { project } = imported("Harlowe", `:: Start ${place(200, 100)}\n[[A]] [[B]]\n\n:: A ${place(100, 250)}\nA\n\n:: B ${place(250, 250)}\nB`);
    const at = (name: string) => {
      const id = Object.keys(project.scenes).find((id) => project.scenes[id]!.name === name)!;
      return project.layout.scenes[id]!;
    };
    expect(at("A").x).toBeLessThan(at("Start").x);
    expect(at("B").x - at("A").x).toBeGreaterThan(240);
    expect(at("A").y).toBeGreaterThan(at("Start").y);
  });

  it("puts what is left to do in the notes", () => {
    const { project, left, counted } = imported(
      "SugarCube",
      ":: Start [dark]\n<<audio 'wind' play>>Hi.<<set $n += 1>>\n\n:: PassageHeader\nHP: $hp",
    );
    expect(Object.values(project.scenes)[0]!.tags).toEqual([project.world.tags[0]!.id]);
    expect(project.world.tags).toMatchObject([{ name: "dark" }]);
    expect(Object.values(project.scenes)[0]!.notes).toBe(
      [
        "To do by hand, from Twine:",
        "- Shown around every passage: PassageHeader: HP: $hp",
        "- Picture, sound or video: <<audio 'wind' play>>",
      ].join("\n"),
    );
    expect(left.map((one) => one.scene === undefined)).toEqual([true, false]);
    expect(counted).toEqual(["n"]);
  });
});
