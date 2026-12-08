import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:5226";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "barcode-print.spec.mjs",
  use: { baseURL: origin, browserName: "chromium" },
  webServer: {
    command:
      "node ./node_modules/vite/bin/vite.js --config tests/fixtures/searchable-select-vite.config.mjs --host 127.0.0.1 --port 5226 --strictPort",
    url: origin + "/tests/fixtures/barcode-print.html",
  },
});
