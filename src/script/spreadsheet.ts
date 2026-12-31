/** Every text that players read, one to a row, as an Excel file. */

import type { Project } from "../story/model";
import { withNames } from "../story/text";
import { officeRelations, part, relations, script, wrap, xml, type FilePart } from "./script";

const sheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const kind = (name: string) =>
  `application/vnd.openxmlformats-officedocument.spreadsheetml.${name}+xml`;

/** The most that fits in a cell. */
const longest = 32_767;

const columns: [name: string, width: number][] = [
  ["ID", 18],
  ["Part", 22],
  ["Scene", 26],
  ["Type", 10],
  ["Speaker", 16],
  ["Emotion", 14],
  ["Only if", 26],
  ["Text", 80],
  ["Text with IDs", 60],
];

export function spreadsheetRows(project: Project): string[][] {
  const rows = script(project).flatMap(({ title, scenes }) =>
    scenes.flatMap((scene) =>
      scene.rows.flatMap((row) => {
        if (row.type === "aside" || !row.text) return [];
        const { speaker, emotion, onlyIf } =
          row.type === "line"
            ? { ...row, speaker: row.speaker ?? "Narrator" }
            : { speaker: "", emotion: "", onlyIf: row.type === "option" ? row.onlyIf : "" };
        const type = { line: "Line", prompt: "Question", option: "Option" }[row.type];
        const text = withNames(row.text, project.world);
        // A game needs the IDs, so they are there for whoever puts texts back.
        const raw = text === row.text ? "" : row.text;
        return [[row.id, title ?? "", scene.name, type, speaker, emotion, onlyIf, text, raw]];
      }),
    ),
  );
  const hasIds = rows.some((row) => row.at(-1) !== "");
  const all = [columns.map(([name]) => name), ...rows];
  return hasIds ? all : all.map((row) => row.slice(0, -1));
}

export function spreadsheetParts(project: Project): FilePart[] {
  const title = project.settings.name || "Untitled";
  const rows = spreadsheetRows(project);
  const letter = (column: number) => String.fromCharCode(65 + column);
  const cells = rows.map((row, r) => {
    // Written as text, so that no line can turn into a formula.
    const filled = row.map((text, c) =>
      text === ""
        ? ""
        : `<c r="${letter(c)}${r + 1}" s="${r === 0 ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${xml(text.slice(0, longest))}</t></is></c>`,
    );
    return `<row r="${r + 1}">${filled.join("")}</row>`;
  });
  const last = letter(rows[0]!.length - 1);
  const widths = rows[0]!.map(
    (_, c) => `<col min="${c + 1}" max="${c + 1}" width="${columns[c]![1]}" customWidth="1"/>`,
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

const styles = `<styleSheet xmlns="${sheet}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
