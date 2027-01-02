/** Every text that players read, one to a row, as an Excel file. */

import type { Project } from "../story/model";
import { withNames } from "../story/text";
import { languageName } from "../translate/languages";
import { originals, scriptTexts, stateOf, type State } from "../translate/texts";
import { officeRelations, part, relations, wrap, xml, type FilePart } from "./script";

const sheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const kind = (name: string) =>
  `application/vnd.openxmlformats-officedocument.spreadsheetml.${name}+xml`;

/** The most that fits in a cell. */
const longest = 32_767;

function cut(text: string): string {
  if (text.length <= longest) return text;
  // Half of a sign, such as an emoji, would break the file.
  return text.slice(0, /[\ud800-\udbff]/.test(text[longest - 1]!) ? longest - 1 : longest);
}

/** Whether a cell is so full that the end of the text may not be in it. */
export function mayBeCut(cell: string): boolean {
  return cell.length >= longest - 1;
}

const columns: [name: string, width: number][] = [
  ["ID", 18],
  ["Part", 22],
  ["Scene", 26],
  ["Type", 10],
  ["Speaker", 16],
  ["Emotion", 14],
  ["Only if", 26],
  ["Text", 80],
];
const ids: [name: string, width: number] = ["Text with IDs", 60];
/** Only for when the file comes back, so it is hidden. */
const check: [name: string, width: number] = ["Check", 18];

/** What a translator is told about each text. */
const toDo: Record<State, string> = {
  missing: "New",
  changed: "The text changed",
  values: "Check the braces",
  done: "",
};

/**
 * Tells whether the text in a cell is still what was exported. Files come back
 * from people who changed some of it, while the author went on with the rest.
 */
export function checkOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const character of cut(text).trim()) {
    const code = character.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return [a ^ (b >>> 15), b ^ (a >>> 13)].map((half) => (half >>> 0).toString(36)).join("");
}

/** With a language, it has what there is to translate, and room to do it in. */
export function spreadsheetRows(project: Project, language?: string): string[][] {
  return wholeRows(project, language).map((row) => row.map(cut));
}

/** How many texts do not fit in the file as a whole. */
export function countCut(project: Project, language?: string): number {
  return wholeRows(project, language).filter((row) => row.some((text) => text.length > longest)).length;
}

function wholeRows(project: Project, language?: string): string[][] {
  const texts = (language && project.translations?.[language]?.texts) || {};
  const found = language ? originals(project) : scriptTexts(project);
  const rows = found.map((original) => {
    const { key, text, isScript, part, scene, type, speaker, emotion, onlyIf } = original;
    const names = (text: string) => (isScript ? withNames(text, project.world) : text);
    const shown = names(text);
    const translated = texts[key];
    return [
      ...[key, part, scene?.name ?? "", type, speaker, emotion, onlyIf, shown],
      ...(language ? [names(translated?.to ?? ""), toDo[stateOf(original, translated)]] : []),
      // A game needs the IDs, so they are there for whoever puts texts back.
      shown === text ? "" : text,
      ...(language ? [] : [checkOf(shown)]),
    ];
  });
  const head = columnsFor(language).map(([name]) => name);
  const idsAt = head.indexOf(ids[0]);
  const all = [head, ...rows];
  return rows.some((row) => row[idsAt] !== "") ? all : all.map((row) => row.filter((_, c) => c !== idsAt));
}

function columnsFor(language?: string): [name: string, width: number][] {
  // The code is how the file is recognised when it comes back.
  const own: [string, number][] = language
    ? [[`${languageName(language)} (${language})`, 80], ["To do", 18]]
    : [];
  return [...columns, ...own, ids, ...(language ? [] : [check])];
}

export function spreadsheetParts(project: Project, language?: string): FilePart[] {
  const title = project.settings.name || "Untitled";
  const rows = spreadsheetRows(project, language);
  const widthOf = new Map(columnsFor(language));
  const letter = (column: number) => String.fromCharCode(65 + column);
  const cells = rows.map((row, r) => {
    // Written as text, so that no line can turn into a formula. That goes for
    // what is yet to be typed as well, so empty cells are there too.
    const filled = row.map((text, c) => {
      const cell = `<c r="${letter(c)}${r + 1}" s="${r === 0 ? 1 : 2}"`;
      if (text === "") return language ? `${cell}/>` : "";
      return `${cell} t="inlineStr"><is><t xml:space="preserve">${written(text)}</t></is></c>`;
    });
    return `<row r="${r + 1}">${filled.join("")}</row>`;
  });
  const last = letter(rows[0]!.length - 1);
  const widths = rows[0]!.map(
    (name, c) =>
      `<col min="${c + 1}" max="${c + 1}" width="${widthOf.get(name)}" customWidth="1"${name === check[0] ? ' hidden="1"' : ""}/>`,
  );
  return [
    ...wrap(title, "xl/workbook.xml", {
      "xl/workbook.xml": kind("sheet.main"),
      "xl/worksheets/sheet1.xml": kind("worksheet"),
      "xl/styles.xml": kind("styles"),
    }),
    relations("xl/_rels/workbook.xml.rels", [
      [`${officeRelations}/worksheet`, "worksheets/sheet1.xml"],
      [`${officeRelations}/styles`, "styles.xml"],
    ]),
    part(
      "xl/workbook.xml",
      `<workbook xmlns="${sheet}" xmlns:r="${officeRelations}"><sheets><sheet name="Script" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    part("xl/styles.xml", styles),
    part(
      "xl/worksheets/sheet1.xml",
      `<worksheet xmlns="${sheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.join("")}</cols><sheetData>${cells.join("")}</sheetData><autoFilter ref="A1:${last}${rows.length}"/></worksheet>`,
    ),
  ];
}

/** Excel reads "_x0041_" as the character with that number. */
function written(text: string): string {
  return xml(text.replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_"));
}

const styles = `<styleSheet xmlns="${sheet}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
