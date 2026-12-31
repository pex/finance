import solid from "@solidjs/vite-plugin";
import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";
import { planGuide } from "./src/guide/guide.ts";
import { GUIDE_FILE, startPrompt } from "./src/ui/ai.ts";
import { LICENSES_FILE } from "./src/ui/labels.ts";

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const guide = () => startPrompt(planGuide(read("src/guide/plan-guide.md"), read("examples/plan.json")));

export default defineConfig({
  // Relative paths: the site is served from /finance/, maybe from its own domain later.
  base: "./",
  // The licenses of the bundled packages ask to be passed on with them. Vite collects them, the font included.
  build: { license: { fileName: LICENSES_FILE }, target: "es2023", assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [
    solid(),
    {
      // Build only: the dev server needs a connection to the browser.
      name: "csp",
      apply: "build",
      transformIndexHtml: () => process.env.DRAFT ? [] : [
        { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
      ],
    },
    {
      name: "plan-guide",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: GUIDE_FILE, source: guide() });
      },
      configureServer(server) {
        server.middlewares.use(`/${GUIDE_FILE}`, (_, response) => {
          response.setHeader("Content-Type", "text/plain; charset=utf-8");
          response.end(guide());
        });
      },
    },
  ],
  test: { include: ["tests/**/*.test.ts"] },
});
