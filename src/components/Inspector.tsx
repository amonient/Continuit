import { Details, detailed, type Detailed } from "./Details";
import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertsHere, AllAlerts } from "../alerts/AlertList";
import { marksOf, useAlerts } from "../alerts/alerts";
import { editor, useEditor, useProject, selectionOf } from "../editor/editor";
import { NotesHere, NotesSection, ReaderNotes } from "../readers/ReaderNotes";
import { playFrom } from "../simulator/simulator";
import { addScene, kindNames, newId, type WorldKind } from "../story/create";
import type { Answer, Area, Flag, Item, Npc, Presence, Project, Quest, Rule, Scene, Score, Tag, Wording } from "../story/model";
import { duplicateScene } from "../story/copy";
import { reachesEnd } from "../story/links";
import { byName, findUses, type Use } from "../story/uses";
import { BlockList, moved, PartHeader } from "./BlockList";
import { npcStatuses, OptionalCondition } from "./ConditionEditor";
import { LanguageList, TranslationEditor } from "./Languages";
import {
  AddButton,
  Button,
  Dialog,
  Field,
  IconButton,
  NumberInput,
  PrimaryButton,
  Select,
  TextArea,
  TextInput,
  Titled,
  Toggle,
  type Change,
} from "./fields";
import { NumbersSection, StoryNumbers } from "../numbers/Numbers";
import { Moods } from "./Moods";
import { PageLookEditor, PictureField } from "./PageLook";
import { MusicField } from "./SoundFields";
import { EntityPicker, NextPicker } from "./references";
import { ReplacePanel } from "./Replace";
import { Versions, VersionsSection } from "../versions/Versions";
import { RuleFields } from "../rules/RuleEditor";
import { ColorField, TagsField } from "../tags/Tags";
import { WordingFields } from "../wordings/WordingEditor";
import { WritingTools } from "./Writing";

/** Edits whatever is selected. */
export function Inspector() {
  const selection = useEditor((s) => s.selection);
  const pane = useRef<HTMLElement>(null);
  const language = selection?.kind === "translation" ? selection.language : null;
  // Another kind of thing is read from its beginning.
  useLayoutEffect(() => {
    if (pane.current) pane.current.scrollTop = 0;
  }, [selection?.kind, language]);
  return (
    <aside ref={pane} aria-label="Inspector" className="overflow-y-auto border-l border-line bg-paper px-[18px] py-5">
      {!selection && <p className="text-muted">Choose something on the left to edit it.</p>}
      {selection?.kind === "project" && <ProjectEditor />}
      {selection?.kind === "scenes" && <SceneEditor key={selection.id} id={selection.id} />}
      {selection?.kind === "alerts" && <AllAlerts />}
      {selection?.kind === "readers" && <ReaderNotes />}
      {selection?.kind === "versions" && <Versions />}
      {selection?.kind === "numbers" && <StoryNumbers />}
      {selection?.kind === "replace" && <ReplacePanel />}
      {selection?.kind === "translation" && (
        <TranslationEditor key={selection.language} language={selection.language} />
      )}
      {selection && "id" in selection && selection.kind !== "scenes" && (
        <EntityEditor key={selection.id} kind={selection.kind} id={selection.id} />
      )}
    </aside>
  );
}

// ---- Project ----

