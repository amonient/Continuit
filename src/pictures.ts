/** Pictures for the web page, which live in the project's folder. */

import { useEffect, useState } from "react";
import { editor, useEditor } from "./editor/editor";
import { addPicture, readPicture } from "./platform";

/** Wide enough for a page on a sharp screen. */
const largestSide = 1600;
/** In bytes. Below this, a picture is kept exactly as it is, and so is one that moves. */
const small = 400_000;
const known = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** What was read before of the open project, by file. A file never changes. */
const read = new Map<string, Promise<string | null>>();
const keyOf = (path: string, file: string) => `${path}\n${file}`;
let openPath = "";

/** Lets go of the pictures of a project that was open before. */
function forgetOthers(path: string) {
  if (path !== openPath) read.clear();
  openPath = path;
}

/** The picture as a data URL, `null` when it is gone, and nothing until then. */
export function usePicture(file: string | undefined): string | null | undefined {
  const path = useEditor((s) => s.path);
  const key = file && keyOf(path, file);
  const [found, setFound] = useState<{ key: string; url: string | null }>();
  useEffect(() => {
    if (!key || !file) return;
    let isStale = false;
    forgetOthers(path);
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
  if (path === openPath) read.set(keyOf(path, file), Promise.resolve(picture));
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
  if (known.includes(source.type)) {
    if (scale === 1 && source.size <= small) return original;
    // Drawing it again would only keep the first moment.
    if (isAnimated(new Uint8Array(await source.arrayBuffer()))) return original;
  }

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

/** Whether a GIF, WebP or PNG has more than one picture in it. */
export function isAnimated(bytes: Uint8Array): boolean {
  const at = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (at(0, 4) === "GIF8") return hasFrames(bytes);
  if (at(0, 4) === "RIFF" && at(8, 8) === "WEBPVP8X") return (bytes[20]! & 2) !== 0;
  if (at(1, 3) !== "PNG") return false;
  // What says that a PNG moves is always before the picture itself.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let chunk = 8; chunk + 8 <= bytes.length; chunk += 12 + view.getUint32(chunk)) {
    const name = at(chunk + 4, 4);
    if (name === "acTL") return true;
    if (name === "IDAT") return false;
  }
  return false;
}

/** Goes through the parts of a GIF until the second picture. */
function hasFrames(bytes: Uint8Array): boolean {
  /** The list of colours that there can be, by the byte that tells. */
  const colours = (flags = 0) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let frames = 0;
  let next = 13 + colours(bytes[10]);
  while (next < bytes.length) {
    const kind = bytes[next];
    if (kind === 0x2c) {
      if (++frames === 2) return true;
      next += 11 + colours(bytes[next + 9]);
    } else if (kind === 0x21) next += 2;
    else return false;
    // What is in it comes in pieces, each with its length first, until an empty one.
    while (bytes[next]) next += bytes[next]! + 1;
    next++;
  }
  return false;
}

function toUrl(blob: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
}
