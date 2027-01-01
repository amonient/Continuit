/** What a reader hears in an exported page: one piece of music, and one sound over it. */

/** How loud music is while a line has a sound of its own. */
const under = 0.35;
/** In milliseconds. Music never starts or stops all at once. */
const fadeTime = 800;
const fadeSteps = 16;

export interface Sounds {
  /** Plays this over and over, or nothing. The same music just goes on. */
  music(file: string | undefined): void;
  /** Plays this once, instead of what was played before. */
  once(file: string | undefined): void;
  quiet(isQuiet: boolean): void;
}

/** `files` are data URLs. */
export function soundsOf(files: Record<string, string>): Sounds {
  const urls = new Map<string, string>();
  const fades = new Map<HTMLAudioElement, ReturnType<typeof setInterval>>();
  let isQuiet = false;
  let tune: { file: string; audio: HTMLAudioElement } | undefined;
  let line: HTMLAudioElement | undefined;

  /** Some browsers only repeat a sound that they can read parts of, which a data URL is not. */
  function load(file: string): HTMLAudioElement | undefined {
    const [head, body] = files[file]?.split(";base64,") ?? [];
    if (!head || body === undefined) return;
    let url = urls.get(file);
    if (!url) {
      const text = atob(body);
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      url = URL.createObjectURL(new Blob([bytes], { type: head.slice("data:".length) }));
      urls.set(file, url);
    }
    return new Audio(url);
  }

  function fade(audio: HTMLAudioElement, to: number) {
    clearInterval(fades.get(audio));
    const from = audio.volume;
    let step = 0;
    // Counted, because on some phones the volume always stays what it is.
    const timer = setInterval(() => {
      step++;
      audio.volume = from + ((to - from) * step) / fadeSteps;
      if (step < fadeSteps) return;
      clearInterval(timer);
      fades.delete(audio);
      if (to === 0) audio.pause();
    }, fadeTime / fadeSteps);
    fades.set(audio, timer);
  }

  const isLinePlaying = () => line !== undefined && !line.ended && !line.error;
  const level = () => (isLinePlaying() ? under : 1);

  function start(audio: HTMLAudioElement) {
    // Browsers keep a page silent until its reader has done something.
    audio.play().catch(() => {
      for (const event of ["click", "keydown"]) document.addEventListener(event, resume, { once: true });
    });
  }

  function resume() {
    if (isQuiet || document.hidden) return;
    if (line?.paused && isLinePlaying()) start(line);
    if (tune?.audio.paused) start(tune.audio);
  }

  function pause() {
    line?.pause();
    tune?.audio.pause();
  }

  document.addEventListener("visibilitychange", () => (document.hidden ? pause() : resume()));

  return {
    music(file) {
      if (file === tune?.file) return;
      if (tune) fade(tune.audio, 0);
      const audio = file ? load(file) : undefined;
      tune = file && audio ? { file, audio } : undefined;
      if (!tune) return;
      tune.audio.loop = true;
      tune.audio.volume = 0;
      fade(tune.audio, level());
      resume();
    },
    once(file) {
      line?.pause();
      line = file && !isQuiet ? load(file) : undefined;
      if (line) line.onended = line.onerror = () => tune && fade(tune.audio, 1);
      if (tune) fade(tune.audio, level());
      resume();
    },
    quiet(next) {
      isQuiet = next;
      if (!isQuiet) return resume();
      pause();
      // By the time there is sound again, the line is long past.
      line = undefined;
      if (tune) fade(tune.audio, 1);
    },
  };
}
