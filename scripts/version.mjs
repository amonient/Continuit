// Checks that a tag, the app and the Unity player all have the same version.

import fs from "node:fs";

const app = /^version = "(.+)"$/m.exec(fs.readFileSync("Cargo.toml", "utf8"))[1];
const { version: player } = JSON.parse(
  fs.readFileSync("unity/org.continuit.player/package.json", "utf8"),
);
const tag = (process.argv[2] ?? `v${app}`).replace(/^v/, "");
if (tag !== app || player !== app) {
  console.error(`The tag says ${tag}, Cargo.toml ${app} and the Unity player ${player}.`);
  process.exit(1);
}
