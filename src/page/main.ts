/** Where an exported page begins. It becomes one script inside the page. */

import { load } from "./engine";
import { dress, type Look } from "./look";
import { read } from "./reader";

const text = (id: string) => document.getElementById(id)!.textContent;

const look = JSON.parse(text("look")) as Look;
const dark = matchMedia("(prefers-color-scheme: dark)");
const wear = () => dress(document.documentElement.style, look, dark.matches);
wear();
dark.onchange = wear;

load(text("engine"), text("story"))
  .then((play) => read(JSON.parse(text("story")), play, look))
  .catch((error: unknown) => {
    console.error(error);
    const said = document.createElement("p");
    said.lang = "en";
    said.className = "aside";
    said.textContent =
      "This browser cannot play the story. Try a newer one, such as Chrome, Edge, Firefox or Safari, on a computer.";
    document.getElementById("now")!.replaceChildren(said);
  });