function ProjectEditor() {
  const settings = useProject((p) => p.settings);
  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold">Project settings</h2>
      <AlertsHere id="settings" />
      <Field label="Name">
        <TextInput
          value={settings.name}
          onChange={(name, merge) =>
            editor.edit(
              (p) => {
                p.settings.name = name;
              },
              { merge },
            )
          }
        />
      </Field>
      <div>
        <Field label="Player’s name">
          <TextInput
            placeholder="Player"
            value={settings.playerName ?? ""}
            onChange={(name, merge) =>
              editor.edit(
                (p) => {
                  if (name) p.settings.playerName = name;
                  else delete p.settings.playerName;
                },
                { merge },
              )
            }
          />
        </Field>
        <p className="mt-1 text-muted">
          Shown where the script has {"{player}"}, until players choose their own.
        </p>
      </div>
      <Titled title="Start scene">
        <EntityPicker
          kind="scenes"
          label="Start scene"
          value={settings.start}
          none={{
            name: "Not decided yet",
            onPick: () =>
              editor.edit((p) => {
                delete p.settings.start;
              }),
          }}
          onChange={(start, merge) =>
            editor.edit(
              (p) => {
                p.settings.start = start;
              },
              { merge },
            )
          }
        />
      </Titled>
      <div>
        <Toggle
          checked={settings.lastDay !== undefined}
          onChange={(on) =>
            editor.edit((p) => {
              if (on) p.settings.lastDay = 7;
              else delete p.settings.lastDay;
            })
          }
        >
          Day counter
        </Toggle>
        <p className="text-muted">Lets quests open and expire on a day.</p>
      </div>
      {settings.lastDay !== undefined && (
        <Field label="Last day">
          <NumberInput
            min={1}
            value={settings.lastDay}
            onChange={(lastDay, merge) =>
              editor.edit(
                (p) => {
                  p.settings.lastDay = lastDay;
                },
                { merge },
              )
            }
          />
        </Field>
      )}
      <LanguageList />
      <PageLookEditor />
      <NotesSection />
      <NumbersSection />
      <VersionsSection />
    </div>
  );
}

// ---- Scenes ----

const presences: [Presence, string][] = [
  ["here", "In person"],
  ["remote", "From elsewhere, such as a call"],
  ["flashback", "In a flashback, dream or recording"],
];

function SceneEditor({ id }: { id: string }) {
  const scene = useProject((p) => p.scenes[id]!);
  const isStart = useProject((p) => p.settings.start === id);
  const isEndReached = useProject((p) => reachesEnd(p.scenes[id]!.blocks, p));
  const alerts = useAlerts((s) => s.byId.get(id));
  const marks = useMemo(() => marksOf(alerts), [alerts]);
  /** The line, prompt or option that was last written in. */
  const [field, setField] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const change: Change<Scene> = (next, merge) =>
    editor.edit(
      (p) => {
        p.scenes[id] = next;
      },
      { merge },
    );
  return (
    <div className="space-y-4">
      <Header kind="scenes" id={id} name={scene.name} onRename={(name, merge) => change({ ...scene, name }, merge)} />
      <div className="flex items-center gap-3">
        <Button title="Play this scene, with everything as in a new game" onClick={() => playFrom(id)}>
          Play from here
        </Button>
        {isStart && <p className="text-muted">A new game starts here.</p>}
      </div>
      <AlertsHere id={id} />
      <NotesHere id={id} />

      <section
        aria-label="Script"
        onFocus={({ target }) => {
          if (target.matches("[data-writing]")) setField(target as HTMLInputElement);
        }}
      >
        <div className="sticky -top-5 z-20 mb-1 flex min-h-11 items-center justify-between bg-paper">
          <h3 className="text-lg font-semibold">Script</h3>
          {field?.isConnected && <WritingTools field={field} />}
        </div>
        <BlockList
          value={scene.blocks}
          marks={marks}
          onChange={(blocks, merge) => change({ ...scene, blocks }, merge)}
        />
        <div className="mt-3">
          <Titled title="After the last block">
            <NextPicker
              label="After the last block"
              value={scene.next}
              needed={isEndReached}
              onChange={(next, merge) => change({ ...scene, next }, merge)}
            />
          </Titled>
          {!isEndReached && (
            <p className="mt-1 text-muted">Play never gets here: it always leaves before the end.</p>
          )}
        </div>
      </section>

      <section aria-label="Scene details" className="space-y-3 border-t border-line pt-4">
        <h3 className="text-lg font-semibold">Details</h3>
        <div className="grid grid-cols-2 gap-3">
          <Titled title="Chapter">
            <EntityPicker
              kind="chapters"
              value={scene.chapter}
              none={{ name: "None", onPick: () => change({ ...scene, chapter: undefined }) }}
              onChange={(chapter, merge) => change({ ...scene, chapter }, merge)}
            />
          </Titled>
          <Titled title="Side quest">
            <EntityPicker
              kind="quests"
              value={scene.quest}
              none={{ name: "None", onPick: () => change({ ...scene, quest: undefined }) }}
              onChange={(quest, merge) => change({ ...scene, quest }, merge)}
            />
          </Titled>
        </div>
        <TagsField value={scene.tags ?? []} onChange={(tags) => change({ ...scene, tags })} />
        <Titled title="Area">
          <EntityPicker
            kind="areas"
            value={scene.area}
            none={{ name: "None", onPick: () => change({ ...scene, area: undefined }) }}
            onChange={(area, merge) => change({ ...scene, area }, merge)}
          />
        </Titled>
        <Titled title="How NPCs take part">
          <Select
            label="How NPCs take part"
            value={scene.presence ?? "here"}
            options={presences}
            onChange={(presence) => change({ ...scene, presence })}
          />
        </Titled>
        <div>
          <Toggle
            checked={scene.open !== undefined}
            onChange={(on) => change({ ...scene, open: on ? {} : undefined })}
          >
            Player can walk in
          </Toggle>
          <p className="text-muted">
            {scene.open
              ? "Open from free roam, as well as by links from other scenes."
              : "Only reached by links from other scenes."}
          </p>
        </div>
        {scene.open && (
          <>
            <Toggle
              checked={scene.repeatable ?? false}
              onChange={(repeatable) => change({ ...scene, repeatable })}
            >
              Can be played again
            </Toggle>
            <AvailabilityEditor
              value={scene.open}
              onChange={(open, merge) => change({ ...scene, open }, merge)}
            />
          </>
        )}
        <PictureField
          title="Picture"
          hint="Shown on the web page when the scene begins."
          value={scene.picture}
          onChange={(picture, merge) =>
            // Copying a file takes a moment, in which the scene can change.
            editor.edit(
              (p) => {
                if (p.scenes[id]) p.scenes[id].picture = picture;
              },
              { merge },
            )
          }
        />
        <MusicField
          value={scene.music}
          onChange={(music) =>
            editor.edit((p) => {
              if (p.scenes[id]) p.scenes[id].music = music;
            })
          }
        />
        <Details kind="scenes" value={scene.details} onChange={(details, merge) => change({ ...scene, details }, merge)} />
        <Notes value={scene.notes} onChange={(notes, merge) => change({ ...scene, notes }, merge)} />
      </section>
      <Uses id={id} title="Leads here" />
    </div>
  );
}

