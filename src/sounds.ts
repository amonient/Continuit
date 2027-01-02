/** Music and sounds for the web page and for games, which live in the project's folder. */

import { useEffect, useRef, useState } from "react";
import { editor, useEditor } from "./editor/editor";
import { addSound, asFailure, readSound } from "./platform";

/** What browsers can all play. The desktop app looks at what is in the file. */
export const soundKinds = ".mp3,.m4a,.ogg,.wav";

/** Stops what is playing, as there is only one sound at a time. */
let stop = () => {};

/** Plays a sound of the project, and says whether it does. */
export function useSound(file: string | undefined) {
  const path = useEditor((s) => s.path);
  const [isPlaying, setIsPlaying] = useState(false);
  const [problem, setProblem] = useState("");
  const mine = useRef<() => void>(undefined);
  useEffect(() => {
    setProblem("");
    return () => mine.current?.();
  }, [path, file]);

  async function play() {
    if (!file) return;
    stop();
    const audio = new Audio();
    const end = () => {
      audio.pause();
      audio.removeAttribute("src");
      if (mine.current === end) mine.current = undefined;
      if (stop === end) stop = () => {};
      setIsPlaying(false);
    };
    stop = mine.current = end;
    setIsPlaying(true);
    setProblem("");
    try {
      const url = await readSound(path, file);
      if (mine.current !== end) return;
      if (url === null) throw Error(`${file} is gone from the project’s sounds folder. Put it back, or choose another.`);
      audio.onended = end;
      audio.src = url;
      await audio.play();
    } catch (error) {
      // Stopping it at once also ends up here.
      if (mine.current !== end) return;
      end();
      setProblem(error instanceof DOMException ? `${file} could not be played.` : asFailure(error).message);
    }
  }

  return { isPlaying, problem, toggle: () => (isPlaying ? mine.current?.() : void play()) };
}

/** Copies a sound into the project, and gives the name it has there. */
export async function importSound(source: File): Promise<string> {
  const url = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(Error("This file could not be read."));
    reader.readAsDataURL(source);
  });
  return addSound(editor.state.path, source.name, url.slice(url.indexOf(",") + 1));
}
