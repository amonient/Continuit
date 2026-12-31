// Writes THIRD-PARTY-NOTICES.txt: the licences of everything that ends up in
// the app. Those of what ends up in an exported web page go in a file of their
// own, which is put in the page. With --check, only says whether the files are
// up to date.
//
// Stops at a licence that nobody has looked at yet. Before adding one to
// `accepted`, make sure that Continuit can be given away under it.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const accepted = [
  "MIT",
  "MIT-0",
  "ISC",
  "0BSD",
  "Zlib",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Unlicense",
  "CC0-1.0",
  "Unicode-3.0",
  "Apache-2.0",
  "OFL-1.1",
  // Lets the rest of the app have another licence. Asks that people are told
  // where the source of these parts is, which the links do.
  "MPL-2.0",
];
/** The same file whichever system it is made on. */
const systems = [
  "x86_64-pc-windows-msvc",
  "x86_64-apple-darwin",
  "aarch64-apple-darwin",
  "x86_64-unknown-linux-gnu",
];

const mit = (holder) => `MIT License

Copyright (c) ${holder}

${fs.readFileSync("LICENSE", "utf8").split("\n").slice(4).join("\n").trim()}`;

const bsd = (holder) => `Copyright (c) ${holder}. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS
OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN
IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

/** Picks the first accepted licence of "A OR B", and all of "A AND B". */
function choose(expression, name) {
  const parts = (text, word) =>
    text.split(new RegExp(` ${word} (?![^(]*\\))`)).map((part) => part.replace(/^\((.*)\)$/, "$1"));
  const read = (text) => {
    const either = parts(text, "OR");
    if (either.length > 1) return accepted.map((id) => either.map(read).find((ids) => ids?.includes(id))).find(Boolean);
    const both = parts(text, "AND");
    if (both.length > 1) {
      const all = both.map(read);
      return all.every(Boolean) ? all.flat() : undefined;
    }
    return accepted.includes(text) ? [text] : undefined;
  };
  const chosen = read(expression.replaceAll(/\s*\/\s*/g, " OR "));
  if (!chosen) throw Error(`${name} has a licence that is not accepted yet: ${expression}`);
  return [...new Set(chosen)];
}

/** The licence files of a package, without those for a licence not chosen. */
function texts(folder, chosen) {
  const files = fs
    .readdirSync(folder)
    .filter((f) => /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(f))
    .filter((f) => fs.statSync(path.join(folder, f)).isFile())
    .sort();
  const names = { mit: "MIT", apache: "Apache-2.0", zlib: "Zlib", unlicense: "Unlicense", "0bsd": "0BSD", bsd: "BSD-3-Clause", cc0: "CC0-1.0" };
  const wanted = files.filter((f) => {
    const id = Object.keys(names).find((n) => f.toLowerCase().replace(/^licen[cs]e/, "").includes(n));
    return !id || chosen.some((c) => c.startsWith(names[id]));
  });
  return wanted.map((f) => fs.readFileSync(path.join(folder, f), "utf8").replaceAll("\r\n", "\n").trim());
}

const metadata = (() => {
  const filters = systems.flatMap((system) => ["--filter-platform", system]);
  const text = execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", ...filters], {
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(text);
})();

/** What one of our own packages is made with. */
function crates(root) {
  const { packages, resolve } = metadata;
  const byId = new Map(packages.map((p) => [p.id, p]));
  const nodes = new Map(resolve.nodes.map((n) => [n.id, n]));
  const waiting = [packages.find((p) => p.name === root).id];
  const used = new Set(waiting);
  while (waiting.length) {
    for (const { pkg, dep_kinds } of nodes.get(waiting.pop()).deps) {
      // Not what only builds or tests it.
      if (used.has(pkg) || !dep_kinds.some(({ kind }) => kind === null)) continue;
      used.add(pkg);
      waiting.push(pkg);
    }
  }
  return [...used]
    .map((id) => byId.get(id))
    .filter((p) => p.source)
    .map((p) => ({
      name: `${p.name} ${p.version}`,
      link: `https://crates.io/crates/${p.name}/${p.version}`,
      licence: p.license ?? "",
      by: p.authors.map((a) => a.replace(/ *<.*>/, "")).join(", "),
      folder: path.dirname(p.manifest_path),
    }));
}

