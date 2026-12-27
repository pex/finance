import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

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

export default defineConfig({
  // Relative paths: the site is served from /finance/, maybe from its own domain later.
  base: "./",
  build: { target: "es2023", assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [
    solid(),
    {
      // Build only: the dev server needs a connection to the browser.
      name: "csp",
      apply: "build",
      transformIndexHtml: () => [
        { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
      ],
    },
  ],
  test: { include: ["tests/**/*.test.ts"] },
});
