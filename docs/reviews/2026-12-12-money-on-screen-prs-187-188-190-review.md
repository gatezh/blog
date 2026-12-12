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
