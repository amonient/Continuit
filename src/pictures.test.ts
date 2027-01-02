import { afterEach, expect, test, vi } from "vitest";
import { editor } from "./editor/editor";
import { importPicture, isAnimated } from "./pictures";
import { blank, desktop } from "./test/desktop";

afterEach(() => vi.restoreAllMocks());

const text = (words: string) => [...words].map((c) => c.charCodeAt(0));
const extension = [0x21, 0xf9, 4, 0, 10, 0, 0, 0];
/** With a list of two colours of its own, and bytes that look like the start of another. */
const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80, ...[1, 2, 3, 4, 5, 6], 2, 3, 0x2c, 0x21, 0x2c, 0];
const gif = (...parts: number[][]) =>
  new Uint8Array([...text("GIF89a"), 1, 0, 1, 0, 0x80, 0, 0, ...[0, 0, 0, 255, 255, 255], ...parts.flat(), 0x3b]);
const webp = (flags: number) => new Uint8Array([...text("RIFF"), 9, 9, 9, 9, ...text("WEBPVP8X"), 10, 0, 0, 0, flags, 0, 0, 0]);
const png = (...chunks: string[]) =>
  new Uint8Array([0x89, ...text("PNG\r\n\x1a\n"), ...chunks.flatMap((name) => [0, 0, 0, 4, ...text(name), ...text("acTL"), 0, 0, 0, 0])]);

test("knows which pictures move", () => {
  expect(isAnimated(gif(extension, frame, extension, frame))).toBe(true);
  expect(isAnimated(gif(extension, frame))).toBe(false);
  expect(isAnimated(webp(0x12))).toBe(true);
  expect(isAnimated(webp(0x10))).toBe(false);
  expect(isAnimated(png("IHDR", "acTL", "IDAT"))).toBe(true);
  expect(isAnimated(png("IHDR", "IDAT"))).toBe(false);
  // Damaged ones, and other files.
  for (let end = 0; end < 30; end++) expect(isAnimated(gif(extension, frame).slice(0, end))).toBe(false);
  expect(isAnimated(new Uint8Array(100))).toBe(false);
});

test("a large picture that moves is kept as it is", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/webp;base64,AAAA");
  editor.open("C:\\Stories\\Test", blank);
  const large = new Uint8Array(500_000);
  const file = (bytes: Uint8Array, name: string) => new File([bytes as never, large], name, { type: "image/gif" });
  await importPicture(file(gif(frame, frame), "rain.gif"));
  await importPicture(file(gif(frame), "still.gif"));
  expect(desktop.pictures["rain.gif"]).toMatch(/^data:image\/gif/);
  expect(desktop.pictures["still.gif"]).toMatch(/^data:image\/webp/);
});
