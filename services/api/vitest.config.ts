// A second test lane beside `bun test` (tests/*.test.ts): these files run in
// workerd with the bindings wrangler.jsonc declares, so the runtime and the
// real ratelimits binding are what is tested. The `cloudflareTest()` plugin is
// the Vitest 4+ shape on purpose; the older defineWorkersConfig helper is gone.
// Every file shares one runtime (isolate: false, maxWorkers: 1), so keys are
// namespaced per file and bindings are stubbed on a copy of `env`, never on it.
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Deploys pass it with --var; wrangler.jsonc declares no vars.
      miniflare: { bindings: { ALLOWED_ORIGIN: "https://gatezh.com" } },
    }),
  ],
  test: {
    include: ["tests/workers/**/*.test.ts"],
    isolate: false,
    maxWorkers: 1,
  },
});