function AvailabilityEditor(props: {
  value: NonNullable<Scene["open"]>;
  onChange: Change<NonNullable<Scene["open"]>>;
}) {
  const { value, onChange } = props;
  return (
    <>
      <OptionalCondition
        label="Opens when"
        add="Only open when…"
        value={value.when}
        onChange={(when, merge) => onChange({ ...value, when }, merge)}
      />
      <OptionalCondition
        label="Closes for good when"
        add="Close for good when…"
        value={value.until}
        onChange={(until, merge) => onChange({ ...value, until }, merge)}
      />
    </>
  );
}

// ---- World ----

const hasDetails = (kind: WorldKind): kind is WorldKind & Detailed => (detailed as readonly string[]).includes(kind);

function EntityEditor({ kind, id }: { kind: WorldKind; id: string }) {
  const entity = useProject((p) => p.world[kind].find((e) => e.id === id)!);
  function change<T extends { id: string }>(next: T, merge?: string) {
    editor.edit(
      (p) => {
        const list = p.world[kind] as { id: string }[];
        list[list.findIndex((e) => e.id === id)] = next;
      },
      { merge },
    );
  }
  return (
    <div className="space-y-4">
      <Header kind={kind} id={id} name={entity.name} onRename={(name, merge) => change({ ...entity, name }, merge)} />
      <AlertsHere id={id} />
      <Specifics kind={kind} entity={entity} onChange={change} />
      {hasDetails(kind) && (
        <Details
          kind={kind}
          value={"details" in entity ? entity.details : undefined}
          onChange={(details, merge) => change({ ...entity, details }, merge)}
        />
      )}
      <Notes value={entity.notes} onChange={(notes, merge) => change({ ...entity, notes }, merge)} />
      {kind === "chapters" || kind === "quests" ? (
        <Scenes within={kind === "chapters" ? "chapter" : "quest"} id={id} />
      ) : null}
      {kind !== "rules" && <Uses id={id} title="Used in" />}
    </div>
  );
}

