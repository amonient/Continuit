// Puts the page that stories are exported to together from the parts in
// `src/page` and the story engine, all in one text. The interface imports it
// as "virtual:story-page".

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { build, type Plugin, type Rolldown } from "vite";

const id = "virtual:story-page";
const from = (file: string) => fs.readFileSync(path.join("src/page", file), "utf8");

/** Compiles the engine for browsers. Gives it in base64. */
async function engine(): Promise<string> {
  const target = "wasm32-unknown-unknown";
  // In a folder of its own, so as not to wait for another build of the app.
  const folder = "target/page";
  const args = ["build", "-p", "continuit-page", "--locked", "--profile", "page"];
  await promisify(execFile)("cargo", [...args, "--target", target, "--target-dir", folder]);
  return fs.readFileSync(`${folder}/${target}/page/continuit_page.wasm`, "base64");
}

async function script(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: "warn",
    build: {
      write: false,
      target: "es2020",
      lib: { entry: "src/page/main.ts", name: "page", formats: ["iife"] },
    },
  });
  const [{ output }] = result as Rolldown.RolldownOutput[];
  return output[0].code;
}

async function page(): Promise<string> {
  const [compiled, code] = await Promise.all([engine(), script()]);
  const parts = {
    style: from("reader.css"),
    engine: compiled,
    licences: from("licences.txt"),
    script: code,
  };
  let text = from("page.html");
  for (const [name, part] of Object.entries(parts)) {
    if (/<\/(script|style)|<!--/i.test(part)) throw Error(`The ${name} would break the page.`);
    text = text.replace(`/* ${name} */`, () => part);
  }
  return text;
}

export const storyPage: Plugin = {
  name: "story-page",
  resolveId: (source) => (source === id ? `\0${id}` : undefined),
  async load(source) {
    if (source !== `\0${id}`) return;
    for (const file of fs.readdirSync("src/page")) this.addWatchFile(path.resolve("src/page", file));
    return `export default ${JSON.stringify(await page())};`;
  },
};
