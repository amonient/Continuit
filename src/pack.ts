import type { Project, Scene } from "./story/model";

const packed = new WeakMap<Scene, string>();

/**
 * Turns arguments with a whole project into JSON. A scene is a new object after
 * every change, so the text of the others can be kept. That leaves so little to
 * do in a big story that typing does not falter.
 */
export function pack(args: object, { settings, world, scenes, layout }: Project): Uint8Array {
  const all = Object.entries(scenes).map(([id, scene]) => {
    let text = packed.get(scene);
    if (!text) packed.set(scene, (text = JSON.stringify(scene)));
    return `${JSON.stringify(id)}:${text}`;
  });
  const project = `${JSON.stringify({ settings, world, layout }).slice(0, -1)},"scenes":{${all.join()}}}`;
  const start = JSON.stringify({ ...args, project: null }).slice(0, -"null}".length);
  return new TextEncoder().encode(`${start}${project}}`);
}
