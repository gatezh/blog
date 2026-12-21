# Money on Screen — review (PRs #187, #188, #190)

A review after the fact of the three PRs that built the Money on Screen post and its components.
#187 and #188 were merged without a proper review. #190 is open. They are not a stack: each one
targets `master`. They are reviewed together, in order, because each one builds on the one before.
There is no plan or spec. The intent comes from the PR descriptions,
`docs/writing-posts.md` (added in #190) and the commit messages.

| PR   | Branch                            | State                         | What it does                                                                                                                                                                                                                                                 |
| ---- | --------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #187 | `content/money-on-screen`         | merged 2026-12-10 (`4f39fd5`) | The post; a `video` shortcode for looping MP4 clips                                                                                                                                                                                                          |
| #188 | `content/money-on-screen-2`       | merged 2026-12-10 (`d4debd2`) | Figures redrawn from `figures/money-on-screen/demo.html` by `render.py`; phone versions (`mobile=` on `cfimage` and `video`); `[!gets]` callouts from a blockquote render hook                                                                               |
| #190 | `content/money-on-screen-reading` | open (`9d6f232`)              | Reader-friendly components (rule headings, `{.rule-line}`/`{.part}`, `tldr`, `guess`, `diff`, `widget`, `checklist`, reading rail, `body: proportional`), related posts from dated sections only, a sliding contents and phone menu, `docs/writing-posts.md` |

The post went to production in **v0.4.4** (cut 2026-12-12), so the #187 and #188 findings below
are live. #190 is not.

Versions checked against: Hugo extended 0.164.0 (`.mise.toml`), Tailwind CSS 4.3.3,
`@playwright/test` 1.61.1 (`bun.lock`), Python `playwright` 1.65.3 (`render.py`'s inline script
metadata), Chromium 156 for the probes. Probes ran against a production build of #190's head
(`hugo --environment production` into the scratchpad), served statically.

## Review Round 1

### Summary

The components are mostly built the right way: `.Fragments` for the tldr, `.HasShortcode` to
drop the plain contents, `<picture>`/`<source media>` for phone figures, `::details-content`,
`@starting-style` and a scroll-driven animation for the menu, contents and progress line, and
every script goes through `js.html` with SRI. Two things should change before #190 merges:

- **#1.** The `{.rule-line}`, `{.part}` and `{.part-lede}` attributes leak into `llms-full.txt`.
  The regexes that strip them from the Markdown mirror also delete code lines. The rule numbers
  are already read from the heading text. Read the rest from it too, and the attributes, the
  `block: true` setting and both regexes can go.
- **#2.** The `[!gets]` hook (#188, already in production) double-escapes its title and changes
  the first letter of the sentence after it. It already renders rule 9 differently from the
  other 13.

The other findings are small, verified bugs, plus one tooling choice (#7).

### Important

#### 1. Drop the Markdown attributes and read them from the heading text; they leak and the strip corrupts code (#190)

`services/www/hugo.yaml:146-154`, `services/www/layouts/page._outputformat_markdown_.md:25-28`,
`services/www/layouts/_markup/render-heading.html:22-28`, the post's 19 attribute lines

**What breaks:**

- **The attributes reach `llms-full.txt`.** `layouts/llms-full._outputformat_llmtext_.txt:24`
  prints `.RenderShortcodes` without the stripping that the Markdown mirror got. In the build,
  `llms-full.txt` has `## Part 1: Behind the screen {.part}`, `{.part-lede}` and `{.rule-line}`
  lines (lines 285–392). `docs/writing-posts.md:94-96` says each component "keeps working … in
  `llms-full.txt`". The test only checks `index.md`
  (`tests/post-components.spec.ts:130-139`).
- **The strip in the Markdown mirror deletes code.** It runs two regexes over the whole document,
  code blocks included, on every page. Probe with the same patterns:
  `const next = {...state, count: 1}` becomes `const next =`, and a line holding only
  `{...prev}` disappears. No current post has such a line (checked with grep). The next
  JavaScript post with an object spread would lose it from its mirror without any error.

**Should this exist?** The rule numbers already come from the text: `render-heading.html`
reads `### 1. …`. The rest can be read the same way, and then there is nothing to strip:

- **Rule line:** `.prose h3:has(> .rule-num) + p`, the paragraph right after a numbered rule
  heading, replaces `.rule-line`. That holds for all 14 rules in the post.
- **Part opener:** match `^Part \d+:` on an h2 in `render-heading.html`, the same way as the
  number, and add `class="part"` from the hook itself.
- **Part lede:** `.prose h2.part + p` replaces `.part-lede`.

That removes `markup.goldmark.parser.attribute.block` (the comment and 5 lines of YAML), both
regexes in the mirror template, and 19 attribute lines from the post. It fixes `llms-full.txt`
without a third copy of the strip. Update the component table in `docs/writing-posts.md`, and
add an `llms-full.txt` assertion next to the `index.md` one.

If explicit markup is preferred to a convention, at least move the strip into one partial that
both templates call, and skip fenced code: a fence-aware line loop, not one `replaceRE` over the
document.

#### 2. The `[!gets]` hook double-escapes its title and changes the sentence's first letter by regex (#188, in production)

`services/www/layouts/_markup/render-blockquote.html:13-19`

- **Double escaping.** `.AlertTitle` arrives already rendered. A scratch Hugo 0.164 site with
  `> [!gets] Q & A *now*` renders `Q &amp;amp; A &lt;em&gt;now&lt;/em&gt;:`, so the reader
  sees `&amp;` and a literal `<em>`. The other branch (`{{ $title }}`, line 25) renders
  `Tom &amp; Jerry` correctly. `docs/native-first-audit.md:14` replaced the same `htmlEscape`
  pattern in `cfimage` on 2026-11-04. This brings it back.
- **The lowercasing is inconsistent today.** `^\s*<p>([A-Z])[a-z]` needs a lowercase second
  letter. Rule 9 renders "What the user gets: **A** summary they can check" while rule 12
  renders "What the user gets: **an** error" (counted in the built HTML: 12 lowercased, 1
  capital "A"). The same regex would turn "Stripe charges a fee" into "stripe charges a fee"
  (probe) and "JavaScript" into "javaScript".

**Fix:** use `$title` as is (`printf "…%s:…" $title`, without `htmlEscape`). Delete the
recasing (lines 15–19) and write each sentence in the post the way it should read after the
colon. In the Markdown mirror, `> [!gets] What the user gets` followed by `> the amount they
typed…` reads naturally. The hook gets 5 lines shorter and stops guessing.

### Minor

#### 3. On a phone, the video shows the desktop poster, and the loop ignores reduced motion (#188, in production)

`services/www/layouts/_shortcodes/video.html:78-86`

- **Wrong poster.** At 390 px, the changed-figures clip plays `changed-figures-mobile.mp4`
  but `poster` is `changed-figures.png`, the wide desktop still, letterboxed in a 358×625 box
  (probe). Someone whose phone blocks autoplay (iOS Low Power Mode) sees only that still.
  `mobile_poster` is used only for `--ar-m`. HTML has no poster per `<source>`, so there is no
  markup-only fix. The `<img>` fallback has the same problem.
- **Reduced motion.** The clips loop forever with `prefers-reduced-motion: reduce`.
  `docs/writing-posts.md:62` promises that reduced motion turns the animations off, and
  rule 8 of the post itself is about reduced motion.

**Fix:** one small `js/video.ts`, loaded by the shortcode the way `widget` loads its script.
Set `poster` from `data-poster-mobile` when `matchMedia("(max-width: 639px)")` matches, and
`pause()` when `(prefers-reduced-motion: reduce)` matches. The native controls still let the
reader play it.

#### 4. Bill-split: the people count stops updating while the total is invalid (#190)

`services/www/themes/terminal/assets/js/widgets/bill-split.ts:46-50`

`update()` returns on an invalid total before `shown.value = String(n)`. Probe: with the total
set to `12..3`, moving the slider to 7 leaves the `<output>` at 3. **Fix:** set `shown.value`
before the early return.

#### 5. Guess: in forced-colors mode the answers show under the "?" from the start (#190)

`services/www/themes/terminal/assets/css/main.css` (`.guess:not(:has(.guess-toggle:checked)) .ans`)

The answers are hidden with `color: transparent`, and forced colors override that. A
Playwright probe with `forcedColors: "active"`: unchecked, `.ans` computes to `rgb(0, 0, 0)`,
with the "?" drawn on top of it. **Fix:**
`@media (forced-colors: active) { .guess:not(:has(.guess-toggle:checked)) .ans { visibility: hidden } .guess .ans::before { visibility: visible } }`.

#### 6. Diff hook: a pasted unified diff lines up wrong (#190)

`services/www/layouts/_markup/render-codeblock-diff.html:8-10`

Added and removed lines lose their sign and one space after it. Context lines are left whole.
A real `git diff` has context lines that start with a space (` foo`) and no space after a
sign (`-foo`). Rendered here, context lines are one column to the right of the changed lines,
and an indented removed line loses one space of indentation. The post works only because its
block has no context lines and uses `- ` / `+ `. **Fix:** drop column 0 on every line, as
unified diff defines it, and say in `docs/writing-posts.md` that context lines start with a
space.

#### 7. `render.py` adds a second browser toolchain; the reasons given are about running on macOS, not about Python (#188)

`services/www/figures/money-on-screen/render.py:1-31`

The repo already renders images with `@playwright/test` from Bun (`brand/render.ts`).
`render.py` adds uv, Python 3.13 and a second Playwright, version 1.65.3 next to the lockfile's
1.61.1. Nothing in `bun run check` lints, formats or typechecks it. The docstring rejects "a Bun
script with the devcontainer's Chromium" because the devcontainer has no ffmpeg and its system
sans has tabular digits. Both are reasons to run on macOS. A Bun script run on macOS works the
same way: `chromium.launch({ channel: "chrome" })`, then `Bun.spawn(["ffmpeg", …])`. Every API
it uses exists in JS Playwright: `page.getAnimations()` through `evaluate`,
`locator.screenshot`, `addStyleTag`.

This matters more now that `docs/writing-posts.md:65-72` makes "rendered by `render.py`" the
template for every future post. **Recommendation:** port it to `render.ts` (same steps,
`bun run figures:money-on-screen` or similar) before a second post copies it.

#### 8. `video` and `cfimage` put `<style>` blocks into the content; the CSS belongs in `main.css` (#187, #188)

`services/www/layouts/_shortcodes/video.html:18-51`, `cfimage.html:15-44`

#187 copied `cfimage`'s inline `<style>` into `video`, and #188 extended both. The `.callout`
rules from #188 already live in `main.css`, which is fingerprinted and cached across pages.
The inline blocks are sent again with every page and repeat `.video[style*="--img-scale"]` /
`.cfimage[style*="--img-scale"]`. The CSP allows them (`style-src 'unsafe-inline'`), so this is
cost and duplication, not a bug. **Fix:** move both blocks into `main.css` next to `.callout`.
Replace the attribute-substring selector with `max-width: calc(var(--img-scale, 100) * 1%)`.
Delete the two `.Page.Store` guards.

### Nits

- **Post, line 73:** "2⁵³ (9,007,199,254,740,991)". That number is 2⁵³ − 1
  (`Number.MAX_SAFE_INTEGER`). Write "past 2⁵³ − 1 (9,007,199,254,740,991)" or
  "2⁵³ (9,007,199,254,740,992)". Present since #187.
- **`video.html:74`** uses `eq hugo.Environment "production"`. The ledger lists
  `hugo.IsProduction` as **Later** for `cfimage` (`docs/native-first-audit.md:27`). Change both
  in the same sweep.
- **`checklist.ts`** stores ticks by position. When an item is added or reordered after
  launch, readers' saved ticks shift to other items. Key them by the item's text.
- **`checklist.ts:44`:** a rejected `clipboard.writeText` (permission denied) goes unhandled,
  with no feedback. "Copy as Markdown" also drops inline code backticks: `BigInt` copies as
  plain BigInt.
- **Scripts loaded from content.** `widget`, `checklist` and `reading-rail` print their own
  `<script>` per call. Two instances on one page run the script twice, and each run binds every
  instance. Guard with `.Page.Store`, as the style blocks do, or emit the tags from `page.html`
  with `.HasShortcode`.
- **`rule-groups.html`** runs up to three times per page (tldr, its Markdown variant, the
  rail). Use `partialCached "rule-groups.html" . .Path`.
- **`reading-rail.ts:16`** compares `a.hash` (percent-encoded) with the raw `id`. A heading
  with non-ASCII text would never be marked current. Compare against the decoded hash already
  computed on line 7.
- **`bill-split.ts:51`:** the exact share is printed without thousands separators
  ("$411.5200…") while `money()` adds them ("$1,234.56").

### Native-first audit

| Custom piece                                                 | Built-in checked (where)                                                                              | Verdict                                                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `{.rule-line}` / `{.part}` / `{.part-lede}` + mirror regexes | Text convention already used for rule numbers; CSS `h3:has(> .rule-num) + p`, `h2.part + p`           | **Replace** (#1)                                                                                 |
| `[!gets]` title escaping and recasing                        | `.AlertTitle` is already rendered HTML (scratch-site probe, Hugo 0.164)                               | **Replace** (#2)                                                                                 |
| `video` shortcode                                            | Hugo's embedded shortcodes (YouTube, Vimeo, no local video); `<source media>`                         | **Keep**: nothing native plays a local MP4 with a poster and an aspect ratio                     |
| Poster per breakpoint                                        | HTML has `poster` only on `<video>`, none per `<source>`                                              | **Keep** a script (#3)                                                                           |
| `cfimage` `mobile` → `<picture>`                             | Native `<picture>`/`<source media>` with `width`/`height` per source                                  | **Keep**: canonical                                                                              |
| `video`/`cfimage` inline `<style>`                           | Theme `main.css`                                                                                      | **Replace** (#8)                                                                                 |
| `render-heading.html`                                        | Hugo heading render hook, `.Anchor`, `.Attributes`                                                    | **Keep**                                                                                         |
| `tldr` from headings                                         | `.Fragments.Headings`                                                                                 | **Keep**: native                                                                                 |
| Contents hidden on tldr posts                                | `.HasShortcode "tldr"`                                                                                | **Keep**: native                                                                                 |
| `guess` (checkbox + `:has()`)                                | `<details>`, Hugo's `details` shortcode                                                               | **Keep**: the answers sit inside the code lines; a `<details>` body is a block below             |
| `render-codeblock-diff.html`                                 | Chroma's `diff` lexer                                                                                 | **Keep**: Chroma keeps the signs in the copied text and tints only the text, not the row; fix #6 |
| Reading rail current-section script                          | `scroll-target-group` + `:target-current` (MDN BCD: Chrome 140+, no Firefox, no Safari, experimental) | **Keep** for now; see Upgrade opportunities                                                      |
| Progress line                                                | Scroll-driven animation (`animation-timeline: scroll(root)`)                                          | Native, already used                                                                             |
| Contents/menu slide                                          | `::details-content`, `@starting-style`, `transition-behavior: allow-discrete`                         | Native, already used                                                                             |
| Checklist persistence                                        | — (no platform feature)                                                                               | **Keep**                                                                                         |
| Related posts from dated sections                            | `where … "Section" "in" site.MainSections` + `Pages.Related` (Related has no section option)          | **Keep**                                                                                         |
| `render.py` (uv + Python Playwright)                         | `@playwright/test` from Bun, as in `brand/render.ts`                                                  | **Replace** (#7)                                                                                 |

### Upgrade opportunities

- **CSS scroll markers for the reading rail.** `scroll-target-group: auto` on the rail's `<ol>`
  and `.rail a:target-current` mark the current section in Chromium 140+ without a script.
  Use it as an enhancement behind `@supports (scroll-target-group: auto)`, and drop
  `reading-rail.ts` once Safari and Firefox support it.

### Checked and correct

- **Security:** no new server entry points. Widget and checklist output goes through
  `textContent`/`createElement`, never `innerHTML`. The stored ticks are parsed in a
  `try` and only `=== true` is used. Every new script goes through `js.html` (fingerprinted,
  SRI), and the CSP's `script-src` stays `'self'` plus the existing hosts. Raw HTML stays off.
  `safeHTML` is used only on Goldmark output.
- **Feeds:** the RSS templates print `.Summary`, so the shortcodes' `<script>`, `<style>` and
  `<input>` never reach a feed (0 in `index.xml` and `posts/index.xml`).
- **The post's technical claims:** the outputs in the guess block, `parseFloat("1.005") * 100`,
  `(1.005).toFixed(2)`, `8.20` as 819, SQLite's integer overflow to REAL and `SUM()` failing
  past 2⁶³, the minor units of JPY and KWD, and WCAG 2.2.2's 5 seconds. The only exception is the
  2⁵³ nit.
- **`attribute.block: true`** changes no existing post: no other content has an attribute line
  (grep).
- **Related posts:** the `MainSections` filter matches the RSS feed and removes the
  "Jan 0001" Projects entry. The exemption in `seo.spec.ts` is justified.
- **Mobile menu** exit transition: Tailwind 4.3.3's preflight hides `[hidden]` with
  `display: none !important`. In the cascade, transitions win over important declarations, so
  the `allow-discrete` exit still runs. Reduced motion is honoured.
- **Tests:** `post-components.spec.ts` covers each component and the promise that nothing
  moves the page, apart from the gaps named in #1 and #5.

## Round 1 resolution

All fixes are on #190's branch (`content/money-on-screen-reading`), the only open PR. #187 and
#188 are merged, so their fixes reach production with #190's next release. Each finding was
checked again before it was fixed. None turned out wrong.

| #    | What was done                                                                                                                                                                                                                                                                                                                                                                                                               | Verified by                                                                                                                                                                                                                                                                                                                                                                          |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | `render-heading.html` reads `## Part N: …` like it reads `### N. …`, and adds `class="part"` itself. CSS styles `h3:has(> .rule-num) + p` and `h2.part + p`. Removed: the 19 attribute lines in the post, `markup.goldmark.parser.attribute.block`, and both regexes in the Markdown mirror (the template is back to master's). `rule-groups.html` drops only a `Part N:` prefix. Guide and agent rule updated (`6c237ea`). | Built `llms-full.txt` has no attribute lines; the 4 remaining `{.` hits are Go templates inside other posts' code. The post's HTML still has `h2.part` and the kicker. The spec now checks the kickers and `llms-full.txt`.                                                                                                                                                          |
| 2    | The title is used as rendered (no `htmlEscape`). The recasing regex is gone, and each sentence in the post is written lowercase (`23dffa4`).                                                                                                                                                                                                                                                                                | Scratch Hugo 0.164 site: `Q & A *now*` renders `Q &amp; A <em>now</em>`, and "Stripe" keeps its capital.                                                                                                                                                                                                                                                                             |
| 3    | `assets/js/video.ts`, emitted once per page, sets `poster` from `data-poster-mobile` below 640px and starts the loop paused under reduced motion (`d00b3d7`).                                                                                                                                                                                                                                                               | Playwright: 390px gets `changed-figures-mobile.png` and 1280px the desktop still. In view, the loop plays (`currentTime` 1.5 s) and stays at 0 s under `reducedMotion: "reduce"`.                                                                                                                                                                                                    |
| 4    | `shown.value` is set before the early return. The exact share gets thousands separators (nit) (`881f0bc`).                                                                                                                                                                                                                                                                                                                  | New spec step: invalid total, slider at 7, `<output>` shows 7.                                                                                                                                                                                                                                                                                                                       |
| 5    | `@media (forced-colors: active)` hides unrevealed answers with `visibility` (`881f0bc`).                                                                                                                                                                                                                                                                                                                                    | Playwright with `forcedColors: "active"`: `.ans` is `hidden` before the toggle and `visible` after it; the "?" stays visible.                                                                                                                                                                                                                                                        |
| 6    | The diff hook drops column 0 on every line, as unified diff defines it. The post's block is in that form; the guide says so (`881f0bc`).                                                                                                                                                                                                                                                                                    | Scratch site: a diff with context, indented and blank lines renders aligned, with the blank line as an empty context line.                                                                                                                                                                                                                                                           |
| 7    | `render.py` → `render.ts`: `@playwright/test`, `node:` APIs, `channel: "chrome"`, the same ffmpeg arguments. Added to `scripts/tsconfig.json`, so it is typechecked and linted. `demo.html` and the guide updated (`cf9aa9c`).                                                                                                                                                                                              | In a scratch copy, with Chromium in place of Chrome and a stub ffmpeg: all 18 stills, 3 posters, 3 clips and 2 GIF paths written, and the ffmpeg arguments match `render.py`'s. Widths and scales match the committed images. **Not verified:** real encoding (no ffmpeg here; fetching one was denied) and the Chrome-on-macOS output. Run it once on the Mac before relying on it. |
| 8    | The `cfimage` and `video` `<style>` blocks moved to `main.css`, scoped `.prose :is(figure.cfimage, figure.video)` so they still beat `.prose figure`. `--img-scale` has a default, so the `[style*=…]` selector is gone. Both use `hugo.IsProduction`; ledger row updated (`d00b3d7`).                                                                                                                                      | Every figure box (size, margins, caption style) is identical before and after on Money on Screen, docker-desktop-disk-full-macos and macos-secure-enclave-ssh-keys, at 390 and 1280px.                                                                                                                                                                                               |
| Nits | 2⁵³ − 1 in the post. `hugo.IsProduction` (with #8). Checklist ticks stored by item text; Copy as Markdown keeps inline code and says when the clipboard refuses. `checklist` and bill-split emit their script once per page. `rule-groups.html` through `partialCached`. The rail compares decoded ids. Exact share formatted (with #4) (`881f0bc`, `22b0f91`).                                                             | Component spec: 26 passed, 2 skipped (the rail is desktop-only), including the new `` `BigInt` `` copy assertion.                                                                                                                                                                                                                                                                    |

Comments: the templates, scripts and styles from all three PRs were trimmed to what isn't
obvious, and the Markdown and llms variants point to `cfimage`'s for the one-line rule
(`ac674f7`). The output is unchanged apart from blank lines (development builds diffed: the
Markdown mirror and `llms-full.txt` are identical).

Gates: `bun run check` passes on the branch's files. Its `format:check` step flags only eight
untracked review documents from earlier sessions, which are not part of this branch, so the
rest of the chain was run step by step. `bun run test`: go-live 44 pass, API 45 pass, workerd
3 pass, Playwright 566 passed and 13 skipped.

## Review Round 2

Reviewed: #190's head `f3f1841` (the round 1 fixes `6c237ea`..`ac674f7`), plus a fresh pass
over the code from all three PRs, because round 1 had been the only review. Same versions as
round 1. Probes: a production build of the branch into the scratchpad, scratch Hugo 0.164.0
sites for the hooks, and a scratch `hugo server` for the script guards.

| #    | Round 1 finding                         | Status                                                                                                                                                                                                                      |
| ---- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Markdown attributes leak and strip code | **Resolved**: no attribute line in the built `llms-full.txt` (0 hits), mirror template back to master's. The text convention that replaced them now applies to every post (#9).                                             |
| 2    | `[!gets]` double escaping, recasing     | **Resolved**: the title is used as rendered, the recasing is gone. The same line still passes the title to `replaceRE` as a replacement string (#11).                                                                       |
| 3    | Phone poster, reduced motion            | **Resolved**: `video.ts` does both. A phone still downloads both posters (nit).                                                                                                                                             |
| 4    | Bill-split count                        | **Resolved** (`bill-split.ts:44-45`).                                                                                                                                                                                       |
| 5    | Guess in forced colors                  | **Resolved** (`main.css`, the `forced-colors` block).                                                                                                                                                                       |
| 6    | Diff hook alignment                     | **Resolved**: column 0 is dropped on every line, as unified diff defines it.                                                                                                                                                |
| 7    | `render.py` → `render.ts`               | **Resolved, not run for real**: still no run with Chrome and real ffmpeg (as the resolution said). `render.ts` serves the repository over HTTP where a `file://` URL would do, and never checks that the font loaded (#14). |
| 8    | Inline `<style>` in shortcodes          | **Resolved**: in `main.css`, `hugo.IsProduction` in both.                                                                                                                                                                   |
| Nits | All                                     | **Resolved**. The once-per-page guards that came with them break in `hugo server` (#12).                                                                                                                                    |

### Summary

The round 1 fixes are correct, and the post itself is in good shape. Two problems remain, both
in #190 and both on posts that are already live, so they would ship with the next release:

- **#9.** The rule-heading convention, which round 1 moved from explicit attributes to the
  heading text, now applies to every post. The "Quick Reference" steps of two older posts
  become hanging-number rules, and the first paragraph under each becomes a bold rule line.
- **#10.** The reading rail prints inline code in a heading as escaped HTML. On
  docker-desktop-disk-full-macos it reads `Problem 1: <code>df</code> Doesn't Mean…`.

The rest are small: a `$` in a `[!gets]` title disappears, the scripts drop out of the dev
server after a template edit, the rail's current section is not announced, and `render.ts`
can be simpler and safer.

### Important

#### 9. Rule headings and rule lines restyle older posts (#190)

`services/www/layouts/_markup/render-heading.html:10-22`,
`services/www/themes/terminal/layouts/_partials/rule-groups.html:12`

The hook styles any `### N. …` on any page. Two production posts have such headings for their
"Quick Reference" steps: `docker-desktop-disk-full-macos` (5) and
`publishing-multi-platform-docker-images-to-github-container-registry` (5). In the build, both
have 5 `span.rule-num`. At 60rem and wider, the number hangs in the margin in 2rem bold. Where
the next block is a paragraph, `h3:has(> .rule-num) + p` makes it a bold rule line with a dashed
border, for example "Docker's own …" under "2. Safe reclaim, in order". The attributes that
round 1 removed were opt-in. Reading the heading text instead made the convention site-wide.
`docs/writing-posts.md:9-11` says "A short how-to stays plain".

**Fix:** gate the convention on the post being a rules post, the same way `page.html` already
gates the plain contents: `{{- if and (eq .Level 3) (.Page.HasShortcode "tldr") }}` in the hook.
A scratch Hugo 0.164 site shows that `.Page.HasShortcode "tldr"` works inside a heading render
hook: `true` on the page with a tldr, `false` on the one without. The CSS keys on `.rule-num`, so
gating the hook is enough for the rule lines too. Gate the `Part N:` branch the same way. In
`rule-groups.html`, collect items only when `.HasShortcode "tldr"`, so the two older posts' rails
list plain h2 links. Add a spec step: an older `toc: true` post has no `.rule-num`.

#### 10. The rail prints a heading's inline code as escaped HTML (#190)

`services/www/themes/terminal/layouts/_partials/rule-groups.html:12,16`

A fragment's `.Title` is rendered HTML. `htmlUnescape` decodes the entities but keeps the tags,
and the template then escapes the tags as text. On docker-desktop-disk-full-macos (a
`toc: true` post, so it gets the rail), the built rail has
`Problem 1: &lt;code&gt;df&lt;/code&gt; Doesn’t Mean…` and
`Problem 4: After a Crash, &lt;code&gt;container prune&lt;/code&gt; Is a Trap`. Both show
literally on screens 82rem and wider. The tldr and its Markdown variant read the same field, so
the first rules post with code in a rule heading gets the same text.

**Fix:** `.Title | plainify | htmlUnescape` in both places. `plainify` strips the tags, and the
escaping on output stays correct.

### Minor

#### 11. `[!gets]`: a `$` in the title vanishes, and a body that doesn't start with a paragraph loses the label (#188, #190)

`services/www/layouts/_markup/render-blockquote.html:8-10`

`replaceRE` expands `$1`, `${name}` and so on in its replacement, and `$label` contains the
title. Probe, a scratch Hugo 0.164 site with this hook: `> [!gets] You keep $5 back` renders
`You keep  back:`, and `Saves ${1}` renders `Saves :`. On a blog about money, a dollar amount
in that title is likely. A `[!gets]` whose body starts with a list renders the list with no
label and no error (same probe).

**Fix:** use a literal replacement, and fail when there is nothing to attach the label to:

```go-html-template
{{- $body := strings.TrimSpace (string .Text) }}
{{- if not (hasPrefix $body "<p>") }}
  {{- errorf "[!gets] in %s: the sentence must come first" .Page.RelPermalink }}
{{- end }}
{{ replace $body "<p>" $label 1 | safeHTML }}
```

#### 12. The once-per-page script guards drop the scripts in `hugo server`; module scripts make them unnecessary (#190)

`services/www/layouts/_shortcodes/video.html:54-59`, `checklist.html:22-27`,
`_partials/widgets/bill-split.html:33-38`

`.Page.Store` is not reset when Hugo re-renders a page after a template change. Probe in a
scratch `hugo server` (0.164.0) with the same guard: an edit to the page's content re-renders it
with the `<script>`. An edit to the shortcode or to `page.html` re-renders it **without** the
`<script>`, so the guard is already set. While working on a widget's partial in `bun run dev`,
the widget goes dead until the server restarts. Production builds are unaffected.

**Should this exist?** The browser already runs a module script once per URL, however many tags
name it ([MDN, JavaScript modules: "Modules are only executed once, even if they have been
referenced in multiple `<script>` tags"](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules#other_differences_between_modules_and_classic_scripts)).
None of the three scripts reads `document.currentScript`, the one thing `js.html` keeps them
classic for. An IIFE is valid module code, and modules are deferred by default. **Fix:** print
`<script type="module" src=… integrity=… crossorigin="anonymous">` on every call and delete the
three guards (12 lines). CSP and SRI are unchanged.

#### 13. The rail's current section is not exposed to assistive tech (#190)

`services/www/themes/terminal/assets/js/reading-rail.ts:13`

`toggleAttribute("aria-current", …)` sets `aria-current=""`. An empty value is the default,
`false`, and is "not exposed to the user" ([MDN
aria-current](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-current)).
Sighted readers see the marker, and screen readers hear nothing. **Fix:**
`e === current ? e.link.setAttribute("aria-current", "location") : e.link.removeAttribute("aria-current")`.
The `[aria-current]` CSS selector still matches.

#### 14. `render.ts` runs an HTTP server for one font URL, and never checks the font loaded (#190)

`services/www/figures/money-on-screen/render.ts:53-70`,
`services/www/figures/money-on-screen/demo.html:3-6,16`

`serve()` and its six imports exist because `demo.html` loads its font from the root-absolute
`/services/www/static/fonts/…`. `brand/render.ts:36-44` opens its page over `file://` with a
relative font URL (`../static/fonts/…`, `brand/share-image.html:19`) and then asserts
`document.fonts.load(…)` found the face, because "a screenshot without the web font silently
uses the fallback". `render.ts` has no such check. The tabular-digits figure, the one figure
that depends on the font, could be regenerated in the fallback without any error. `demo.html`
still tells the reader to run `python3 -m http.server`, after #7 removed Python.

**Fix:** a relative URL in `demo.html` (`../../static/fonts/jetbrains-mono-latin.woff2`),
`page.goto(pathToFileURL(DEMO).href)`, the same `document.fonts.load` assertion as
`brand/render.ts`, and "open demo.html in a browser" in its comment. That deletes `serve()`
(18 lines) and the `node:http`, `node:net`, `createReadStream` and `stat` imports.

### Nits

- **`video.ts`, phone poster:** a phone fetches the desktop poster at parse time (97 KB,
  `changed-figures.png`), then the phone poster (133 KB) once the script swaps it. Accept it.
  The alternative, no `poster` in the HTML, leaves no still at all without the script. It is
  noted here so the trade-off is on record.
- **`bill-split.ts:49-52`:** the exact share gets "…" whenever `bill % n !== 0`, even when the
  share ends within 4 decimals ($100.01 / 4 → "$25.0025…"). The ellipsis also follows a rounded
  value ($0.02 / 3 → "$0.0067…"). Add "…" only when `(bill * 100) % n !== 0`.
- **`bill-split.ts:7`:** `[\d,]+` accepts `,` (→ $0.00) and `1,2,3` (→ $123.00). Use
  `\d{1,3}(?:,\d{3})*|\d+`.
- **Guess:** the hidden answers are transparent, not hidden, so a screen reader reads every
  answer before the reader can guess. The forced-colors rules (`visibility` on `.ans`, and
  visible again on `::before`) would hide them from assistive tech as well. They cost only the
  colour fade.

### Native-first audit

Round 1's table stands. New or changed pieces:

| Custom piece                                    | Built-in checked (where)                                 | Verdict              |
| ----------------------------------------------- | -------------------------------------------------------- | -------------------- |
| Text convention for rules and parts             | `.Page.HasShortcode` in a render hook (scratch probe)    | **Keep**, gated (#9) |
| `htmlUnescape .Title` in `rule-groups.html`     | `plainify`                                               | **Replace** (#10)    |
| `replaceRE` with the label as replacement       | `replace` with a limit (literal)                         | **Replace** (#11)    |
| `.Page.Store` once-per-page script guards       | Module scripts run once per URL (MDN)                    | **Replace** (#12)    |
| `toggleAttribute("aria-current")`               | `aria-current="location"` (MDN)                          | **Fix** (#13)        |
| `serve()` in `render.ts`                        | `file://` + relative font URL, as `brand/render.ts`      | **Replace** (#14)    |
| `video.ts` poster swap and reduced-motion pause | No `poster` per `<source>`; no CSS control over autoplay | **Keep**             |
| Checklist ticks keyed by text                   | —                                                        | **Keep**             |

### Checked and correct

- **Round 1 fixes:** each one read in the code and, for #1, checked in the build; see the
  table at the top.
- **Escaping:** the guess, diff and tldr templates print code and text through html/template's
  escaping. `safeHTML` is used only on Goldmark output and on the hook's own markup.
  `render.ts`'s server rejects paths outside the repository and binds to 127.0.0.1.
- **Checklist:** ticks keyed by text, a parse failure falls back to none, a clipboard refusal
  says so.
- **Reading rail script:** works out the current heading on every crossing, so a jump lands
  right. `decodeURIComponent` is safe on Hugo's anchors.
- **CI:** Lint and Test (Browser) pass on #190's head.

## Round 2 resolution

All fixes are on #190's branch (`content/money-on-screen-reading`). Each finding was checked
again before it was fixed. None turned out wrong.

| #    | What was done                                                                                                                                                                                                                                                                                                                                 | Verified by                                                                                                                                                                                                                                                                                 |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9    | `render-heading.html` and `rule-groups.html` read rules and part openers only when the post has a tldr (`.HasShortcode "tldr"`). The guide says so (`edeb3aa`, `9786fc7`).                                                                                                                                                                    | New spec test on docker-desktop-disk-full-macos: "1. Check whether you have this problem" is a plain heading, and the page has no `.rule-num` or `h2.part`. The Money on Screen tests still find 14 rule headings and both kickers.                                                         |
| 10   | Titles go through `plainify \| htmlUnescape` in `rule-groups.html`, which feeds the rail, the tldr and its Markdown variant (`edeb3aa`).                                                                                                                                                                                                      | Same test, at 1440px: the rail reads "Problem 1: df Doesn’t Mean What You Think on APFS" and contains no `<code>`.                                                                                                                                                                          |
| 11   | A literal `replace` attaches the label, and a body that doesn't start with a paragraph fails the build (`2f8848c`).                                                                                                                                                                                                                           | Scratch Hugo 0.164 site: `You keep $5 back` and `Saves ${1}` keep their text, `Q & A *now*` still renders `Q &amp; A <em>now</em>`, and a list-first body stops the build with "[!gets] in /p/: the sentence must come first, as a paragraph".                                              |
| 12   | The three guards are gone. `video`, `checklist` and `bill-split` print `<script type="module">` on every call, and `js.html` says why (`2f8848c`).                                                                                                                                                                                            | Built page: one module tag per script, `video.ts` twice (two clips). Playwright on the built site: at 390px the phone poster is swapped in and the clip plays; at 1280px it keeps the desktop poster; under reduced motion it stays paused at 0 s. The checklist and bill-split specs pass. |
| 13   | The current link gets `aria-current="location"`, and the others lose the attribute (`edeb3aa`).                                                                                                                                                                                                                                               | The rail spec now expects `a[aria-current=location]` after a jump.                                                                                                                                                                                                                          |
| 14   | `demo.html` loads the font by a relative path. `render.ts` opens it as `file://`, asserts `document.fonts.load` as `brand/render.ts` does, and loses `serve()` and four imports. The demo's comment no longer mentions Python (`fb84d0b`).                                                                                                    | Probe in the devcontainer's Chromium: over `file://` the font's status is `loaded`, the assertion finds 1 face, and all 11 figures render. **Still not verified:** a full run with Chrome and real ffmpeg on the Mac.                                                                       |
| Nits | Phone poster: accepted as noted, no change. Bill-split: the exact share in integers, cut, "…" only if more follows; the total accepts thousands separators only in their place. Guess: unrevealed answers are `visibility: hidden` in every mode, which replaces the forced-colors block; a visibility transition keeps the fade (`a4b142d`). | Spec: `1,2,3` is invalid, $100.01 / 4 shows "$25.0025", $0.02 / 3 shows "$0.0066…", and the answer is hidden before the toggle and visible after it.                                                                                                                                        |

Gates: every step of `bun run check` passes. `format:check` flags only the same eight untracked
review documents from earlier sessions, so formatting was checked on the tracked files
(oxfmt and gotmplfmt, clean). `bun run test`: go-live 44 pass, API 45 pass, workerd 3 pass,
Playwright 568 passed and 15 skipped. The new test's rail half skips on the mobile projects.

## Review Round 3

Reviewed: the local head of #190, `5d2d7be` (the round 2 fixes `edeb3aa`..`9786fc7`), plus
another pass over every file the three PRs touch, looking for what rounds 1 and 2 did not
probe. Same versions as round 1. Probes: a production build of `5d2d7be` into the scratchpad,
a scratch Hugo 0.164.0 site with copies of `guess.html` and `checklist.html`, a Bun script
comparing the bill-split arithmetic with `BigInt`, and `post-components.spec.ts` run locally
(28 passed, 4 skipped: the rail steps skip on the mobile projects).

| #    | Round 2 finding                               | Status                                                                                                                                                                                                       |
| ---- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 9    | Rule styling on older posts                   | **Resolved**: in the build, Money on Screen has 14 `rule-num` and 2 `h2.part`; docker-desktop-disk-full-macos and publishing-multi-platform-docker-images-… have 0. Only local so far (#15).                 |
| 10   | Escaped `<code>` in the rail                  | **Resolved**: 0 `&lt;code` in either older post's HTML; the new spec step checks it. Only local (#15).                                                                                                       |
| 11   | `$` in a `[!gets]` title, list-first body     | **Resolved**: `replace` with a limit is literal, and the `errorf` guard is in place. Only local (#15).                                                                                                       |
| 12   | Once-per-page guards                          | **Resolved**: one `type="module"` tag per call (`video.ts` twice, the others once). The CSP's `script-src 'self' …` covers module scripts unchanged. Only local (#15).                                       |
| 13   | `aria-current` empty                          | **Resolved**: `"location"` on the current link, removed elsewhere. Only local (#15).                                                                                                                         |
| 14   | `render.ts` server, no font check             | **Resolved in code**: `file://`, a relative font URL, the `document.fonts.load` assertion. Round 1 #7 still stands: no run yet with Chrome and real ffmpeg on the Mac. Only local (#15).                     |
| Nits | Exact share, thousands separators, guess a11y | **Resolved**: the exact share matches `BigInt` arithmetic up to about $900 billion (probe); past that, see #17. The answers are `visibility: hidden` until revealed, and the colour fade survives both ways. |

### Summary

The round 2 fixes are correct, and the code from all three PRs now holds up. One thing must
happen before #190 merges, and it is not code:

- **#15.** The six commits that fix round 2 exist only on the local branch. GitHub's #190 is
  still at `f3f1841`. CI has not run on them, and merging #190 now would ship the two round 2
  bugs that affect live posts (#9, #10). Its description also still describes `f3f1841`.

Two small bugs remain in the components, neither visible in the current post: `guess` splits
a line at its first `//`, so a URL in the code breaks it (#16), and the bill-split's exact share
goes wrong for totals past about $900 billion, on the post that warns about 2⁵³ (#17).

### Important

#### 15. The round 2 fixes are not on the PR, so CI has not checked them (#190)

`git ls-remote github refs/heads/content/money-on-screen-reading` returns `f3f1841`. Local
`HEAD` is `5d2d7be`, six commits ahead (`edeb3aa`..`5d2d7be`). The checks on #190 (Lint, Test
(Browser): success) are for `f3f1841`, which still has the round 2 bugs. The round 2
resolution's gates ran locally, and `format:check` was run by hand on the tracked files
because of untracked review notes. CI is the first clean run of the whole gate.

The description is stale in three places. It leaves out that rule headings apply only on a
post with a `tldr`, and that the component scripts are now modules. Its Verification line
says "566 passed, 13 skipped", while the round 2 resolution reports 568 and 15.

**Fix:** push the branch, wait for Lint and Test (Browser) on `5d2d7be`, then update the
description's Changes (the `tldr` gate, module scripts) and its Verification counts.

### Minor

#### 16. `guess` splits a line at its first `//`, so a URL in the code breaks the example (#190)

`services/www/layouts/_shortcodes/guess.html:29`

`^(.*?)//\s?(.*)$` takes the shortest code part, which ends at the first `//`. Probe with the
shortcode in a scratch Hugo 0.164 site: `fetch("https://example.org").status  // 200` renders
`fetch("https:` as code and hides `example.org").status  // 200` as the answer. A regex literal
or a string with `//` has the same problem. Money on Screen has no such line, but the guide
offers `guess` for any code whose output the reader should predict.

**Fix:** require whitespace before the comment, `^(.*?\s)//\s?(.*)$`. Same probe: the URL line
splits before `// 200`, `/a\/\/b/  // matches "a//b"` keeps its answer whole, and the post's
three lines render exactly as before (the spaces were already in the code part). Add one line
with a URL to the docs' example, or a spec case, so this stays covered.

#### 17. Bill-split: the exact share is wrong past about $900 billion, and can drop its "…" (#190)

`services/www/themes/terminal/assets/js/widgets/bill-split.ts:50-55`

`parseCents` accepts any safe integer of cents, up to $90 trillion. The exact share then
multiplies by 100, which passes 2⁵³ above about $900.7 billion. Probe, the same arithmetic
against `BigInt`:

| Total, people              | Widget                    | Exact                     |
| -------------------------- | ------------------------- | ------------------------- |
| $90,071,992,547,409.91 ÷ 7 | $12,867,427,506,772.8432… | $12,867,427,506,772.8442… |
| $90,071,992,547,409.91 ÷ 3 | $30,023,997,515,803.3024  | $30,023,997,515,803.3033… |

The second one claims to be exact. Nobody splits a dinner bill like that. But rule 2 of this
post tells the reader to use `BigInt` past 2⁵³ − 1, and a reader who wants to test the widget
will try exactly these numbers.

**Fix:** do what rule 4 says, and cap the input. In `parseCents`, return `null` above a limit
that keeps `cents * 100` safe, for example $1 billion (`cents > 100_000_000_000`). The field
then shows as invalid, as it does for `1,2,3`, and nothing else changes. Add the cap to the
existing invalid-input spec step.

### Nits

- **`checklist.html:13-14`:** a loose list (a blank line between items, or an item with a
  second paragraph) renders `<li><p>`, so the regex puts block `<p>`s inside `<label><span>`.
  Probe: `<label><input type="checkbox"><span><p>Tight two</p><p>With a second paragraph</p></span></label>`.
  A `<label>` may hold only phrasing content, and the paragraphs' margins change the spacing.
  Fail the build on it, the way `[!gets]` does now:
  `{{ if findRE "<li>\\s*<p>" $html 1 }}{{ errorf "checklist in %s: keep the list tight" .Page.RelPermalink }}{{ end }}`.

### Native-first audit

Rounds 1 and 2's tables stand. Pieces this round checked for the first time:

| Custom piece                                   | Built-in checked (where)                                                                                                          | Verdict                                                                                                                       |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Checkboxes put into `<li>` by `replaceRE`      | Goldmark task lists (`1. [ ] …`), on by default in Hugo 0.164. Probe: `<li><input disabled="" type="checkbox"> Ordered task</li>` | **Keep**: the built-in boxes are disabled and have no label, so the script would have to rewrite the DOM, which moves content |
| `guess` result split                           | —                                                                                                                                 | **Fix** (#16)                                                                                                                 |
| Exact share in `Number`                        | `BigInt`, or an input cap                                                                                                         | **Fix** with a cap (#17)                                                                                                      |
| Answers `visibility: hidden` with a transition | `visibility` interpolates discretely, visible whenever one end is visible (CSS Transitions)                                       | **Keep**: native, and it hides the answers from assistive tech                                                                |

### Checked and correct

- **Round 2 fixes:** each one in the code and, for #9, #10 and #12, in a production build of
  `5d2d7be`. Table above.
- **Scripts:** `video.ts` turns `autoplay` off and pauses whether or not the clip started
  before the module ran. Module scripts run after parsing, in document order, as `defer` did.
  `reading-rail.ts` stays a classic script, printed once by `page.html`.
- **Docs:** `docs/writing-posts.md` and `.claude/rules/writing-posts.md` match the code: the
  `tldr` gate, `render.ts`, unified diffs, a lowercase `[!gets]` sentence.
- **Security:** nothing new since round 1. No server in `render.ts` any more.
- **The post:** read again in full, with the round 1 claims. Rule numbers, the tldr and the
  checklist agree (14 each).

## Round 3 resolution

All fixes are on #190's branch (`content/money-on-screen-reading`). Each finding was checked
again before it was fixed. None turned out wrong.

| #   | What was done                                                                                                                                                                                           | Verified by                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 15  | The branch is pushed with this resolution, so #190 carries the round 2 and round 3 fixes. The description now covers the `tldr` gate, the module scripts and this round's fixes, with the counts below. | `git ls-remote` names the pushed head. CI runs on it.                                                                                                                       |
| 16  | `guess` takes the result from the first `//` after a space (`^(.*?\s)//\s?(.*)$`). The shortcode's comment and the guide say so (`f1499b4`).                                                            | Scratch Hugo 0.164 site: `fetch("https://example.org").status  // 200` hides only `200`. In the production build, the post's three results are unchanged.                   |
| 17  | `parseCents` returns `null` above $1 billion (`MAX_CENTS`), which replaces the safe-integer check: the cap is lower (`8b631d3`).                                                                        | New spec step: `1,000,000,000.00` is valid and `1,000,000,000.01` is marked invalid. $1 billion is 10¹¹ cents, and × 100 is 10¹³, far below 2⁵³ (about 9 × 10¹⁵).           |
| Nit | `checklist` fails the build when an item renders as `<li><p>` (a blank line between items, or a second paragraph) (`514ea1f`).                                                                          | Scratch site: the loose list stops the build with "checklist in /p/: one paragraph per item, no blank lines between them"; a tight list renders as before. The post builds. |

Gates: every step of `bun run check` passes. `format:check` flags only the same eight untracked
review documents from earlier sessions, so formatting was checked on the changed files
(oxfmt and gotmplfmt, clean). `bun run test`: go-live, API and workerd lanes pass; Playwright
566 passed, 15 skipped and 2 failed. The failures were timeouts in desktop-light only: "Remark42
follows the page theme" (it waits on the external comments server) and the sitemap sweep. Both
passed in the other three projects, and both pass when run again alone (5 passed, 3 skipped).

## Review Round 4

Reviewed: #190's head `48b63b6` (the round 3 fixes `f1499b4`..`514ea1f`), plus another pass over
every file the three PRs touch. This pass looked for what three rounds had not probed: the
components as a reader uses them (keyboard, phone keypad, wrong input) and the post's own rules
applied to its own widget. Same versions as round 1. Probes: a production build of `48b63b6`
into the scratchpad, served statically and driven with agent-browser (Chromium 156), the
widget's `parseCents` run in Bun, and `Intl.NumberFormat` in Bun 1.4.4.

| #   | Round 3 finding                      | Status                                                                                                                                                                                               |
| --- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 15  | Round 2 fixes not pushed             | **Resolved**: `git ls-remote` gives `48b63b6`, the local head. Lint and Test (Browser) pass on it, and the description matches the code and gives the real counts (2 timeouts reported, not hidden). |
| 16  | `guess` splits at a URL's `//`       | **Resolved**: `^(.*?\s)//\s?(.*)$` (`guess.html:30`), and the guide's table says "after a space and `//`".                                                                                           |
| 17  | Exact share wrong past ~$900 billion | **Resolved** in the arithmetic: `MAX_CENTS` keeps `bill * 100` at 10¹³ at most, and the spec covers both sides of the cap. But the cap is a limit the reader is never told about (#18).              |
| Nit | Loose list in `checklist`            | **Resolved**: `findRE "<li>\s*<p>"` stops the build with a message that says what to change.                                                                                                         |

### Summary

The round 3 fixes are correct, and the PR is pushed and green. Nothing here breaks a page.
What's left is about the post practising what it preaches:

- **#18.** The bill-split widget sits under rule 3 of a post whose rule 12 says "state the
  limit in the error". When the total is wrong, all it shows is a red border. Round 3's
  $1 billion cap made that a limit nobody can find. Next to a field reading
  $1,000,000,000.01, the receipts still show the $100.00 split.
- **#19.** The guess toggle is a hidden checkbox drawn as an underlined link. Enter does
  nothing, and once open its visible text and its accessible name disagree. A `<details>`,
  which the theme already slides for the contents, does the job with less code. Round 1
  ruled `<details>` out on a premise that doesn't hold.

### Important

#### 18. The widget's error is a red border alone, with no text and no limit, against the post's own rule 12 (#190)

`services/www/layouts/_partials/widgets/bill-split.html:7`,
`services/www/themes/terminal/assets/js/widgets/bill-split.ts:46-51`,
`services/www/themes/terminal/assets/css/main.css` (`.widget input[aria-invalid='true']`)

Probe in the built page: typing `1,000,000,000.01` sets `aria-invalid="true"` and turns the
border `rgb(180, 35, 24)`. That is all. There is no message, no `aria-describedby`, and the
widget's text still reads "Exact share $33.3333… Each of 3 pays $33.33 … Collected $100.00"
beside the new total. A screen reader hears "invalid entry" with no reason. A sighted reader
gets a colour and no reason.

Rule 12, on the same page: "'3,000.00 or less today' tells the person what to type next,
where 'Invalid amount' sends them looking for the limit. Keep what they typed … keep every
total on the last valid value while the field is wrong, and say that something needs fixing."
The widget keeps the typed text and the last valid totals, which is right. It never says what
is wrong. WCAG 3.3.1 (Error Identification) asks for the same thing: the error "described to
the user in text". Rule 14 promises that commas and a `$` are accepted, so a reader who tries
the widget expects it to follow the post's rules. Round 3 expected this reader too: "a reader
who wants to test the widget will try exactly these numbers".

**Fix:** a line under the inputs that holds its space from the start, so showing it moves
nothing (the guide's no-shift rule). Point the field at it with `aria-describedby`, and fill
it only while the total is invalid:

```html
<p class="widget-error" id="bill-split-error" aria-live="polite"></p>
```

```ts
error.textContent = bill === null ? "Type an amount up to 1,000,000,000.00, like 1,234.56" : "";
```

The text states the limit and shows the format, as rule 12 asks. Dim the two receipts while
the field is wrong (`.widget-cols { opacity: .5 }` keyed on `:has([aria-invalid=true])`), so
"the last valid value" is visibly that. In the spec, next to each `aria-invalid` assertion,
check that the message says "1,000,000,000.00".

### Minor

#### 19. The guess toggle doesn't answer Enter, and once open its label and name disagree; `<details>` does this natively (#190)

`services/www/layouts/_shortcodes/guess.html:39-48`,
`services/www/themes/terminal/assets/css/main.css:1948-2000`

The toggle is an `opacity: 0` checkbox inside a `<label>` drawn as an underlined accent-coloured
link, with "Show the results" and "Hide the results" crossfading in one grid cell. Probe in
the built page:

- **Enter does nothing.** With the checkbox focused, Enter leaves `checked` false and the
  answers `visibility: hidden`. Only Space toggles it. Checkboxes work that way, but this one
  looks like a link, and Enter is the key people press on a link.
- **Name and visible text disagree when open.** After Space, `.guess-hide` is at opacity 1
  ("Hide the results" on screen), while the accessibility tree has
  `checkbox "Show the results" [checked=true]`. WCAG 2.5.3 (Label in Name) asks that the name
  contain the visible text. A voice-control user who says "click Hide the results" gets
  nothing. The spec's comment ("One accessible name; the checked state says whether the
  results show") shows the fixed name was chosen on purpose. The swapping visible text is
  what breaks it.

**Should this exist?** Round 1 kept the checkbox because "the answers sit inside the code
lines; a `<details>` body is a block below". The `<details>` doesn't need to hold the answers.
They are shown from outside, by `:has()`, exactly as now. The block below is the **note**,
which is already a block below, opened with a hand-made 0fr→1fr wrapper:

```html
<details class="guess-reveal">
  <summary>Show the results</summary>
  <div class="guess-note">…</div>
</details>
```

```css
.guess:has(.guess-reveal[open]) .ans { visibility: visible; … }
```

The theme already slides a `<details>` this way (`.toc details::details-content`,
`main.css:1637-1647`, added by this PR), with reduced motion handled. `<summary>` answers Enter
and Space, is exposed with its expanded state, and its name is its visible text. Keep that
text fixed, with a marker that turns when open. That deletes the hidden checkbox, its
`aria-label`, the label's focus ring rule, the `.slot` crossfade with its two spans, and the
`.guess-note-wrap` double wrapper: about 45 lines of CSS become about 10. In the spec,
replace `getByRole("checkbox", …)` with the summary and `toHaveAttribute("open")`, and press
Enter, not click, so the keyboard path is covered.

#### 20. On a phone set to a comma-decimal region, the widget can't take cents (#190)

`services/www/layouts/_partials/widgets/bill-split.html:7`,
`services/www/themes/terminal/assets/js/widgets/bill-split.ts:10`

`inputmode="decimal"` shows a keypad with "the digits and decimal separator for the user's
locale (typically . or ,)" ([MDN, inputmode](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/inputmode)).
Where that separator is a comma, the keypad has no point. The parser reads every comma as a
thousands separator. Run in Bun: `"100,50"`, `"12,5"` and `"100,00"` all return `null`, so
that reader can type whole dollars only. Rule 14 asks to "accept what people paste".

**Fix:** a comma followed by one or two digits at the end is a decimal point. A thousands
group always has three digits, so this can't misread an amount: `1,005` stays $1,005.00, and
`100,50` becomes $100.50. One alternative in the regex, `(?:[.,](\d{1,2})|\.(\d*))?`, or
normalise `,\d{1,2}$` to a point before parsing. Add `100,50` to the spec's valid inputs.

### Nits

- **`bill-split-mobile.png` is unused.** Since the widget replaced the figure, the post
  references only `bill-split.png` (the Markdown fallback). The phone version (97 KB) is still
  committed and published with the bundle (it is in the build's `images/`). `render.ts:35` also
  still renders it as a pair. Delete it, and render `bill-split` at column width only.
- **Widget label without a unit.** The field's label is "Total". Rule 13 says the currency
  sign belongs in the label, and the focused-amount clip keeps "$" outside the field. Use
  "Total ($)" or a `$` before the field, outside it.
- **"Copy as Markdown" drops the group labels.** `checklist.ts:53` maps only the items, so
  "Behind the screen:" and "On the screen:" are lost and the copy reads 1–14 as one list. Walk
  the checklist's children in order and emit a paragraph's text as a line of its own.

### Native-first audit

Earlier rounds' tables stand. Pieces this round checked for the first time:

| Custom piece                                                   | Built-in checked (where)                                                                                                                          | Verdict                                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Guess: hidden checkbox, label, `.slot` crossfade, note wrapper | `<details>`/`<summary>` + `::details-content` slide, already in `main.css:1637` for `.toc`                                                        | **Replace** (#19); round 1's **Keep** rested on the answers having to be inside the `<details>`, which they don't                    |
| `money()` in `bill-split.ts`                                   | `Intl.NumberFormat("en-US", { style: "currency" })`. Probe: `format("90071992547409.91")` is exact, `format(9007199254740991 / 100)` loses a cent | **Keep**: a Number argument is the float the post warns about. The exact string form would save one line                             |
| `aria-invalid` set by hand                                     | Constraint validation (`setCustomValidity`, `reportValidity`)                                                                                     | **Keep**: the browser's message shows only on submit or `reportValidity()`, as a bubble. The visible line (#18) is needed either way |
| `inputmode="decimal"` with a point-only parser                 | —                                                                                                                                                 | **Fix** in the parser (#20)                                                                                                          |

### Checked and correct

- **Round 3 fixes:** the code, the spec steps and the pushed head. See the table at the top.
- **Global hooks:** `render-codeblock-diff.html` and the alert branch of
  `render-blockquote.html` apply site-wide. No other content has a `diff` fence, an alert, or
  any of the new shortcodes (grep over `content/`), so they change no older post.
- **Mirrors:** in the built `index.md` the tldr is a linked list, the guess keeps its code and
  results, the widget becomes its fallback figure plus "Try it on the page", and each clip
  becomes its poster plus a link. `llms-full.txt` gets the captions and no tldr, as its template
  says.
- **Scripts:** `video.ts`, `checklist.ts` and `reading-rail.ts` read again. The poster swap
  reads the media query once, as `<source media>` does. Stored ticks still parse defensively.
  The rail works out the current heading from geometry on every crossing.
- **`render.ts`:** read in full. It checks for ffmpeg before launching the browser, the
  font assertion fails loudly, frames go to a temporary folder that is always removed, and
  clips are stepped, so a re-run gives the same frames. Round 1 #7's open item is unchanged:
  no run yet with Chrome and real ffmpeg on the Mac.
- **Security:** nothing new. Every new DOM write is `textContent` or `createElement`.

## Round 4 resolution

All fixes are on #190's branch (`content/money-on-screen-reading`), the only open PR, as in
rounds 1–3. #187 and #188 are merged and get no commits; their code is fixed here and reaches
production with #190's next release. Each finding was checked again before it was fixed, and
none turned out wrong.

| #    | What was done                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Verified by                                                                                                                                                                                                                           |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 18   | `parseCents` returns cents or the message: "Type an amount, like 1,234.56" for a wrong format, "1,000,000,000.00 or less" over the cap. It shows in a `.widget-error` line reserved with `min-height: 1lh`, which the field names in `aria-describedby`. The receipts dim while the total is wrong (`cc0f619`).                                                                                                                                                                                    | New spec test: each message is the field's accessible description, the receipts are at opacity 0.5, and the widget's height doesn't change. The error colour has 6.0:1 contrast in light mode and 6.8:1 in dark. Screenshot at 390px. |
| 19   | The bar is the `<summary>` of a `<details class="guess-reveal">`, and the note is its content, sliding open through `::details-content` as `.toc` does. `:has(.guess-reveal[open])` reveals the results. Removed: the hidden checkbox, its `aria-label`, the label focus rule, the `.slot` crossfade and the 0fr wrapper (`141f5eb`). One change from the recommendation: "Show"/"Hide" still swap, by `display`, so the name follows the visible text, and both words are the same width in mono. | Spec: Enter on the summary opens it, and its name ends "Show the results" closed and "Hide the results" open. Screenshots at 390px, closed and open. Guide: toggles are `<details>`.                                                  |
| 20   | A comma before one or two final digits, after plain digits, is a decimal point. A grouped amount with a decimal comma (`1,234,56`) is still rejected (`cc0f619`).                                                                                                                                                                                                                                                                                                                                  | Spec: `100,50` is valid and collects $100.50. `1,2,3` is still invalid. Bun probe: `1,005` stays $1,005.00.                                                                                                                           |
| Nits | `bill-split-mobile.png` deleted, and `render.ts` renders `bill-split` at column width only (`8cb89ba`). A `$` before the field, outside it (`cc0f619`). "Copy as Markdown" walks the checklist in page order, so "Behind the screen:" and "On the screen:" stay above their items (`f19f1e0`).                                                                                                                                                                                                     | No reference to the deleted file is left. Spec: the copy starts with "Behind the screen:" and has "On the screen:" before item 6.                                                                                                     |

Gates: every step of `bun run check` passes. `format:check` flags only the same eight untracked
review documents from earlier sessions, so formatting was checked on the tracked files (oxfmt
and gotmplfmt, clean). `bun run test`: go-live 44 pass, API 45 pass, workerd 3 pass, Playwright
572 passed and 15 skipped. Playwright ran with `--workers=2`: at the default worker count, the
machine's load average of 25 on 8 cores made tests across the spec time out, including ones
this round doesn't touch. With two workers it passed fully every time. The bill-split test was
also split in two, because its new steps pushed it past the 30-second limit.

## Review Round 5

Reviewed: #190's head `514a8be` (the round 4 fixes `141f5eb`..`8cb89ba`, pushed; Lint and Test
(Browser) pass), plus the parts of the three PRs that four rounds read least: the ~740 lines of
CSS outside the components, the phone menu, the table of contents and the rail on older posts,
and the committed media. The CSS pass was a separate read, not anchored on the earlier rounds,
and every finding from it was probed again before it went in here. Same versions as round 1.
Probes: a production build of `514a8be` into the scratchpad, served statically and driven with
agent-browser (Chromium 156) at 390 and 1440px, with reduced-motion emulation; Playwright 1.61.1
on the same Chromium for forced colors and print media; a Python parse of the MP4 boxes.

| #    | Round 4 finding                      | Status                                                                                                                                                                                                                                                                                                        |
| ---- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 18   | Widget error a red border alone      | **Resolved**: both messages show and are the field's description; the widget stays 455px tall through every input tried; the receipts dim. _When_ the message shows is new (#23).                                                                                                                             |
| 19   | Guess toggle as a hidden checkbox    | **Resolved**: a `<summary>`, Enter opens it, the slide is `::details-content`. The deviation (Show/Hide still swap) is accepted: the name follows the visible text, so 2.5.3 holds; "expanded" plus "Hide" is redundant, not wrong. Its reduced-motion rule works; the guess's other transitions don't (#21). |
| 20   | No decimal comma                     | **Resolved**: `100,5` → $100.50, `1,00` → $1.00, `100,505` → $100,505.00, `1,2,3` invalid.                                                                                                                                                                                                                    |
| Nits | Unused figure, unit, copy groups     | **Resolved**: every file in the built `images/` is referenced (bill-split.png by the Markdown mirror only, as intended); the label reads "Total $"; the copy keeps both group labels.                                                                                                                         |
| 7    | (round 1) `render.ts` never run real | **Still open after four rounds.** #190 deletes `render.py`, the only script known to have produced the committed clips, and the guide makes `render.ts` the template for every post. One run on the Mac (Chrome, real ffmpeg) before merge closes it; until then, say so in the PR's Notes.                   |

### Summary

The round 4 fixes are correct. This pass read the CSS that four rounds had treated as
background, and two problems there should be fixed before #190 merges:

- **#21.** The reduced-motion block doesn't win the cascade. `.guess *` and `.checklist *` are
  weaker than the rules they cancel, so under `prefers-reduced-motion: reduce` the guess
  answers, their "?", the highlighted line and the checklist items all still transition. Round 1
  recorded reduced motion as honoured. On a post whose rule 8 is about reduced motion.
- **#22.** The clipping wrappers this PR adds for the menu and contents slides cut off the
  keyboard focus ring. On every page's phone menu, the focused last link shows only a line above
  it, which reads as a divider.

Three smaller ones: the bill-split flags an error while the reader is still typing (#23), the
rail styles every entry on an older `toc: true` post as a part heading (#24), and in forced
colors the rail marks every link as current (#25).

### Important

#### 21. Under reduced motion the guess and checklist transitions still run; the block's selectors are too weak (#190)

`services/www/themes/terminal/assets/css/main.css:2319-2326`, against `.guess .ln` (1846, 1892),
`.guess .ans` (1900), `.guess .ans::before` (1907), `.checklist input + span` (2027)

```css
@media (prefers-reduced-motion: reduce) {
  .guess *,
  .guess-reveal::details-content,
  .checklist *,
  .rail a {
    transition: none;
  }
}
```

`.guess *` has specificity (0,1,0); `.guess .ans` has (0,2,0), and a media query adds nothing,
so the original rule wins. `*` never matches `::before`. `.checklist input + span` is (0,1,2).
Probe with reduced-motion emulation (`matchMedia` true) on the built post:

| Element                   | Computed `transition`           |
| ------------------------- | ------------------------------- |
| `.guess .ans`             | `color 0.25s, visibility 0.25s` |
| `.guess .ans::before`     | `opacity 0.25s`                 |
| `.guess .ln`              | `background-color 0.25s`        |
| `.checklist input + span` | `color 0.2s`                    |
| `.rail a`, the slides     | `none` (these selectors win)    |

These are short fades, not large motion, so the harm is small. But
`docs/writing-posts.md:64` promises that reduced motion turns the animations off, round 1's
"Checked and correct" and the round 2 resolution both recorded it as true, and no test checks it.

**Fix:** turn transitions off where they are set, so specificity always matches. The file
already nests `@variant max-sm` inside rules (`main.css:2310`). Tailwind 4.3.3 defines
`motion-reduce` the same way (`@media (prefers-reduced-motion: reduce)`):

```css
.guess .ans {
  transition:
    color 250ms ease,
    visibility 250ms;
  @variant motion-reduce {
    transition: none;
  }
}
```

Do it for every rule this PR gives a `transition`, then delete both separate blocks
(`main.css:1677-1682` and `2319-2326`). In `post-components.spec.ts`, add one test under
`page.emulateMedia({ reducedMotion: "reduce" })` that checks `transition-duration` is `0s` on
`.guess .ans` and `.checklist input + span`, so this can't come back unnoticed.

#### 22. The menu and contents wrappers clip the keyboard focus ring (#190, every page)

`services/www/themes/terminal/assets/css/main.css:1671-1675` (`.toc-body, .mobile-menu > div
{ overflow: hidden }`)

The slide needs `overflow: hidden` on the row that shrinks. The global `:focus-visible` outline
is 2px wide, 2px outside the element, so whatever reaches the wrapper's edge loses that side.
Probe at 390px, menu open, last link focused: `:focus-visible` matches, outline `solid 2px`,
offset `2px`; the link's box is x 16–374, bottom 309, and the clipping box is x 16–374, bottom 309. The screenshot shows only a line above "Contact", which looks like a separator, not focus.
Every menu link loses its left and right sides. In the contents box, each top-level link loses
its left side (both at x 33). Before this PR, neither sat inside an overflow container. WCAG
2.4.7 asks that keyboard focus be visible.

**Fix:** give the ring room inside the clipped box:

```css
.toc-body > div,
.mobile-menu > div > div {
  padding: 4px;
  margin: -4px;
}
```

That leaves the layout as it is. `overflow: clip` with `overflow-clip-margin` would be the native
answer, but BCD has Safari at `false` for `overflow-clip-margin`, so it isn't one yet. Add the
phone-menu case to the spec: Tab to the last link, and check that its box plus the outline fits
inside the wrapper.

### Minor

#### 23. The bill-split flags an error while the reader is still typing (#190)

`services/www/themes/terminal/assets/js/widgets/bill-split.ts:73` (`input` → `update`)

Round 4's error runs on every keystroke. Probe, typing `1,234.56`, the example in the error's
own text, one character at a time:

```text
1        → $1.00
1,       → ERROR "Type an amount, like 1,234.56"
1,2      → $1.20      (the decimal comma, for now)
1,23     → $1.23
1,234    → $1,234.00
```

The commonest path is worse: select the field, delete, type. The empty field is invalid, so the
message shows, and `aria-live="polite"` announces it before the first digit. A screen reader user
hears "Type an amount" every time they clear the field or type a thousands comma, and a sighted
reader sees the text flash red. Rule 12 asks for an error the reader can act on, and a
half-typed amount isn't one.

**Fix:** "reward early, punish late". On `input`, recompute when the value parses, and clear
the error as soon as it does. Set `aria-invalid` and the message on `change`, which fires when
the reader leaves the field or presses Enter. About four lines in the loop:

```ts
total.addEventListener("input", () => {
  if (typeof parseCents(total.value) === "number") update();
});
total.addEventListener("change", update);
```

`update()` keeps doing both jobs. The spec's error steps then call `total.blur()` (or
`press("Enter")`) after each `fill`. The brief `$1.20` on the way to `1,234` is the price of
the decimal comma, and it is acceptable once no error flashes with it.

#### 24. On an older `toc: true` post, every rail entry is styled as a part heading (#190)

`services/www/themes/terminal/assets/css/main.css:2283-2287`,
`services/www/themes/terminal/layouts/_partials/reading-rail.html:19`

Since round 2's #9, `rule-groups.html` returns h2 groups without items on a post without a
`tldr`, so `reading-rail.html` gives every link `.rail-part-link`: bold, in the text colour,
with `padding-top: 0.75rem`. Probe at 1440px on docker-desktop-disk-full-macos: 14 rail links,
14 `.rail-part-link`, each `600 | rgb(26, 26, 26) | 12px`. Same on
publishing-multi-platform-docker-images-… (12 of 12). The muted-versus-current contrast that marks
the reader's place is gone; only the 2px bar is left. These are the live posts round 2 protected
from rule styling.

**Fix:** style a part link as a part only beside rules:
`.rail:has(.rail-part) .rail-part-link { … }`, which is one selector change. A plain h2 link then
takes `.rail a`'s muted style. These posts also keep their contents box at the top, with the rail
beside it from 82rem. That is acceptable (the box scrolls away and the rail stays), so this
review leaves it.

#### 25. In forced colors, the rail marks every link as current (#190)

`services/www/themes/terminal/assets/css/main.css` (`.rail a`, `.rail a[aria-current]`)

Every rail link has a 2px `transparent` left border, and the current one gets the accent colour.
Forced colors replace both with LinkText. Playwright, `forcedColors: "active"`, after scrolling to
rule 1: the current link's border is `2px solid rgb(0, 0, 159)`, and so is every other link's.
The one thing the rail adds over a list of links is lost.

**Fix:**

```css
@variant forced-colors {
  .rail a {
    border-left-color: Canvas;
  }
  .rail a[aria-current] {
    border-left-color: Highlight;
  }
}
```

### Nits

- **Print:** `.reading-progress` keeps `display: block; position: fixed` under `@media print`
  (probe). Whether Chromium prints it on each page is unverified. Add `.reading-progress, .rail`
  to the print block's `display: none`. It sits outside the layers, so it wins.
- **Dead CSS:** `.body-proportional :is(p, li, td, figcaption) code` (`main.css:2315`) repeats
  preflight, which already gives `code` the mono family, and a matching rule always beats
  inheritance (probe: `<code>` in a serif paragraph computes to JetBrains Mono).
  `display: none` in `.mobile-menu[hidden]` (`main.css:1659`) never applies, because preflight's
  `[hidden]` rule is `!important`. The other two declarations there are needed.
- **One widget per page:** `id="bill-split-error"` and `id="try-bill-split"` would repeat if a
  post used the widget twice, and `aria-describedby` would then name the first error. Derive both
  from a per-call value (`.Ordinal`) when a second widget appears. No change needed now.
- **Ledger:** `docs/native-first-audit.md` got one row from five rounds of verdicts. Add the
  Keeps (the `video` shortcode, the checklist's own checkboxes over Goldmark task lists, the
  hand-set `aria-invalid` over constraint validation, `money()` over `Intl.NumberFormat`, the
  0fr grid inside `::details-content`) and the Later (`scroll-target-group`), so the next audit
  doesn't do them again.
- **Progress line under reduced motion:** it still animates (`animation-name:
  reading-progress`). It moves only with the reader's scroll, so it is no autonomous motion.
  Keep it. Noted so the choice is on record next to #21.

### Native-first audit

Earlier rounds' tables stand. Pieces this round checked for the first time:

| Custom piece                                                        | Built-in checked (where)                                                                                | Verdict                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Separate reduced-motion blocks                                      | `@variant motion-reduce` nested per rule (Tailwind 4.3.3), as `@variant max-sm` already is              | **Replace** (#21)                                                                                                                                                                                                                                                               |
| 0fr→1fr grid inside `::details-content`                             | `interpolate-size: allow-keywords` (BCD: Chrome 129, Safari preview, Firefox no)                        | **Keep**: not cross-browser yet. `::details-content` itself is Chrome 131, Firefox 143, Safari 18.4                                                                                                                                                                             |
| Phone menu: `@starting-style`, display transition, `mobile-menu.ts` | `<details>` + `::details-content`, the slide `.toc` and `guess` already use; the ledger's `popover` row | **Later**: `<details>` needs no top layer, so the ledger's "needs a design pass" reason for waiting doesn't apply to it. It would delete `mobile-menu.ts` and the `@starting-style` rule, and match the guide's "a toggle is a `<details>`". A follow-up PR, not a blocker here |
| `overflow: hidden` on the sliding rows                              | `overflow: clip` + `overflow-clip-margin` (BCD: Safari `false`)                                         | **Keep** with padding (#22)                                                                                                                                                                                                                                                     |
| `transparent` border as the rail marker                             | Forced-colors system colours                                                                            | **Fix** (#25)                                                                                                                                                                                                                                                                   |
| Validation on `input`                                               | `change` event for the error, `input` for the result                                                    | **Fix** (#23)                                                                                                                                                                                                                                                                   |

### Checked and correct

- **Round 4 fixes:** each one in the code and in the browser; see the table at the top.
- **Media (#187, #188, live):** all three MP4s have `moov` before `mdat` (fast start), one video
  track and no audio, H.264 High, 7–8 s, and native controls (2.2.2). The largest file in the
  post is 173 KB. Nothing committed goes unreferenced.
- **The post's metadata:** the description is 152 characters, keywords set, the share image is
  the post's most telling figure with its own `imageAlt`; the `seo.spec` related-posts exemption
  is justified (no other post on the topic yet).
- **Phone menu behaviour:** `aria-expanded` follows the state, focus stays on the button and Tab
  goes to the first link, and a closing menu can't take focus during its 250ms exit (Chromium;
  Firefox and Safari not probed). No Escape-to-close and no `aria-controls` predate this PR.
- **Cascade between `.prose` and `.body-proportional`:** the rule line stays mono at 16px;
  other paragraphs, lists and tables are sans at 17px. Every new non-widget colour is a
  `light-dark()` token. Every new selector matches on the post or on an older `toc: true` post.
  The rail overlaps nothing from 82rem to 1440px and scrolls on short windows.
- **Templates read in full:** `page.html`, `header.html`, `js.html`, `reading-rail.html`,
  `rule-groups.html`, `tldr.html`, `widget.html`, `checklist.html`, `video.html`, `video.ts`,
  `reading-rail.ts`, and the Markdown variants. Nothing beyond the nits above.
- **Security:** nothing new. The round 4 code writes only `textContent`.

## Round 5 resolution

All fixes are on #190's branch (`content/money-on-screen-reading`), as in rounds 1–4. Each
finding was checked again before it was fixed, and none turned out wrong. Each new assertion
was also run against the unfixed CSS and widget: all seven failed, then passed with the fixes.

| #    | What was done                                                                                                                                                                                                                                                                                                                                                                                                          | Verified by                                                                                                                                                                                                                                                                                                                                                                   |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 21   | Each of the eight rules this PR gives a `transition` nests `@variant motion-reduce { transition: none; }`, so the override always has the rule's own specificity. Both separate reduced-motion blocks are gone. The `.toc nav a` hover fade comes from `master` and isn't motion, so it was left (`7dc74ef`).                                                                                                          | The compiled CSS has one `prefers-reduced-motion` rule per selector, `.guess .ans:before` included. New spec test under `reducedMotion: "reduce"`: `transition-duration` is `0s` on `.guess .ln`, `.guess .ans`, its `::before` and `.checklist input + span`.                                                                                                                |
| 22   | The two clipping rows get `padding-inline: 4px; margin-inline: -4px`, and their content `padding-bottom: 4px`, so the ring fits inside the clip. Horizontal padding leaves the collapsed height at 0. The open menu and contents box are 4px taller (`c1898cf`).                                                                                                                                                       | Screenshots at 390px: the focused "Contact" link and the first contents link on docker-desktop-disk-full-macos each show a whole ring. The mobile menu spec now checks, once the slide settles, that every link plus 4px fits inside the clipping row.                                                                                                                        |
| 23   | On `input`, the widget recomputes only when the value parses, which also clears an error. `change` (leaving the field, or Enter) runs the full update, error included. The guide says so (`e98cb89`).                                                                                                                                                                                                                  | Spec: clearing the field and typing `1,` leaves `aria-invalid="false"` and no description; `234.56` then collects $1,234.56. `12..3`, `1,2,3` and the cap show their messages after `blur()` or Enter. `100,50` clears the error while typing.                                                                                                                                |
| 24   | The part-link style applies only in a rail that has part titles: `.rail:has(.rail-part) .rail-part-link` (`c1898cf`).                                                                                                                                                                                                                                                                                                  | Spec on docker-desktop-disk-full-macos at 1440px: a rail link that isn't current has font weight 400. Money on Screen's part titles and links are unchanged.                                                                                                                                                                                                                  |
| 25   | `@variant forced-colors` gives the rail borders system colours: `Canvas`, and `Highlight` for the current link (`c1898cf`).                                                                                                                                                                                                                                                                                            | Spec: under `forcedColors: "active"`, the rail's links have exactly two border colours. The first version of the assertion read the colour at once and failed, because the 200ms border transition was still running from the old forced value. A minimal Chromium page showed system colours survive forced colors, so the assertion now polls until the transition settles. |
| Nits | Print hides `.reading-progress` and `.rail`. The dead `code` font rule and the `display: none` in `.mobile-menu[hidden]` are gone (`b3b8979`). The widget ids: no change until a post uses a widget twice. The ledger got the review's Keep and Later verdicts, and its phone-menu row now names `<details>`, which needs no design pass (`9fee5f8`). The progress line under reduced motion: kept, as the round said. | The print block's selector list. Inline code keeps the mono family through preflight's `code` rule (the round's probe). `bun run check`'s format step passes on the ledger.                                                                                                                                                                                                   |

Gates: every step of `bun run check` passes. `format:check` flags only the same eight untracked
review documents from earlier sessions, so formatting was checked on the changed files (oxfmt,
clean; gotmplfmt, clean). `bun run test`: go-live 44 pass, API 45 pass, workerd 3 pass,
Playwright (`--workers=2`) 574 passed, 15 skipped and 2 failed. The two failures were the
sitemap-wide sweeps in `seo.spec.ts` on desktop-dark ("internal page links all carry a trailing
slash", "posts link out to related posts"), the same load timeouts as in round 3. Both pass when
run again alone in all four projects (8 passed). Round 1 #7's open item is unchanged: `render.ts`
has still not been run with Chrome and real ffmpeg on the Mac.

## Review Round 6

Reviewed: #190's head `7cb46a8` (the round 5 fixes `e98cb89`..`9fee5f8`, pushed; Lint and Test
(Browser) pass). #187 and #188 have had no change since round 5. Same versions as round 1.
Probes: a production build of `7cb46a8` into the scratchpad, served statically and driven with
agent-browser (Chromium 156) at 390px; a read of every `transition` and `animation` in
`main.css` against `master`'s (`ce189dc`).

| #    | Round 5 finding                          | Status                                                                                                                                                                                                                                                                                                                                                                                         |
| ---- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 21   | Reduced motion loses the cascade         | **Resolved**: every `transition` #190 adds (eight rules, the slides, guess, checklist and rail) nests its own `@variant motion-reduce`, so the override has the rule's specificity. The ones left (`main.css:115`–`1621`) come from `master`. The progress line's scroll-driven animation stays, as round 5 decided.                                                                           |
| 22   | Clipping wrappers cut the focus ring     | **Resolved**: at 390px, the menu's first and last links and the contents box's first and last links have 4px of room left and right, at least 4px below, and 13px (contents) or 33px (menu) above, more than the ring's 4px. The new test checks left, right and bottom; the top has room by layout. `margin-inline: -4px` adds no horizontal scroll (`scrollWidth` 390 at 390).               |
| 23   | Error while still typing                 | **Resolved**: `input` runs `update` only for a value that parses, `change` runs it always. Values over the cap parse to a message, so their error also waits for `change`. The field isn't in a `<form>`, so Enter fires `change` and submits nothing. The guide says so.                                                                                                                      |
| 24   | Older posts' rail styled as parts        | **Resolved**. The new selector `.rail:has(.rail-part) .rail-part-link` weighs (0,3,0), more than `.rail a:hover` and `.rail a[aria-current]` (0,2,1), so it now beats both where the old one lost. No visible change: all three set the same `color: var(--color-terminal-fg)`, and the part rule doesn't set the border, which is what marks the current entry.                               |
| 25   | Forced colors mark every link current    | **Resolved**: `Canvas` and `Highlight` borders; the test polls until the border transition settles.                                                                                                                                                                                                                                                                                            |
| Nits | Print, dead CSS, widget ids, ledger      | **Resolved**: print hides the rail and the progress line (the print block is outside the layers, so it wins). The `[hidden]` rule keeps only what preflight doesn't set, with a comment saying why. The ledger has the Keep and Later rows, each with where it was checked.                                                                                                                    |
| 7    | (round 1) `render.ts` never run for real | **Still open, and recorded**: #190's Notes now say it ran only in the devcontainer with a stub ffmpeg and must run once on macOS before the next figure change. This container has no `ffmpeg`, so the review can't close it either. Not a merge blocker as long as it stays in the Notes: the committed figures came from `render.py`, and nothing renders them again until a figure changes. |

### Summary

Every round 5 finding is fixed correctly and covered by a test that fails without the fix.
This round found nothing new. The fixes changed little: CSS nesting, two selectors, a padding
pair and two event listeners. Each was checked in the cascade or in the browser, not only read.
From the review's side, #190 is ready to merge. The one open item, round 1's #7, is a
pre-release step for the next figure change, and the PR's Notes record it.

### Important

None.

### Minor

None.

### Nits

None.

### Native-first audit

Earlier rounds' tables stand, and the ledger now holds them. The round 5 fixes add no custom
piece: `@variant motion-reduce` and `@variant forced-colors` are Tailwind 4.3.3's own variants,
and `change` is the platform's commit event for a text field. Constraint validation
(`:user-invalid`, `setCustomValidity`) was considered again for #23's timing. It stays **Keep**
as the ledger records: `:user-invalid` would style the field, but the message line and the
receipts' dimming still need the script, so it would delete nothing.

### Checked and correct

- **Round 5 fixes:** each one in the code, its test and the browser; see the table at the top.
- **Stale receipts while typing:** with an unparsed value in the field (cleared, or `1,`), the
  receipts keep showing the last amount that parsed, undimmed, until the reader leaves the
  field. Dimming them on every `input` would bring back the flicker #23 removed, once per
  thousands comma. **Keep** as it is.
- **Specificity of the new rail selector** (#24): see the table. `:has()` is Baseline 2023, and
  the rail appears only from 82rem.
- **Guide and PR description:** `docs/writing-posts.md` describes the widget's new error timing,
  and #190's description matches the code: error on leaving the field, plain entries on older
  posts, focus rings, forced colors, print.
- **Security:** nothing new. The widget still writes only `textContent`.
