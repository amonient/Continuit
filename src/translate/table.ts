/** Reads the rows of a spreadsheet that someone else has worked on. */

export type Table = string[][];

const notOne = "This is not a spreadsheet that Continuit can read. Save it as an Excel workbook (.xlsx) or as CSV.";

/** Gives the sheets in an Excel workbook, or the one in a text file with commas. */
export async function readTables(file: Uint8Array): Promise<Table[]> {
  if (file[0] === 0x50 && file[1] === 0x4b) return readWorkbook(file);
  // The start of an old Excel file, and of what is not text at all.
  if (file[0] === 0xd0 && file[1] === 0xcf) throw new Error(notOne);
  const table = readSeparated(textOf(file));
  if (table.some((row) => row.some((cell) => cell.includes("\0")))) throw new Error(notOne);
  return [table];
}

// ---- Text with commas ----

function textOf(file: Uint8Array): string {
  if (file[0] === 0xff && file[1] === 0xfe) return new TextDecoder("utf-16le").decode(file);
  if (file[0] === 0xfe && file[1] === 0xff) return new TextDecoder("utf-16be").decode(file);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(file);
  } catch {
    // What Excel writes on Windows when it is not asked for UTF-8.
    return new TextDecoder("windows-1252").decode(file);
  }
}

function readSeparated(text: string): Table {
  const first = /^[^\r\n]*/.exec(text)![0];
  const count = (mark: string) => first.split(mark).length;
  // Excel uses semicolons where a comma is for decimals.
  const separator = [",", ";", "\t"].reduce((best, mark) => (count(mark) > count(best) ? mark : best));
  const rows: Table = [[]];
  let at = 0;
  while (at < text.length) {
    let cell = "";
    if (text[at] === '"') {
      const quoted = /"((?:[^"]|"")*)"?/y;
      quoted.lastIndex = at;
      const match = quoted.exec(text)!;
      cell = match[1]!.replaceAll('""', '"');
      at += match[0].length;
    }
    const start = at;
    while (at < text.length && text[at] !== separator && text[at] !== "\n" && text[at] !== "\r") at++;
    rows.at(-1)!.push(tidy(cell + text.slice(start, at)));
    if (text[at] === separator) {
      at++;
      if (at === text.length) rows.at(-1)!.push("");
    } else if (at < text.length) {
      at += text[at] === "\r" && text[at + 1] === "\n" ? 2 : 1;
      if (at < text.length) rows.push([]);
    }
  }
  return rows;
}

const tidy = (text: string) => text.replace(/\r\n?/g, "\n");

// ---- Excel ----

async function readWorkbook(file: Uint8Array): Promise<Table[]> {
  try {
    const parts = partsOf(file);
    const read = async (name: string) => {
      const part = parts.get(name.toLowerCase());
      return part && parse(new TextDecoder().decode(await part()));
    };
    const workbook = "xl/workbook.xml";
    const [book, relations, strings] = await Promise.all([
      read(workbook),
      read("xl/_rels/workbook.xml.rels"),
      read("xl/sharedStrings.xml"),
    ]);
    if (!book || !relations) throw new Error(notOne);
    const shared = strings ? all(strings, "si").map(said) : [];
    const targets = new Map(
      all(relations, "Relationship").map((one) => [one.getAttribute("Id"), one.getAttribute("Target") ?? ""]),
    );
    const sheets = all(book, "sheet").map(async (sheet) => {
      const id = [...sheet.attributes].find(({ localName, prefix }) => localName === "id" && prefix)?.value;
      const target = targets.get(id ?? "") ?? "";
      const found = await read(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
      return found ? rowsOf(found, shared) : [];
    });
    return await Promise.all(sheets);
  } catch {
    throw new Error(notOne);
  }
}

/** The files in a zip file, by name. Each is only unpacked when it is asked for. */
function partsOf(file: Uint8Array): Map<string, () => Promise<Uint8Array>> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const name = (at: number, length: number) =>
    new TextDecoder().decode(file.subarray(at, at + length)).replaceAll("\\", "/").toLowerCase();
  // The list is at the end, before a comment of any length.
  let end = file.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) end--;
  const parts = new Map<string, () => Promise<Uint8Array>>();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    const packing = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    parts.set(name(at + 46, nameLength), async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const packed = file.slice(start, start + size);
      if (packing === 0) return packed;
      const unpacked = new Response(packed).body!.pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(unpacked).arrayBuffer());
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return parts;
}

function parse(xml: string): Document {
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  if (parsed.querySelector("parsererror")) throw new Error(notOne);
  return parsed;
}

const all = (within: Document | Element, name: string) => [...within.getElementsByTagNameNS("*", name)];

/** A text that may be in pieces, each with a style of its own. */
function said(element: Element): string {
  return all(element, "t")
    .filter((t) => (t.parentNode as Element).localName !== "rPh")
    .map((t) => t.textContent)
    .join("")
    .replace(/_x([0-9a-f]{4})_/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\r\n?/g, "\n");
}

/** As in Excel. */
const mostColumns = 16_384;

function rowsOf(sheet: Document, shared: string[]): Table {
  return all(sheet, "row").map((row) => {
    const cells: string[] = [];
    // Where a cell is that does not say so itself.
    let next = 0;
    for (const cell of all(row, "c")) {
      const letters = /^[A-Z]+/.exec(cell.getAttribute("r") ?? "")?.[0];
      const column = letters
        ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1
        : next;
      next = column + 1;
      const type = cell.getAttribute("t");
      const value = all(cell, "v")[0]?.textContent ?? "";
      const text =
        type === "s" ? (shared[Number(value)] ?? "") : type === "inlineStr" ? said(cell) : type === "e" ? "" : tidy(value);
      // One that only has a style, or is past the last column there can be, makes no long row.
      if (!text || column >= mostColumns) continue;
      while (cells.length < column) cells.push("");
      cells[column] = text;
    }
    return cells;
  });
}