function npm() {
  const { packages } = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
  return Object.entries(packages)
    .filter(([at, p]) => at && !at.includes("/@types/") && (!p.dev || at === "node_modules/tailwindcss"))
    .map(([at, p]) => {
      const name = at.split("node_modules/").at(-1);
      const { author } = JSON.parse(fs.readFileSync(`${at}/package.json`, "utf8"));
      return {
        name: `${name} ${p.version}`,
        link: `https://www.npmjs.com/package/${name}/v/${p.version}`,
        licence: p.license ?? "",
        by: (typeof author === "string" ? author : (author?.name ?? "")).replace(/ *<.*>/, ""),
        folder: at,
      };
    });
}

const withTexts = (part) => {
  const chosen = choose(part.licence, part.name);
  let found = texts(part.folder, chosen);
  // Some say which licence they have without including its text.
  const holder = part.by || `the ${part.name} authors`;
  if (!found.length && chosen.includes("MIT")) found = [mit(holder)];
  if (!found.length && chosen.includes("BSD-3-Clause")) found = [bsd(holder)];
  return { ...part, chosen, texts: found };
};
const rust = {
  name: "Rust standard library",
  link: "https://github.com/rust-lang/rust",
  chosen: ["MIT"],
  texts: [mit("The Rust Project Contributors")],
};
const parts = [...crates("continuit"), ...npm()].map(withTexts);
parts.push(
  rust,
  {
    // Comes inside webview2-com-sys.
    name: "Microsoft WebView2 loader",
    link: "https://www.nuget.org/packages/Microsoft.Web.WebView2",
    chosen: ["BSD-3-Clause"],
    texts: [bsd("Microsoft Corporation")],
  },
);

// The text of this one is the same for everyone.
const mpl = parts.find((p) => p.chosen[0] === "MPL-2.0" && p.texts.length)?.texts;
for (const part of parts) {
  if (!part.texts.length && part.chosen[0] === "MPL-2.0") part.texts = mpl ?? [];
  if (!part.texts.length) throw Error(`${part.name} has no licence text`);
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const line = "-".repeat(78);

function notices(parts, about) {
  // Many share one text word for word.
  const groups = new Map();
  for (const part of parts) {
    const key = part.texts.join("\n\n");
    groups.set(key, [...(groups.get(key) ?? []), part]);
  }
  const sections = [...groups]
    .map(([text, users]) => {
      const names = users.map((p) => `${p.name} (${p.chosen.join(" and ")})\n  ${p.link}`).sort(compare);
      return `${line}\n${names.join("\n")}\n\n${text}\n`;
    })
    .sort(compare);
  return `${about}\n\n${sections.join("\n")}`;
}

const own = { name: "Continuit", link: "https://github.com/amonient/Continuit", chosen: ["MIT"] };
own.texts = [fs.readFileSync("LICENSE", "utf8").replaceAll("\r\n", "\n").trim()];
const files = {
  "THIRD-PARTY-NOTICES.txt": notices(
    parts,
    "Continuit is made with the work of many others. These are their licences.\nContinuit itself has the MIT licence.",
  ),
  "src/page/licences.txt": notices(
    [own, rust, ...crates("continuit-page").map(withTexts)],
    "What plays the story in this page is made with these. The story is its author's own.",
  ),
};

for (const [file, result] of Object.entries(files)) {
  if (!process.argv.includes("--check")) {
    fs.writeFileSync(file, result);
  } else if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== result) {
    console.error(`${file} is out of date. Run: npm run notices`);
    process.exit(1);
  }
  console.log(`${file}: ${Math.round(result.length / 1024)} KB`);
}
