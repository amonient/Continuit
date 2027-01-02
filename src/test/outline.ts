import type { Condition, Effect, Project } from "../story/model";

/** A whole project in a few plain lines, for comparing in a test. */
export function outline(project: Project): string {
  const { world, scenes, settings } = project;
  const all = [...world.flags, ...world.stats, ...world.items, ...world.answers];
  const name = (id: string) => all.find((one) => one.id === id)?.name ?? scenes[id]?.name ?? id;
  const to = (way: unknown) =>
    typeof way === "object" && way !== null ? `-> ${name((way as { scene: string }).scene)}` : `-> ${String(way)}`;
  const effect = (one: Effect) => {
    if (one.type === "setFlag") return `${name(one.flag)} = ${one.value}`;
    if (one.type === "adjustStat") return `${name(one.stat)} ${one.by < 0 ? "-" : "+"} ${Math.abs(one.by)}`;
    if (one.type === "giveItem" || one.type === "takeItem") return `${one.type} ${name(one.item)}`;
    return one.type;
  };
  const test = (of: Condition): string => {
    switch (of.type) {
      case "all":
        return `(${of.of.map(test).join(" and ")})`;
      case "any":
        return `(${of.of.map(test).join(" or ")})`;
      case "flag":
        return `${of.is ? "" : "not "}${name(of.flag)}`;
      case "stat":
        return `${name(of.stat)} ${of.compare} ${of.value}`;
      case "item":
        return `${name(of.item)} ${of.compare} ${of.value}`;
      case "scenePlayed":
        return `${of.is ? "" : "not "}played ${name(of.scene)}`;
      case "timesPlayed":
        return `played ${name(of.scene)} ${of.compare} ${of.value}`;
      default:
        return of.type;
    }
  };
  const when = (of: Condition | undefined) => (of ? ` if ${test(of)}` : "");
  /** A wording as "{a, if this | b}", or "{random: a | b}". */
  const wording = (id: string) => {
    const found = world.wordings.find((one) => one.id === id);
    if (!found) return undefined;
    const { varies, cases = [], text = "" } = found;
    const all = [...cases.map((one) => `${one.text ?? ""}${when(one.when)}`), ...(varies ? [] : [text])];
    return `{${varies ? `${varies}: ` : ""}${all.join(" | ")}}`;
  };
  const words = (text: string): string =>
    text.replace(/\{(\w+)\}/g, (_, id: string) => wording(id) ?? `{${name(id)}}`).replaceAll("\n", " / ");

  const lines = [
    ...world.flags.map((flag) => `flag ${flag.name}${flag.start ? ", on" : ""}`),
    ...world.items.map((item) => `item ${item.name}${item.start ? ", has it" : ""}`),
    ...world.answers.map((answer) => `answer ${answer.name}${answer.start ? `, ${answer.start} until then` : ""}`),
    ...world.stats.map((stat) => `stat ${stat.name} ${stat.min} to ${stat.max}, from ${stat.start}`),
  ];
  for (const [id, scene] of Object.entries(scenes)) {
    lines.push(`# ${scene.name}${id === settings.start ? " (start)" : ""}`);
    for (const block of scene.blocks) {
      if (block.type === "dialogue") lines.push(`"${words(block.text)}"${when(block.when)}`);
      if (block.type === "trigger") lines.push(`! ${block.effects.map(effect).join(", ")}${when(block.when)}`);
      if (block.type === "choice") {
        for (const option of block.options) {
          const effects = option.effects ? ` (${option.effects.map(effect).join(", ")})` : "";
          lines.push(`* ${block.typed ? "types " : ""}${option.anyOther ? "anything else" + (block.keep ? `, kept as ${name(block.keep)}` : "") : words(option.text)} ${to(option.to)}${effects}${when(option.when)}`);
        }
      }
      if (block.type === "check") {
        for (const branch of block.branches) lines.push(`? ${to(branch.to)}${when(branch.when)}`);
        lines.push(`? ${to(block.otherwise)}`);
      }
      if (block.type === "visit") {
        lines.push(`> visit ${block.scene ? to({ scene: block.scene }) : "?"}${when(block.when)}`);
      }
      if (block.type === "chance") {
        lines.push(`% chance${when(block.when)}`);
        for (const { weight, effects, to: way } of block.outcomes) {
          lines.push(`% ${weight} ${to(way)}${effects ? ` (${effects.map(effect).join(", ")})` : ""}`);
        }
      }
    }
    if (scene.next) lines.push(to(scene.next));
  }
  return lines.join("\n");
}
