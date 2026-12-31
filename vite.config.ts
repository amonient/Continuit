import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import { marked } from "marked";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { storyPage } from "./scripts/page.ts";

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** The pages of the guide window, made from the texts in the repository. */
const texts: Record<string, () => string> = {
  "/guide.html": () =>
    marked
      .parse(fs.readFileSync("docs/guide.md", "utf8"), { async: false })
      // Links go to headings, as they do on GitHub.
      .replaceAll(/<(h[23])>(.*?)<\/h/g, (_, tag, title: string) => {
        const id = title.toLowerCase().replaceAll(/[^a-z0-9 -]/g, "").replaceAll(" ", "-");
        return `<${tag} id="${id}">${title}</h`;
      })
      .replaceAll('src="images/', 'src="/docs/images/'),
  "/licences.html": () => {
    const [own, others] = ["LICENSE", "THIRD-PARTY-NOTICES.txt"].map((file) =>
      escape(fs.readFileSync(file, "utf8")),
    );
    return `<pre>${own}</pre><h2>Made with</h2><pre>${others}</pre>`;
  },
};

const guide: Plugin = {
  name: "guide",
  transformIndexHtml: {
    order: "pre",
    handler: (html, { path }) => html.replace("<!-- text -->", () => texts[path]?.() ?? ""),
  },
  handleHotUpdate({ file, server }) {
    if (file.endsWith("/docs/guide.md")) server.ws.send({ type: "full-reload" });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), guide, storyPage],
  build: { rolldownOptions: { input: ["index.html", "guide.html", "licences.html"] } },
  // Keep Rust errors visible in the terminal.
  clearScreen: false,
  server: {
    // Must match devUrl in src-tauri/tauri.conf.json.
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**"] },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"],
  },
});
