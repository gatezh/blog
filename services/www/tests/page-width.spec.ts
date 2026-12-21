import { expect, type Page, test } from "@playwright/test";

// WCAG 1.4.10 Reflow: no sideways scroll from 320 px. Narrow bands (an unbreakable
// string, a gap too wide at one breakpoint) slip past spot checks, so every 8 px.
const FROM = 320;
const TO = 1440;
const STEP = 8;

// Windows' scrollbars take 15-17 px of the width that media queries count, so the sweep keeps one
// (Playwright's headless Chromium hides them) and makes every page show it.
test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    ignoreDefaultArgs: ["--hide-scrollbars"],
  },
});

test.skip(
  ({ browserName, isMobile }) => browserName !== "chromium" || isMobile,
  "Mobile emulation uses overlay scrollbars, and --hide-scrollbars is a Chromium switch",
);

// A sweep takes up to about 20 s locally; the default 30 s leaves a slow runner no room.
test.describe.configure({ mode: "parallel", timeout: 90_000 });

// The hardest content per layout: code blocks, tables, figures, long titles. The Turnstile
// widget is absent from this build; its narrow case is in assets.spec.ts.
const PAGES = [
  "/",
  "/posts/",
  "/posts/money-on-screen/",
  "/posts/docker-desktop-disk-full-macos/",
  "/posts/macos-secure-enclave-ssh-keys/",
  "/posts/publishing-multi-platform-docker-images-to-github-container-registry/",
  "/posts/how-to-host-angular-application-on-github-pages/",
  "/ever-learning/",
  "/ever-learning/mcp-what-it-is-and-why-it-matters-by-addy-osmani/",
  "/about/",
  "/contact/",
  "/early-projects/",
  "/projects/",
  "/talks/",
  "/upstream/",
  "/categories/",
  "/categories/github-pages/",
  "/404.html",
];

async function sidewaysScroll(page: Page): Promise<string[]> {
  const tooWide: string[] = [];
  for (let width = FROM; width <= TO; width += STEP) {
    await page.setViewportSize({ width, height: 800 });
    const { overflow, scrollbar } = await page.evaluate(async () => {
      const root = document.documentElement;
      root.style.overflowY = "scroll";
      // Two frames, so container queries and late layout settle.
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      return {
        overflow: root.scrollWidth - root.clientWidth,
        scrollbar: innerWidth - root.clientWidth,
      };
    });
    expect(scrollbar, "the window shows a scrollbar").toBeGreaterThan(0);
    if (overflow > 0) tooWide.push(`${width}px: ${overflow}px too wide`);
  }
  return tooWide;
}

for (const path of PAGES) {
  test(`${path} never scrolls sideways from ${FROM} to ${TO} px`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await sidewaysScroll(page)).toEqual([]);
  });
}
