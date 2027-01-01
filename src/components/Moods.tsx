import { useMemo } from "react";
import { editor, useProject } from "../editor/editor";
import { moodOf, sameEmotion } from "../page/look";
import { usePicture } from "../pictures";
import type { Mood, Npc, Scene } from "../story/model";
import { AddButton, IconButton, Titled } from "./fields";
import { usePictureInput } from "./PageLook";

/** The emotions in someone's lines, each once, in the order of the alphabet. */
export function emotionsOf(npc: string, scenes: Record<string, Scene>): string[] {
  const found: string[] = [];
  for (const { blocks } of Object.values(scenes)) {
    for (const block of blocks) {
      if (block.type !== "dialogue" || typeof block.speaker !== "object" || block.speaker.npc !== npc) continue;
      const emotion = block.emotion?.trim();
      if (emotion && !found.some((one) => sameEmotion(one, emotion))) found.push(emotion);
    }
  }
  return found.sort((a, b) => a.localeCompare(b));
}

/** Other portraits of someone, for when they feel something. */
export function Moods({ npc }: { npc: Npc }) {
  const scenes = useProject((p) => p.scenes);
  const emotions = useMemo(() => emotionsOf(npc.id, scenes), [npc.id, scenes]);
  const { moods = [] } = npc;
  const offered = emotions.filter((emotion) => !moodOf(moods, emotion));

  // Copying a file takes a moment, in which the NPC can change.
  const change = (next: (moods: Mood[]) => Mood[]) =>
    editor.edit((p) => {
      const found = p.world.npcs.find((each) => each.id === npc.id);
      if (!found) return;
      const moods = next(found.moods ?? []);
      found.moods = moods.length > 0 ? moods : undefined;
    });
  const put = (emotion: string, file: string) =>
    change((moods) => [...moods.filter((mood) => !sameEmotion(mood.emotion, emotion)), { emotion, file }]);

  return (
    <Titled title="Portraits for emotions">
      {moods.length > 0 && (
        <ul aria-label="Portraits for emotions" className="mb-2 space-y-2">
          {moods.map((mood) => (
            <MoodRow
              key={mood.emotion}
              mood={mood}
              isUsed={emotions.some((emotion) => sameEmotion(emotion, mood.emotion))}
              onRemove={() => change((moods) => moods.filter(({ emotion }) => emotion !== mood.emotion))}
            />
          ))}
        </ul>
      )}
      {offered.length > 0 && (
        <div className="flex flex-wrap gap-x-2">
          {offered.map((emotion) => (
            <Offer key={emotion} emotion={emotion} onPick={(file) => put(emotion, file)} />
          ))}
        </div>
      )}
      <p className="text-muted">
        {emotions.length > 0
          ? "Shown instead, on lines with that emotion."
          : "Give their lines an emotion, and you can add a picture for it here."}
      </p>
    </Titled>
  );
}

function MoodRow({ mood: { emotion, file }, isUsed, onRemove }: { mood: Mood; isUsed: boolean; onRemove: () => void }) {
  const url = usePicture(file);
  return (
    <li className="flex items-center gap-3">
      {url && <img src={url} alt="" className="size-12 shrink-0 rounded-[3px] object-cover object-[50%_20%]" />}
      <div className="min-w-0 flex-1">
        <p className="truncate">{emotion}</p>
        {url === null && (
          <p className="text-broken">{file} is gone from the project’s pictures folder. Put it back, or remove this.</p>
        )}
        {!isUsed && <p className="text-muted">None of their lines has this emotion.</p>}
      </div>
      <IconButton icon="remove" label={`Remove the portrait for ${emotion}`} onClick={onRemove} />
    </li>
  );
}

function Offer({ emotion, onPick }: { emotion: string; onPick: (file: string) => void }) {
  const { input, open, problem, isBusy } = usePictureInput(`Portrait for ${emotion}`, onPick);
  return (
    <div className="max-w-full">
      {input}
      <AddButton className="max-w-full" disabled={isBusy} onClick={open}>
        <span className="truncate">{emotion}</span>
      </AddButton>
      {problem}
    </div>
  );
}
