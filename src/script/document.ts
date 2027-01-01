/** The script as a Word document. */

import { anyOtherAnswer } from "../story/answers";
import type { Project } from "../story/model";
import { runs, withNames } from "../story/text";
import { officeRelations, part, relations, script, wrap, xml, type FilePart, type Place, type Row } from "./script";

const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const kind = (name: string) =>
  `application/vnd.openxmlformats-officedocument.wordprocessingml.${name}+xml`;

function run(text: string, look = ""): string {
  const properties = look && `<w:rPr>${look}</w:rPr>`;
  const lines = text.split("\n").map((line) => `<w:t xml:space="preserve">${xml(line)}</w:t>`);
  return `<w:r>${properties}${lines.join("<w:br/>")}</w:r>`;
}

const paragraph = (style: string, ...content: string[]) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${content.join("")}</w:p>`;

const muted = '<w:rStyle w:val="Muted"/>';

export function documentParts(project: Project): FilePart[] {
  const title = project.settings.name || "Untitled";
  const parts = script(project);
  // Bookmarks only allow some characters, and IDs can have others.
  const marks = new Map(parts.flatMap((p) => p.scenes).map(({ id }, index) => [id, index + 1]));
  const hasParts = parts.some((p) => p.title !== null);

  /** The author's words, with their styles and the names of values. */
  const said = (text: string, look = "") =>
    runs(withNames(text, project.world), () => undefined)
      .map(({ text, bold, italic }) =>
        run(text, `${look}${bold ? "<w:b/>" : ""}${italic ? "<w:i/>" : ""}`),
      )
      .join("") || run("Nothing written yet", muted);
  const link = ({ name, scene }: Place) => {
    const text = run(name, muted);
    return scene ? `<w:hyperlink w:anchor="scene${marks.get(scene)}">${text}</w:hyperlink>` : text;
  };
  const only = (when: string) => (when ? run(`  Only if ${when}`, muted) : "");

  function row(row: Row): string {
    switch (row.type) {
      case "line": {
        if (row.speaker === null) {
          return paragraph("Line", ...(row.onlyIf ? [run(`Only if ${row.onlyIf}  `, muted)] : []), said(row.text));
        }
        const emotion = row.emotion ? run(` (${row.emotion})`, "<w:i/>") : "";
        return (
          paragraph("Speaker", run(row.speaker, "<w:b/>"), emotion, only(row.onlyIf)) +
          paragraph("Line", said(row.text))
        );
      }
      case "prompt":
        return paragraph("Line", said(row.text));
      case "option":
        return (
          paragraph(
            "Option",
            ...(row.answer === "typed" ? [run("If they type  ", muted)] : []),
            row.answer === "other" ? run(anyOtherAnswer, muted) : said(row.text),
            only(row.onlyIf),
          ) +
          paragraph("Result", ...(row.then ? [run(`${row.then}. `, muted)] : []), run("→ ", muted), link(row.to))
        );
      case "words":
        return paragraph(
          "Line",
          run(row.isTurn ? `${row.onlyIf[0]!.toUpperCase()}${row.onlyIf.slice(1)}  ` : row.onlyIf ? `If ${row.onlyIf}  ` : "Otherwise  ", muted),
          row.text ? said(row.text) : run("Nothing", muted),
        );
      case "aside":
        return paragraph("Aside", run(row.to ? `${row.text} → ` : row.text, muted), row.to ? link(row.to) : "");
    }
  }

  const body = parts.flatMap((part) => [
    ...(part.title === null ? [] : [paragraph("Heading1", run(part.title))]),
    ...part.scenes.flatMap((scene) => {
      const mark = marks.get(scene.id);
      return [
        paragraph(
          hasParts ? "Heading2" : "Heading1",
          `<w:bookmarkStart w:id="${mark}" w:name="scene${mark}"/>`,
          run(scene.name),
          `<w:bookmarkEnd w:id="${mark}"/>`,
        ),
        ...(scene.about.length > 0 ? [paragraph("Aside", run(scene.about.join(". "), muted))] : []),
        ...scene.rows.map(row),
      ];
    }),
  ]);
  const document = [
    paragraph("Title", run(title)),
    ...body,
    '<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1500" w:bottom="1300" w:left="1500" w:header="700" w:footer="600" w:gutter="0"/></w:sectPr>',
  ];

  return [
    ...wrap(title, "word/document.xml", {
      "word/document.xml": kind("document.main"),
      "word/styles.xml": kind("styles"),
      "word/footer.xml": kind("footer"),
    }),
    relations("word/_rels/document.xml.rels", [
      [`${officeRelations}/styles`, "styles.xml"],
      [`${officeRelations}/footer`, "footer.xml"],
    ]),
    part("word/styles.xml", styles),
    part(
      "word/footer.xml",
      `<w:ftr xmlns:w="${word}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr=" PAGE ">${run("1", muted)}</w:fldSimple></w:p></w:ftr>`,
    ),
    part(
      "word/document.xml",
      `<w:document xmlns:w="${word}" xmlns:r="${officeRelations}"><w:body>${document.join("")}</w:body></w:document>`,
    ),
  ];
}

/** Sizes are in half points, and spaces in twentieths of one. */
function style(id: string, name: string, paragraph: string, text = ""): string {
  return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${paragraph}</w:pPr><w:rPr>${text}</w:rPr></w:style>`;
}

const keep = "<w:keepNext/>";
const space = (before: number, after: number) => `<w:spacing w:before="${before}" w:after="${after}"/>`;
const heading = (level: number) => `<w:outlineLvl w:val="${level}"/>`;

const styles = `<w:styles xmlns:w="${word}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style>
<w:style w:type="character" w:customStyle="1" w:styleId="Muted"><w:name w:val="Muted"/><w:rPr><w:color w:val="5F6368"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>
${style("Title", "Title", space(0, 360), '<w:b/><w:sz w:val="48"/><w:szCs w:val="48"/>')}
${style("Heading1", "heading 1", keep + space(480, 120) + heading(0), '<w:b/><w:sz w:val="34"/><w:szCs w:val="34"/>')}
${style("Heading2", "heading 2", keep + space(360, 80) + heading(1), '<w:b/><w:sz w:val="27"/><w:szCs w:val="27"/>')}
${style("Speaker", "Speaker", keep + space(160, 0))}
${style("Line", "Line", space(0, 120))}
${style("Option", "Option", keep + space(80, 0) + '<w:ind w:left="425"/>')}
${style("Result", "Result", space(0, 80) + '<w:ind w:left="425"/>')}
${style("Aside", "Aside", space(0, 120))}
</w:styles>`;
