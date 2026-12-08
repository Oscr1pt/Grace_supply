import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:5227";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "receipt-print.spec.mjs",
  use: { baseURL: origin, browserName: "chromium" },
  webServer: {
    command:
      "node ./node_modules/vite/bin/vite.js --config tests/fixtures/searchable-select-vite.config.mjs --host 127.0.0.1 --port 5227 --strictPort",
    url: origin + "/tests/fixtures/receipt-print.html",
  },
});
