import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/** Specs that exercise Cloudflare's asset server rather than the Hugo output. */
const ASSETS_SPEC = /assets\.spec\.ts/;

/* The suite's own ports: `hugo server`, the assets project's `wrangler dev`,
   and the api Worker the site Worker's binding forwards /api/contact to. Never
   the dev stack's 1313 and 8787, and no server is reused (Playwright's
   default), so a port already held by a dev server or another tree's run
   fails with "already used" instead of being tested in this tree's place
   (gatezh/blog#168). Set them to run two suites side by side. */
const HUGO_PORT = Number(process.env.TEST_HUGO_PORT ?? 1414);
const ASSETS_PORT = Number(process.env.TEST_ASSETS_PORT ?? 8788);
const API_PORT = Number(process.env.TEST_API_PORT ?? 8789);

/* The two `wrangler dev` processes find each other through this registry: one
   per run, emptied first, because Playwright may SIGKILL a server and a stale
   entry would bind the site to a dead api. Separate processes because only one
   per config takes --var. */
const REGISTRY = join(tmpdir(), `www-e2e-registry-${ASSETS_PORT}`);

/**
 * Playwright configuration for Hugo site testing.
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./test-results",

  /* Run tests in parallel */
  fullyParallel: true,

  /* Fail the build on CI if you accidentally left test.only in the source code */
  forbidOnly: !!process.env.CI,

  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,

  /* A retry waits until every other test has finished and then runs alone, so its
     result reflects the test and not the load or leftovers around its first run.
     Does nothing with retries at 0.
     https://playwright.dev/docs/test-retries#retries */
  retryStrategy: "isolated",

  /* Two workers on CI, which is also Playwright's default (half the logical
     cores) on a 4-core public runner; pinned so a larger runner doesn't change
     it silently. This deliberately departs from Playwright's advice of one CI
     worker (https://playwright.dev/docs/ci): the suite is green on two and
     finishes in about half the time. Locally Playwright picks half the cores. */
  workers: process.env.CI ? 2 : undefined,

  /* Reporter configuration */
  reporter: [["html", { open: "never" }], ["list"]],

  /* On CI the diff capture can run `git fetch --depth=1` on the PR base
     (Playwright < 1.63.0, microsoft/playwright#42203), grafting the clone
     shallow after checkout, so every sitemap <lastmod> becomes that commit's
     date. The diff only enriches the HTML report. */
  captureGitInfo: { diff: false },

  /* Shared settings for all projects */
  use: {
    /* Base URL for navigation */
    baseURL: `http://localhost:${HUGO_PORT}`,

    /* Run in headless mode (required for containers) */
    headless: true,

    /* Collect trace on failure for debugging */
    trace: "on-first-retry",

    /* Take screenshot on failure */
    screenshot: "only-on-failure",

    /* The devcontainer image ships Chromium via apt at /usr/bin/chromium and sets
       PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1, so Playwright-managed browsers are never
       downloaded there. Point at the system binary when the image exports the path;
       undefined on the host and in CI, where Playwright uses its own browser. */
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },

  /* One desktop Chromium project runs every Hugo spec once; the few tests that
     need a phone viewport or a colour scheme set it themselves. Asset-server
     tests are excluded here: they need `wrangler dev`, not `hugo server`, and
     they run in the dedicated `assets` project below. */
  projects: [
    {
      name: "chromium",
      testIgnore: ASSETS_SPEC,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      /* The generated _headers and _redirects, and the 404 status, are applied
         by Cloudflare's asset server and cannot be exercised against `hugo
         server`. Without this project the only check on them would be the
         post-deploy verify job — i.e. after the build was already live. */
      name: "assets",
      testMatch: ASSETS_SPEC,
      use: { baseURL: `http://127.0.0.1:${ASSETS_PORT}` },
    },
  ],

  /* Run local dev servers before starting tests */
  webServer: [
    {
      // --renderToMemory is required for correctness, not speed: `hugo server`
      // otherwise writes into ./public and never prunes files a rebuild no
      // longer produces, so a test asserting a URL is *gone* would pass or fail
      // on leftovers from an earlier build rather than on the config under test.
      // --disableLiveReload keeps the injected livereload.js script and its
      // websocket out of the pages under test; production never has them.
      command: `hugo server --renderToMemory --disableLiveReload --bind 127.0.0.1 --port ${HUGO_PORT}`,
      // Playwright discards a web server's stdout by default, and Hugo prints
      // its build summary and WARN lines there: without this they never reach
      // the CI log.
      stdout: "pipe",
      url: `http://localhost:${HUGO_PORT}`,
      timeout: 120000,
    },
    {
      /* The api, started before the site. Local settings only: no Resend key
         and no Turnstile secret, so nothing it answers can send an email. */
      command:
        `rm -rf ${REGISTRY} && bunx wrangler dev -c ../api/wrangler.jsonc --local --ip 127.0.0.1 ` +
        `--port ${API_PORT}`,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      timeout: 60000,
      env: { WRANGLER_REGISTRY_PATH: REGISTRY },
    },
    {
      /* wrangler serves ./public, so the site has to be on disk first — this
         is the one place a real build is required rather than --renderToMemory.
         The site Worker forwards /api/contact to the api above. */
      command: `bun run build && bunx wrangler dev --local --port ${ASSETS_PORT} --ip 127.0.0.1`,
      // Public test values, never real keys. 1x00000000000000000000AA is
      // Cloudflare's documented always-pass Turnstile site key, for automated
      // tests; the PostHog token is a placeholder whose network calls the tests
      // stub out. Both put the real vendor snippets into the build, so the
      // assets project can show they run unmodified under the enforced CSP.
      // Merged over process.env by Playwright, not a replacement for it.
      env: {
        HUGO_PARAMS_TURNSTILESITEKEY: "1x00000000000000000000AA",
        HUGO_PARAMS_POSTHOGKEY: "phc_playwright_placeholder",
        // Stands in for the production reverse proxy (tests/assets.spec.ts).
        HUGO_PARAMS_POSTHOGAPIHOST: "https://proxy.example.test",
        WRANGLER_REGISTRY_PATH: REGISTRY,
      },
      url: `http://127.0.0.1:${ASSETS_PORT}/`,
      timeout: 180000,
    },
  ],
});
