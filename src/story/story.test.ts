import { produce } from "immer";
import { describe as suite, expect, it } from "vitest";
import { readProject, samples } from "../test/samples";
import { arrange, cardHeight, cardWidth, freeSpot, placeAll, type Position } from "./arrange";
import { describe } from "./describe";
import { exits, setExit } from "./links";
import type { Project } from "./model";
import { scenesUsing, searchScenes } from "./usage";

const every = readProject(samples["every feature"]);
const linear = readProject(samples.linear);

function overlaps(project: Project, places: Map<string, Position>): string[] {
  const all = [...places];
  return all.flatMap(([a, at], index) =>
    all.slice(index + 1).flatMap(([b, other]) => {
      const apart =
        at.x + cardWidth <= other.x ||
        other.x + cardWidth <= at.x ||
        at.y + cardHeight(project.scenes[a]!) <= other.y ||
        other.y + cardHeight(project.scenes[b]!) <= at.y;
      return apart ? [] : [`${a} and ${b}`];
    }),
  );
}

suite("Ways out of a scene", () => {
  it("lists options, branches and what comes last", () => {
    expect(exits(every.scenes["scn_harbour"]!).map((e) => [e.id, e.to])).toEqual([
      ["opt_lantern", "continue"],
      ["opt_wrong", "continue"],
      ["opt_dive", { scene: "scn_vault" }],
      ["opt_wait", "continue"],
      ["opt_go", "leave"],
      ["opt_todo", "unset"],
      ["next", "leave"],
    ]);
    expect(exits(every.scenes["scn_vault"]!).map((e) => e.id)).toEqual([
      "brn_a",
      "brn_b",
      "brn_c",
      "blk_6:otherwise",
      "out_a",
      "out_b",
      "blk_9",
      "next",
    ]);
  });

  it("leaves out the end when play never gets there", () => {
    expect(exits(linear.scenes["scn_carriage"]!).map((e) => e.id)).toEqual(["opt_truth", "opt_lie"]);
  });

  it("points each of them somewhere else", () => {
    for (const [id, scene] of Object.entries(every.scenes)) {
      for (const exit of exits(scene)) {
        const next = produce(every, (p) => setExit(p, id, exit.id, { scene: "scn_end" }));
        const after = exits(next.scenes[id]!);
        expect(after.find((e) => e.id === exit.id)!.to).toEqual({ scene: "scn_end" });
      }
    }
  });
});

suite("What uses something", () => {
  it("tells checking from changing", () => {
    expect([...scenesUsing(every, "itm_key")]).toEqual([["scn_harbour", "Changes, checks"]]);
    expect([...scenesUsing(every, "stt_nerve")]).toEqual([
      ["scn_harbour", "Changes"],
      ["scn_vault", "Checks"],
    ]);
    expect(scenesUsing(every, "npc_keeper").get("scn_harbour")).toBe("Speaks");
    expect(scenesUsing(every, "are_harbour").get("scn_harbour")).toBe("Set here");
    expect(scenesUsing(every, "chp_one").get("scn_harbour")).toBe("Part of it");
    expect(scenesUsing(every, "flg_storm").size).toBe(0);
  });

  it("finds words anywhere in the script", () => {
    expect([...searchScenes(every, "NEVER again").keys()]).toEqual(["scn_harbour"]);
    expect([...searchScenes(every, "walk away").keys()]).toEqual(["scn_harbour"]);
    expect(searchScenes(every, "scn_harbour").size).toBe(0);
    expect(searchScenes(every, "  ").size).toBe(0);
  });
});

suite("Conditions in words", () => {
  it("reads like the condition builder", () => {
    const when = every.scenes["scn_vault"]!.open!.when!;
    expect(describe(when, every)).toBe(
      "2 of (Mend the nets completed, Flooded vault unlocked, Mara alive) and " +
        "(Mara in Flooded vault or Nerve < 9)",
    );
  });
});

suite("Places on the map", () => {
  for (const [name, folder] of Object.entries(samples)) {
    it(`never puts one scene over another: ${name}`, () => {
      const project = readProject(folder);
      const places = arrange(project);
      expect(places.size).toBe(Object.keys(project.scenes).length);
      expect(overlaps(project, places)).toEqual([]);
      expect(overlaps(project, new Map(Object.entries(project.layout.scenes)))).toEqual([]);
    });
  }

  it("reads from left to right", () => {
    const places = arrange(linear);
    for (const [id, scene] of Object.entries(linear.scenes)) {
      for (const { to } of exits(scene)) {
        if (typeof to === "object") {
          expect(places.get(to.scene)!.x).toBeGreaterThan(places.get(id)!.x);
        }
      }
    }
  });

  it("copes with stories that go around in circles, and very long ones", () => {
    const scenes = Object.fromEntries(
      Array.from({ length: 5000 }, (_, i) => [
        `scn_${i}`,
        { name: `${i}`, blocks: [], next: { scene: `scn_${(i + 1) % 5000}` } },
      ]),
    );
    const project = { ...linear, settings: { format: 1, name: "" }, scenes, layout: { scenes: {} } };
    const places = arrange(project);
    expect(places.size).toBe(5000);
    expect(new Set([...places.values()].map(({ x, y }) => `${x},${y}`)).size).toBe(5000);
  });

  it("only places what has no place", () => {
    expect(placeAll(linear)).toBe(linear);
    const { scn_dawn: _, ...rest } = linear.layout.scenes;
    const placed = placeAll({ ...linear, layout: { scenes: rest } });
    expect(placed.layout.scenes).toMatchObject(rest);
    expect(overlaps(placed, new Map(Object.entries(placed.layout.scenes)))).toEqual([]);
  });

  it("finds room for new scenes", () => {
    let project = linear;
    for (let i = 0; i < 6; i++) {
      const spot = freeSpot(project, "scn_platform");
      project = {
        ...project,
        scenes: { ...project.scenes, [`scn_new${i}`]: { name: "", blocks: [] } },
        layout: { scenes: { ...project.layout.scenes, [`scn_new${i}`]: spot } },
      };
    }
    expect(overlaps(project, new Map(Object.entries(project.layout.scenes)))).toEqual([]);
  });
});