interface SpecificsProps {
  kind: WorldKind;
  entity: Project["world"][WorldKind][number];
  onChange: Change<{ id: string }>;
}

/** Whether the web page shows an item, stat or faction, when it shows them at all. */
function ReadersSee({ thing, onChange }: { thing: Item | Score; onChange: SpecificsProps["onChange"] }) {
  const isOn = useProject((p) => p.settings.page?.status ?? false);
  if (!isOn) return null;
  return (
    <Toggle
      checked={!thing.hidden}
      onChange={(seen) => onChange({ ...thing, hidden: seen ? undefined : true } as Item | Score)}
    >
      Readers of the web page can see this
    </Toggle>
  );
}

function Specifics({ kind, entity, onChange }: SpecificsProps): ReactNode {
  switch (kind) {
    case "chapters":
      return null;
    case "quests":
      return <QuestFields quest={entity as Quest} onChange={onChange} />;
    case "npcs": {
      const npc = entity as Npc;
      return (
        <>
          <Titled title="Starts in">
            <EntityPicker
              kind="areas"
              label="Starts in"
              value={npc.area}
              none={{ name: "Nowhere", onPick: () => onChange({ ...npc, area: undefined } as Npc) }}
              onChange={(area, merge) => onChange({ ...npc, area } as Npc, merge)}
            />
          </Titled>
          <Field label="Starts out">
            <Select
              value={npc.status ?? "alive"}
              options={npcStatuses}
              onChange={(status) => onChange({ ...npc, status } as Npc)}
            />
          </Field>
          <PictureField
            title="Portrait"
            hint="Shown on the web page beside what they say."
            value={npc.portrait}
            onChange={(portrait, merge) =>
              // Copying a file takes a moment, in which the NPC can change.
              editor.edit(
                (p) => {
                  const found = p.world.npcs.find((each) => each.id === npc.id);
                  if (found) found.portrait = portrait;
                },
                { merge },
              )
            }
          />
          <Moods npc={npc} />
        </>
      );
    }
    case "items": {
      const item = entity as Item;
      return (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Player starts with">
              <NumberInput
                min={0}
                value={item.start ?? 0}
                onChange={(start, merge) => onChange({ ...item, start } as Item, merge)}
              />
            </Field>
            <Field label="Most they can hold">
              <NumberInput
                min={0}
                value={item.max}
                onChange={(max, merge) => onChange({ ...item, max } as Item, merge)}
              />
            </Field>
          </div>
          <ReadersSee thing={item} onChange={onChange} />
        </>
      );
    }
    case "factions":
    case "stats": {
      const score = entity as Score;
      return (
        <>
          <div className="grid grid-cols-3 gap-3">
            {(["min", "start", "max"] as const).map((field) => (
              <Field key={field} label={{ min: "Lowest", start: "Starts at", max: "Highest" }[field]}>
                <NumberInput
                  value={score[field]}
                  onChange={(value, merge) => onChange({ ...score, [field]: value } as Score, merge)}
                />
              </Field>
            ))}
          </div>
          {score.min > score.max && <p className="text-warning-ink">The lowest is above the highest.</p>}
          <ReadersSee thing={score} onChange={onChange} />
        </>
      );
    }
    case "areas": {
      const area = entity as Area;
      return (
        <Toggle
          checked={area.unlocked}
          onChange={(unlocked) => onChange({ ...area, unlocked } as Area)}
        >
          Unlocked from the start
        </Toggle>
      );
    }
    case "flags": {
      const flag = entity as Flag;
      return (
        <Toggle
          checked={flag.start ?? false}
          onChange={(start) => onChange({ ...flag, start } as Flag)}
        >
          On from the start
        </Toggle>
      );
    }
    case "rules":
      return <RuleFields rule={entity as Rule} onChange={onChange} />;
    case "wordings":
      return <WordingFields wording={entity as Wording} onChange={onChange} />;
    case "answers": {
      const answer = entity as Answer;
      return (
        <div>
          <Field label="Until the player answers, it says">
            <TextInput
              label="Until the player answers, it says"
              value={answer.start ?? ""}
              onChange={(start, merge) => onChange({ ...answer, start: start || undefined } as Answer, merge)}
            />
          </Field>
          <p className="mt-1.5 text-muted">
            To ask for it, add a choice, switch on “The player types the answer” and choose this under “Remember what
            they type as”.
          </p>
        </div>
      );
    }
    case "tags":
      return <ColorField value={(entity as Tag).color} onChange={(color) => onChange({ ...entity, color } as Tag)} />;
  }
}

