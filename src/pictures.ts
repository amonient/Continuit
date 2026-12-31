/** Pictures for the web page, which live in the project's folder. */

import { useEffect, useState } from "react";
import { editor, useEditor } from "./editor/editor";
import { addPicture, readPicture } from "./platform";

/** Wide enough for a page on a sharp screen. */
const largestSide = 1600;
/** In bytes. Below this, a picture is kept exactly as it is. */
const small = 400_000;
const known = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** What was read before, by project and file. A file never changes. */
const read = new Map<string, Promise<string | null>>();
const keyOf = (path: string, file: string) => `${path}\n${file}`;

/** The picture as a data URL, `null` when it is gone, and nothing until then. */
export function usePicture(file: string | undefined): string | null | undefined {
  const path = useEditor((s) => s.path);
  const key = file && keyOf(path, file);
  const [found, setFound] = useState<{ key: string; url: string | null }>();
  useEffect(() => {
    if (!key || !file) return;
    let isStale = false;
    let reading = read.get(key);
    if (!reading) read.set(key, (reading = readPicture(path, file)));
    reading.then(
      (url) => {
        // It could be put back later.
        if (url === null) read.delete(key);
        if (!isStale) setFound({ key, url });
      },
      () => {
        read.delete(key);
        if (!isStale) setFound({ key, url: null });
      },
    );
    return () => {
      isStale = true;
    };
  }, [key, path, file]);
  return found?.key === key ? found?.url : undefined;
}

/** Copies a picture into the project, and gives the name it has there. */
export async function importPicture(source: File): Promise<string> {
  const { path } = editor.state;
  const picture = await prepare(source);
  const file = await addPicture(path, source.name, picture);
  read.set(keyOf(path, file), Promise.resolve(picture));
  return file;
}

/** Makes a picture small enough to send around. */
async function prepare(source: File): Promise<string> {
  const original = await toUrl(source);
  const image = new Image();
  image.src = original;
  try {
    await image.decode();
  } catch {
    throw Error("This file is not a picture that Continuit can read.");
  }
  const { naturalWidth: width, naturalHeight: height } = image;
  const scale = Math.min(1, largestSide / Math.max(width, height));
  if (scale === 1 && source.size <= small && known.includes(source.type)) return original;

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const save = (type: string) => canvas.toDataURL(type, 0.85);
  const webp = save("image/webp");
  // Some systems cannot make those, and give a PNG. JPEG cannot be see-through.
  if (webp.startsWith("data:image/webp")) return webp;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const isOpaque = data.every((value, index) => index % 4 !== 3 || value === 255);
  return isOpaque ? save("image/jpeg") : webp;
}

function toUrl(blob: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
}
