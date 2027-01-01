// Checks that a tag, the app and the players all have the same version.

import fs from "node:fs";

const app = /^version = "(.+)"$/m.exec(fs.readFileSync("Cargo.toml", "utf8"))[1];
const { version: player } = JSON.parse(
  fs.readFileSync("unity/org.continuit.player/package.json", "utf8"),
);
const godot = /^const VERSION := "(.+)"$/m.exec(
  fs.readFileSync("godot/addons/continuit/continuit_story.gd", "utf8"),
)[1];

// Copies with no key in them could never be updated.
const { plugins } = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8"));
if (process.argv[2] && !plugins.updater.pubkey) {
  console.error("The public key for updates is not in tauri.conf.json. See Release in CONTRIBUTING.md.");
  process.exit(1);
}

const tag = (process.argv[2] ?? `v${app}`).replace(/^v/, "");
if (tag !== app || player !== app || godot !== app) {
  console.error(`The tag says ${tag}, Cargo.toml ${app}, the Unity player ${player} and the Godot player ${godot}.`);
  process.exit(1);
}
