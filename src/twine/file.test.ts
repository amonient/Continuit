import { describe, expect, it } from "vitest";
import { readTwine, readTwineFiles } from "./file";

const html = `<!DOCTYPE html><html><body><tw-story></tw-story>
<tw-storydata name="The &quot;Mill&quot;" startnode="2" creator="Twine" format="Harlowe" format-version="3.3.9" hidden>
<style role="stylesheet" id="twine-user-stylesheet" type="text/twine-css">p { color: red }</style>
<script role="script" id="twine-user-script" type="text/twine-javascript">SCRIPT</script>
<tw-passagedata pid="1" name="Yard" tags="night cold" position="100,250" size="100,100">Mud &amp;amp; rain.</tw-passagedata>
<tw-passagedata pid="2" name="Gate" tags="" position="100,100" size="100,100">[[Go in-&gt;Yard]]</tw-passagedata>
</tw-storydata></body></html>`;

describe("Twine files", () => {
  it("reads a published story", () => {
    expect(readTwine(html.replace("SCRIPT", ""))).toEqual([
      {
        name: 'The "Mill"',
        format: "Harlowe 3.3.9",
        start: "Gate",
        hasScript: false,
        passages: [
          { name: "Yard", tags: ["night", "cold"], text: "Mud &amp; rain.", position: { x: 100, y: 250 } },
          { name: "Gate", tags: [], text: "[[Go in->Yard]]", position: { x: 100, y: 100 } },
        ],
      },
    ]);
    expect(readTwine(html.replace("SCRIPT", "alert(1)"))[0]!.hasScript).toBe(true);
  });

  it("finds every story in an archive", () => {
    expect(readTwine(html + html.replace("The &quot;Mill&quot;", "Two"))).toHaveLength(2);
  });

  it("reads Twee, with its tags, places and escapes", () => {
    const twee = [
      ":: StoryTitle",
      "Tunnels",
      "",
      ":: StoryData",
      '{ "format": "SugarCube", "format-version": "2.36.1", "start": "Shaft" }',
      "",
      ':: Shaft \\[deep\\] [dark wet] {"position":"25,50","size":"100,100"}',
      "Down.",
      "\\:: not a passage",
      "",
      "",
      ":: Look [script]",
      "code()",
      ":: Paint [stylesheet]",
      "p {}",
      "::Shaft",
      "Two\r\nlines",
    ].join("\n");
    const [story] = readTwine(twee);
    expect(story).toEqual({
      name: "Tunnels",
      format: "SugarCube 2.36.1",
      start: "Shaft",
      hasScript: true,
      passages: [
        { name: "Shaft [deep]", tags: ["dark", "wet"], text: "Down.\n:: not a passage", position: { x: 25, y: 50 } },
        { name: "Shaft", tags: [], text: "Two\nlines", position: undefined },
      ],
    });
  });

  it("joins Twee that is in several files", () => {
    const [story, ...more] = readTwineFiles([":: Start\nOne", ":: StoryTitle\nBoth\n\n:: Two\nTwo"]);
    expect(more).toEqual([]);
    expect(story!.name).toBe("Both");
    expect(story!.start).toBe("Start");
    expect(story!.passages.map((passage) => passage.name)).toEqual(["Start", "Two"]);
  });

  it("reads what Twine 1 made, and the JSON of other tools", () => {
    const old = `<div id="storeArea"><div tiddler="StoryTitle">Old</div>
      <div tiddler="Start" tags="a" twine-position="10,20">One\\nTwo</div></div>`;
    expect(readTwine(old)).toMatchObject([
      { name: "Old", start: "Start", passages: [{ name: "Start", text: "One\nTwo", position: { x: 10, y: 20 } }] },
    ]);
    const json = { name: "J", format: "Harlowe", start: "A", passages: [{ name: "A", tags: [], text: "Hi" }] };
    expect(readTwine(JSON.stringify(json))).toMatchObject([{ name: "J", start: "A", passages: [{ text: "Hi" }] }]);
  });

  it("knows a page from Twee, whatever its lines begin with", () => {
    const old = `<div id="storeArea"><div tiddler="Start">One\n:: Two</div></div>`;
    expect(readTwineFiles([old])).toMatchObject([{ passages: [{ name: "Start", text: "One\n:: Two" }] }]);
    const twee = ':: Start\nA sign: <b id="store-area">Store</b>';
    expect(readTwineFiles([twee])).toMatchObject([{ passages: [{ name: "Start" }] }]);
  });

  it("finds nothing in other files", () => {
    for (const text of ["", "Just text", "<html><body>Hi</body></html>", "{}", "{ broken"]) {
      expect(readTwine(text)).toEqual([]);
    }
  });
});
