import type { Project, Scene, Translation } from "./story/model";

const packed = new WeakMap<Scene | Translation, string>();

/**
 * Turns arguments with a whole project into JSON. A scene or translation is a new
 * object after every change, so the text of the others can be kept. That leaves so little to
 * do in a big story that typing does not falter.
 */
export function pack(args: object, project: Project): Uint8Array {
  const { settings, world, scenes, layout, translations, readerNotes } = project;
  const all = (things: Record<string, Scene | Translation>) =>
    Object.entries(things).map(([id, thing]) => {
      let text = packed.get(thing);
      if (!text) packed.set(thing, (text = JSON.stringify(thing)));
      return `${JSON.stringify(id)}:${text}`;
    });
  const rest = JSON.stringify({ settings, world, layout, readerNotes }).slice(0, -1);
  const last = translations ? `,"translations":{${all(translations).join()}}` : "";
  const whole = `${rest},"scenes":{${all(scenes).join()}}${last}}`;
  const start = JSON.stringify({ ...args, project: null }).slice(0, -"null}".length);
  return new TextEncoder().encode(`${start}${whole}}`);
}
