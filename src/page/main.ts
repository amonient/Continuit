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

/** Since 2022: Safari 15.4, Firefox 104 and Chrome 97. The guide says so too. */
const isNewEnough =
  typeof Array.prototype.findLastIndex === "function" &&
  typeof Object.hasOwn === "function" &&
  typeof HTMLDialogElement === "function";

(isNewEnough ? load(text("engine"), text("story")) : Promise.reject(Error("This browser is too old.")))
  .then((play) => read(JSON.parse(text("story")), play, look))
  .catch((error: unknown) => {
    console.error(error);
    const said = document.createElement("p");
    said.lang = "en";
    said.className = "aside";
    said.textContent =
      "This browser cannot play the story. Try a newer one, such as Chrome, Edge, Firefox or Safari, on a computer.";
    const now = document.getElementById("now")!;
    now.textContent = "";
    now.append(said);
  });
