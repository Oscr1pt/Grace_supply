// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, cloudflare (build-only),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... } }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { spawnSync } from "node:child_process";

const buildCommit = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
  encoding: "utf8",
  timeout: 3000,
});
const version = buildCommit.status === 0 ? buildCommit.stdout.trim() : null;

// Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
// @cloudflare/vite-plugin builds from this — wrangler.jsonc main alone is insufficient.
export default defineConfig({
  vite: { define: { __GRACE_BUILD_VERSION__: JSON.stringify(version) } },
  tanstackStart: {
    server: { entry: "server" },
  },
});