function QuestFields({ quest, onChange }: { quest: Quest; onChange: Change<{ id: string }> }) {
  const stages = quest.stages ?? [];
  const change = (next: Partial<Quest>, merge?: string) => onChange({ ...quest, ...next } as Quest, merge);
  return (
    <>
      <AvailabilityEditor
        value={quest.availability ?? {}}
        onChange={(availability, merge) => change({ availability }, merge)}
      />
      <section aria-label="Stages">
        <h3 className="mb-1 text-lg font-semibold">Stages</h3>
        <ol className="space-y-2">
          {stages.map((stage, index) => (
            <li key={stage.id}>
              <PartHeader
                name={`Stage ${index + 1}`}
                index={index}
                list={stages}
                onChange={(stages) => change({ stages })}
              />
              <TextInput
                label={`Stage ${index + 1}`}
                placeholder="What the player is doing"
                value={stage.name}
                onChange={(name, merge) =>
                  change({ stages: stages.with(index, { ...stage, name }) }, merge)
                }
              />
            </li>
          ))}
        </ol>
        <AddButton onClick={() => change({ stages: [...stages, { id: newId("stages"), name: "" }] })}>
          Add stage
        </AddButton>
      </section>
    </>
  );
}

// ---- Shared parts ----

interface HeaderProps {
  kind: WorldKind | "scenes";
  id: string;
  name: string;
  onRename: Change<string>;
}

function Header({ kind, id, name, onRename }: HeaderProps) {
  const merge = useId();
  const noun = kindNames[kind];
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editor.takeNaming(id)) return;
    input.current?.focus();
    input.current?.select();
  }, [id]);
  const sameName = useProject((p) => {
    const others = kind === "scenes" ? Object.entries(p.scenes) : p.world[kind].map((e) => [e.id, e] as const);
    const own = name.trim().toLowerCase();
    return own !== "" && others.some(([other, e]) => other !== id && e.name.trim().toLowerCase() === own);
  });
  return (
    <div>
      <div className="flex items-center">
        <p className="flex-1 text-muted">{noun[0]!.toUpperCase() + noun.slice(1)}</p>
        {kind !== "scenes" && <MoveButtons kind={kind} id={id} />}
        {kind === "scenes" && <IconButton icon="copy" label="Duplicate scene" onClick={() => duplicate(id)} />}
        <DeleteButton kind={kind} id={id} name={name} />
      </div>
      <input
        type="text"
        aria-label="Name"
        placeholder="Untitled"
        className="-ml-2 h-10 w-[calc(100%+8px)] rounded-[3px] px-2 text-xl font-semibold hover:bg-field focus:bg-paper focus:outline-2 focus:-outline-offset-2 focus:outline-mark"
        value={name}
        // Something new is ready for its name to be typed.
        ref={input}
        onChange={(event) => onRename(event.target.value, merge)}
      />
      {sameName && (
        <p className="text-warning-ink">Another {noun} has this name, so lists will show both.</p>
      )}
    </div>
  );
}

function duplicate(id: string) {
  const scene = editor.state.project!.scenes[id]!;
  let copy = "";
  editor.edit((p) => {
    copy = duplicateScene(p, id, scene);
  });
  editor.select({ kind: "scenes", id: copy }, { naming: true });
}

function MoveButtons({ kind, id }: { kind: WorldKind; id: string }) {
  const index = useProject((p) => p.world[kind].findIndex((e) => e.id === id));
  const count = useProject((p) => p.world[kind].length);
  const move = (to: number) =>
    editor.edit((p) => {
      const world = p.world as Record<WorldKind, { id: string }[]>;
      world[kind] = moved(world[kind], index, to);
    });
  return (
    <>
      <IconButton icon="up" label="Move up in the list" disabled={index === 0} onClick={() => move(index - 1)} />
      <IconButton
        icon="down"
        label="Move down in the list"
        disabled={index === count - 1}
        onClick={() => move(index + 1)}
      />
    </>
  );
}

