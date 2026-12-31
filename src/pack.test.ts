import { expect, it } from "vitest";
import { pack } from "./pack";
import { readProject, samples } from "./test/samples";

const unpack = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));

it("packs a project like ordinary JSON, before and after a change", () => {
  for (const sample of Object.values(samples)) {
    const project = readProject(sample);
    const args = { path: 'C:\\Stories\\"Ünï"', overwrite: false };
    expect(unpack(pack(args, project))).toEqual({ ...args, project });
    const [id, scene] = Object.entries(project.scenes)[0]!;
    const next = { ...project, scenes: { ...project.scenes, [id]: { ...scene, name: "New" } } };
    expect(unpack(pack({}, next))).toEqual({ project: next });
  }
});

it("packs an empty project", () => {
  const project = { ...readProject(samples.linear), scenes: {} };
  expect(unpack(pack({}, project))).toEqual({ project });
});
