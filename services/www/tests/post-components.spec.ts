import { test, expect } from "@playwright/test";

/**
 * The components of a reader-friendly post (docs/writing-posts.md), on the
 * post that uses them all: Money on Screen. Each test also checks the promise
 * the component makes, most of all that nothing a reader does moves the page.
 */

const POST = "/posts/money-on-screen/";
// An older post with numbered steps, a heading with code and the rail, but no tldr.
const OLDER = "/posts/docker-desktop-disk-full-macos/";

test.describe("Reader-friendly post", () => {
  test("lists its rules up front, linked, in place of the plain contents", async ({ page }) => {
    await page.goto(POST);
    const rules = page.locator(".tldr li a");
    await expect(rules).toHaveCount(14);
    await expect(page.locator(".toc")).toHaveCount(0);

    // Every entry points at a numbered rule heading on the page.
    for (const href of await rules.evaluateAll((as) => as.map((a) => a.getAttribute("href")))) {
      await expect(page.locator(`h3[id="${href?.slice(1)}"] .rule-num`)).toHaveCount(1);
    }
    // A part opener is read from its text, like the rule numbers.
    await expect(page.locator("h2.part .part-kicker")).toHaveText(["Part 1", "Part 2"]);
  });

  test("closes each rule with what the user gets, as a passing check", async ({ page }) => {
    await page.goto(POST);
    const gets = page.locator(".callout-gets");
    await expect(gets).toHaveCount(14);
    await expect(gets.first()).toContainText(
      "What the user gets: the part of the number that matters",
    );
  });

  test("hides the guess's results until asked, without changing the code's size", async ({
    page,
  }) => {
    await page.goto(POST);
    const guess = page.locator(".guess");
    const code = guess.locator("pre");
    const answer = guess.locator(".ans").first();
    const note = guess.locator(".guess-note");

    // The results are in the page (for feeds and the Markdown copy), drawn invisible.
    await expect(answer).toHaveText("0.30000000000000004");
    await expect(answer).toHaveCSS("color", "rgba(0, 0, 0, 0)");
    // Hidden, not just transparent, so a screen reader doesn't read it out.
    await expect(answer).toBeHidden();
    const size = async () => {
      const box = await code.boundingBox();
      return { width: box?.width, height: box?.height };
    };
    const before = await size();

    // Enter opens it, and its name follows the text on screen.
    const bar = guess.locator("summary");
    await expect(bar).toHaveAccessibleName(/Show the results$/);
    await bar.focus();
    await page.keyboard.press("Enter");
    await expect(guess.locator("details")).toHaveAttribute("open", "");
    await expect(bar).toHaveAccessibleName(/Hide the results$/);
    await expect(answer).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
    await expect(answer).toBeVisible();
    await expect(note).toBeInViewport();
    expect(await size()).toEqual(before);
  });

  test("splits a bill live, at the same height for every number of people", async ({ page }) => {
    await page.goto(POST);
    const widget = page.locator("[data-widget=bill-split]");

    // Rendered on the server at the post's own example, $100.00 for 3.
    await expect(widget.locator("[data-out=naive-sum]")).toContainText("$99.99 (−1¢)");
    await expect(widget.locator("[data-out=fair-sum]")).toContainText("$100.00");

    const range = widget.locator("[name=people]");
    const heights = new Set<number>();
    for (let n = 2; n <= 9; n++) {
      await range.fill(String(n));
      await expect(widget.locator("output")).toHaveText(String(n));
      await expect(widget.locator("[data-out=fair-sum]")).toContainText("$100.00");
      heights.add(Math.round((await widget.boundingBox())?.height ?? 0));
    }
    expect([...heights]).toHaveLength(1);

    await range.fill("6");
    await expect(widget.locator("[data-out=naive-sum]")).toContainText("$100.02 (+2¢)");
    await expect(widget.locator("[data-out=fair]")).toContainText("4 people pay$16.67");

    // The exact share is cut, not rounded, and "…" means more digits follow.
    const exact = widget.locator("[data-out=naive] .receipt-row").first();
    await widget.locator("[name=total]").fill("100.01");
    await range.fill("4");
    await expect(exact).toHaveText("Exact share$25.0025");
    await widget.locator("[name=total]").fill("0.02");
    await range.fill("3");
    await expect(exact).toHaveText("Exact share$0.0066…");
  });

  test("parses the typed total as text, and says what's wrong with it", async ({ page }) => {
    await page.goto(POST);
    const widget = page.locator("[data-widget=bill-split]");
    const range = widget.locator("[name=people]");
    const total = widget.locator("[name=total]");

    // No error while the reader is still typing: a cleared field or "1," on
    // the way to "1,234" waits until they leave the field.
    const height = (await widget.boundingBox())?.height;
    await total.fill("");
    await total.pressSequentially("1,");
    await expect(total).toHaveAttribute("aria-invalid", "false");
    await expect(total).toHaveAccessibleDescription("");
    await total.pressSequentially("234.56");
    await expect(widget.locator("[data-out=fair-sum]")).toContainText("$1,234.56");

    // A wrong total says why once they leave it (rule 7), dims the receipts,
    // moves nothing.
    await total.fill("12..3");
    await total.blur();
    await expect(total).toHaveAttribute("aria-invalid", "true");
    await expect(total).toHaveAccessibleDescription("Type an amount, like 1,234.56");
    await expect(widget.locator(".widget-cols")).toHaveCSS("opacity", "0.5");
    expect((await widget.boundingBox())?.height).toBe(height);
    // The people count follows the slider even while the total is wrong.
    await range.fill("7");
    await expect(widget.locator("output")).toHaveText("7");
    // Thousands separators only in their place.
    await total.fill("1,2,3");
    await total.blur();
    await expect(total).toHaveAttribute("aria-invalid", "true");
    // A decimal comma, as many phone keypads give; a valid amount clears the
    // error while typing.
    await total.fill("100,50");
    await expect(total).toHaveAttribute("aria-invalid", "false");
    await expect(total).toHaveAccessibleDescription("");
    await expect(widget.locator("[data-out=fair-sum]")).toContainText("$100.50");
    // Capped at $1 billion, and the error says so.
    await total.fill("1,000,000,000.00");
    await expect(total).toHaveAttribute("aria-invalid", "false");
    await total.fill("1,000,000,000.01");
    await total.press("Enter");
    await expect(total).toHaveAttribute("aria-invalid", "true");
    await expect(total).toHaveAccessibleDescription("1,000,000,000.00 or less");
  });

  test("keeps the checklist's ticks in this browser and copies them as Markdown", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(POST);
    const list = page.locator(".checklist");
    const boxes = list.locator("input[type=checkbox]");
    await expect(boxes).toHaveCount(14);
    await expect(list.locator(".checklist-bar")).toBeVisible();

    await boxes.nth(0).check();
    await boxes.nth(5).check();
    await expect(list.locator("[data-count]")).toHaveText("2 of 14");

    await page.reload();
    await expect(boxes.nth(0)).toBeChecked();
    await expect(boxes.nth(5)).toBeChecked();
    await expect(boxes.nth(1)).not.toBeChecked();

    await list.getByRole("button", { name: "Copy as Markdown" }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(/^On the screen:\n\n- \[x\] 1\. Make cents smaller and lighter/);
    expect(copied).toContain("- [x] 6. Name the missing figure in a warning.");
    expect(copied).toContain(
      "- [ ] 11. Parse typed amounts as decimal strings, and multiply in `BigInt`",
    );
    expect(copied).toContain("\n\nBehind the screen:\n\n- [ ] 10. Store amounts as integers");
  });

  test("writes each checklist number beside its box, with no list marker to collide with", async ({
    page,
  }) => {
    await page.goto(POST);
    const list = page.locator(".checklist");
    // Safari draws an outside marker against the text inside the label's grid,
    // under the box; Chromium doesn't, so only the markup can pin this.
    await expect(list.locator("li").first()).toHaveCSS("list-style-type", "none");
    // Safari drops list semantics once list-style is none. Playwright reports
    // the role whatever the CSS, so pin the attribute itself.
    for (const ol of await list.locator("ol").all())
      await expect(ol).toHaveAttribute("role", "list");
    await expect(list.locator(".checklist-n")).toHaveText(
      Array.from({ length: 14 }, (_, i) => `${i + 1}.`),
    );
    // The number is part of the box's name, so a screen reader says which rule.
    await expect(list.getByRole("checkbox").nth(5)).toHaveAccessibleName(
      /^6\. Name the missing figure in a warning/,
    );
  });

  test("puts a hash of each figure and clip in its URL, so a redrawn file gets a new one", async ({
    page,
  }) => {
    await page.goto(POST);
    const hashed = /\/posts\/money-on-screen\/images\/[\w-]+\.[0-9a-f]{64}\.(png|mp4)$/;
    const urls = await page.evaluate(() => [
      ...[...document.querySelectorAll(".cfimage img, .video video")].map((el) =>
        el instanceof HTMLVideoElement ? el.poster : (el as HTMLImageElement).src,
      ),
      ...[...document.querySelectorAll(".cfimage source")].map((s) => s.getAttribute("srcset")),
      ...[...document.querySelectorAll(".video source")].map((s) => s.getAttribute("src")),
      ...[...document.querySelectorAll(".video video[data-poster-mobile]")].map((v) =>
        v.getAttribute("data-poster-mobile"),
      ),
    ]);
    expect(urls.length).toBeGreaterThan(10);
    for (const url of urls) expect(url, String(url)).toMatch(hashed);
  });

  test("marks the section being read in the rail, even after a jump", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "The rail shows only where the window has room beside the text");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(POST);
    await expect(page.locator(".rail")).toBeVisible();

    await page.locator(".rail a", { hasText: "4. Lay the summary out as a sum" }).click();
    // A value, not an empty attribute: an empty aria-current means false.
    await expect(page.locator(".rail a[aria-current=location]")).toHaveText(
      "4. Lay the summary out as a sum",
    );

    // Forced colors turn every border into LinkText; the current one stays
    // distinct. Polled: the border colour transitions into the new mode.
    await page.emulateMedia({ forcedColors: "active" });
    const borders = () =>
      page
        .locator(".rail a")
        .evaluateAll((as) => new Set(as.map((a) => getComputedStyle(a).borderLeftColor)).size);
    await expect.poll(borders).toBe(2);
  });

  test("turns its transitions off under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(POST);
    for (const sel of [".guess .ln", ".guess .ans", ".checklist input + span"]) {
      await expect(page.locator(sel).first(), sel).toHaveCSS("transition-duration", "0s");
    }
    const before = await page
      .locator(".guess .ans")
      .first()
      .evaluate((el) => getComputedStyle(el, "::before").transitionDuration);
    expect(before).toBe("0s");
  });

  test("leaves the rules styling to rules posts, and lists code in headings as text", async ({
    page,
    isMobile,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(OLDER);
    // Its "### 1. Check whether …" steps are plain headings, not rules.
    await expect(
      page.getByRole("heading", { name: "1. Check whether you have this problem" }),
    ).toBeVisible();
    await expect(page.locator(".rule-num, h2.part")).toHaveCount(0);

    test.skip(isMobile, "The rail shows only where the window has room beside the text");
    const rail = page.locator(".rail");
    await expect(rail).toContainText("Problem 1: df Doesn’t Mean What You Think on APFS");
    await expect(rail).not.toContainText("<code>");
    // Its h2 links are plain entries, not part headings.
    await expect(rail.locator("a:not([aria-current])").first()).toHaveCSS("font-weight", "400");
  });

  test("gives the Markdown copy and llms-full.txt the text as written", async ({ request }) => {
    const md = await (await request.get(`${POST}index.md`)).text();
    const full = await (await request.get("/llms-full.txt")).text();
    for (const text of [md, full]) expect(text).toContain("## Part 1: On the screen\n");
    expect(md).toContain("1. [Let the cents step back](#1-let-the-cents-step-back)");
    expect(md).toContain("Math.floor(4.35 * 100)  // 434, from 434.99999999999994");
    expect(md).toContain("```diff");
    expect(md).toMatch(/!\[[^\]]+\]\(\/posts\/money-on-screen\/images\/bill-split\.png\)/);
    expect(md).toContain("#try-bill-split)");
  });
});