function DeleteButton({ kind, id, name }: { kind: WorldKind | "scenes"; id: string; name: string }) {
  const [asking, setAsking] = useState(false);
  const noun = kindNames[kind];

  function remove() {
    editor.edit((p) => {
      if (kind === "scenes") {
        delete p.scenes[id];
        delete p.layout.scenes[id];
        if (p.settings.start === id) delete p.settings.start;
      } else {
        const world = p.world as Record<WorldKind, { id: string }[]>;
        world[kind] = world[kind].filter((e) => e.id !== id);
        // Chapters and tags only sort scenes, so nothing in the story depends on them.
        if (kind === "chapters") {
          for (const scene of Object.values(p.scenes)) {
            if (scene.chapter === id) delete scene.chapter;
          }
        }
        if (kind === "tags") {
          for (const scene of Object.values(p.scenes)) {
            if (scene.tags?.includes(id)) scene.tags = scene.tags.filter((tag) => tag !== id);
          }
        }
      }
    });
  }

  const uses = asking ? findUses(editor.state.project!, id) : [];
  return (
    <>
      <IconButton
        icon="delete"
        label={`Delete ${noun}`}
        onClick={() => {
          if (kind === "chapters" || kind === "tags" || findUses(editor.state.project!, id).length === 0) remove();
          else setAsking(true);
        }}
      />
      {asking && (
        <Dialog title={`Delete ${name || `this ${noun}`}?`} onClose={() => setAsking(false)}>
          <p className="mt-2">These still use it, and will need fixing:</p>
          <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
            {uses.map((use) => (
              <li key={`${use.kind}-${use.id}`}>{use.name || "Untitled"}</li>
            ))}
          </ul>
          <p className="mt-2 text-muted">You can undo this.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => setAsking(false)}>Keep it</Button>
            <PrimaryButton onClick={remove}>Delete {noun}</PrimaryButton>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Notes({ value, onChange }: { value: string | undefined; onChange: Change<string> }) {
  return (
    <Field label="Notes">
      <TextArea value={value ?? ""} placeholder="Only seen here" onChange={onChange} />
    </Field>
  );
}

function Scenes({ within, id }: { within: "chapter" | "quest"; id: string }) {
  const all = useProject((p) => p.scenes);
  const scenes = Object.entries(all)
    .filter(([, scene]) => scene[within] === id)
    .map(([sceneId, scene]) => ({ kind: "scenes" as const, id: sceneId, name: scene.name }))
    .sort(byName);
  return (
    <section aria-label="Scenes">
      <h3 className="mb-1 text-lg font-semibold">Scenes</h3>
      <Links to={scenes} />
      <AddButton
        onClick={() => {
          let scene = "";
          editor.edit((p) => {
            scene = addScene(p, "New scene", { within: { [within]: id }, near: scenes.at(-1)?.id });
          });
          editor.select({ kind: "scenes", id: scene }, { naming: true });
        }}
      >
        New scene
      </AddButton>
    </section>
  );
}

function Uses({ id, title }: { id: string; title: string }) {
  // Typing comes first; this can catch up.
  const project = useDeferredValue(useEditor((s) => s.project!));
  // A chapter's scenes are listed already.
  if (project.world.chapters.some((chapter) => chapter.id === id)) return null;
  const uses = findUses(project, id).filter((use) => use.id !== id);
  return (
    <section aria-label={title} className="border-t border-line pt-4">
      <h3 className="mb-1 text-lg font-semibold">{title}</h3>
      {uses.length === 0 ? <p className="text-muted">Nothing yet.</p> : <Links to={uses} />}
    </section>
  );
}

function Links({ to }: { to: Use[] }) {
  return (
    <ul>
      {to.map((link) => (
        <li key={`${link.kind}-${link.id}`}>
          <button
            type="button"
            className="-ml-2 max-w-full truncate rounded-[3px] px-2 py-0.5 text-left text-story hover:bg-field"
            onClick={() => editor.select(selectionOf(link))}
          >
            {link.name || "Untitled"}
          </button>
        </li>
      ))}
    </ul>
  );
}
