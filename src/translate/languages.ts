/** The languages a story can be in, by code. */

const codes =
  "af sq am ar hy az eu be bn bs bg ca zh-Hans zh-Hant hr cs da nl en en-GB en-US eo et fil fi fr fr-CA gl ka de el gu he hi hu is id ga it ja kn kk km ko ky lo la lv lt mk ms ml mr mn ne nb nn fa pl pt pt-BR pt-PT pa ro ru gd sr sk sl so es es-419 es-ES sw sv ta te th tr uk ur uz vi cy yi zu".split(" ");

/** What a story is written in until the author says otherwise. */
export const usual = "en";

const english = new Intl.DisplayNames(["en"], { type: "language" });

export function languageName(code: string): string {
  try {
    return english.of(code) ?? code;
  } catch {
    // Not a code at all.
    return code;
  }
}

/** Whether a project can have it. The same as `Language` in the engine, which opens no project with another. */
export function isLanguage(code: string): boolean {
  return /^(?!(?:aux|con|nul|prn)(?:-|$))[a-z]{2,3}(-[A-Z][a-z]{3})?(-(?:[A-Z]{2}|[0-9]{3}))?$/.test(code);
}

export const languages: [code: string, name: string][] = codes
  .map((code): [string, string] => [code, languageName(code)])
  .sort(([, a], [, b]) => a.localeCompare(b, "en"));
