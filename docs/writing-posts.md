# Writing reader-friendly posts

A post can be valuable and still be hard to take in. These rules make the main
points visible at a glance and memorable afterwards. They came out of reworking
[Money on Screen](../services/www/content/posts/2026/12/money-on-screen/index.md),
the first post that uses every component below; read its source next to this
page.

Not every post needs every component. A short how-to stays plain. A post with
a list of rules, a long argument or numbers the reader should try for themselves
is the kind these are for.

## The rules

### 1. One loud thing per section

Every section has three layers, and only one of them shouts:

1. **The skim layer**: the heading and, for a rule, its one-line rule under it.
   Someone who reads only these gets the whole post.
2. **One example that stands out**: a figure, a guess, a diff or a widget. At
   most one per section. When a section has a highlight, a diff, a key point
   and a callout, nothing stands out, and the reader is told that everything
   is important.
3. **The payoff**: what the reader, or their user, gets. One sentence.

Everything else is plain text. If a second example feels necessary, the
section is probably two sections.

### 2. Bad example first, then good

Every comparison, in text and in figures, shows the problem first and the fix
second: proportional digits, then tabular; plain cents, then stepped back; a
bare "Overtime" column, then "OT +%". The reader has to see what goes wrong
before the fix means anything.

### 3. Data that exaggerates the difference

Pick example data that makes the difference impossible to miss. Comparing
proportional and tabular digits with 1,248.52 shows almost nothing; comparing
−$1,111.11 with −$888.88 does, because 1 is the narrowest digit and 8 among
the widest. Check the figure at phone size: if you have to point at the
difference, the data is wrong.

### 4. A guess goes inside the example, never before it

When the reader should guess an output, the question and the answer are one
element (the `guess` shortcode). A "What does this return?" box followed by
the example that shows the answer gives the answer away.

### 5. Nothing the reader does moves the page

No click, tick or toggle makes content below it jump:

- Expanding and collapsing animate their height (a grid row from `0fr` to
  `1fr`, or `::details-content` for `<details>`).
- Things that swap (a control's two labels, a hidden and a shown result) take
  the same space: labels of equal length in the mono font, or one grid cell.
- A toggle is a `<details>`, so Enter and Space work and its name is the text
  on screen.
- Anything that updates live (a widget's rows, a counter) has a fixed number of
  rows and a minimum width.
- Whatever a script adds later has its space reserved in the HTML.
- `prefers-reduced-motion` turns the animations off; the layout rules still
  hold.

### 6. Figures come from demos

Figures are screenshots of a small HTML demo kept next to the post's figures
(`services/www/figures/<post>/demo.html`, rendered by a `render.ts` beside it,
run with Bun on macOS; see Money on Screen's). They use
the blog's own look, with made-up names and figures. A figure is readable on a
phone: a wide comparison gets a phone version (`mobile=` on `cfimage` and
`video`) instead of shrinking. A redrawn figure keeps its filename: both
shortcodes put a hash of the file in its URL, so no cache, Cloudflare's image
transforms included, serves the old one. Never publish screenshots of a
client's or an employer's app.

### 7. Diagrams fit a phone

A text diagram is at most about 38 characters wide, or it scrolls sideways on
a phone. Wider than that, make it a figure.

### 8. No decorative hero images

A picture at the top that only decorates pushes the first sentence below the
fold. The post's share image is its most telling figure, set with `images:` in
the front matter. Generated share cards are a separate, later piece of work.

### 9. Proportional body text, per post

`body: proportional` in the front matter sets a post's running text in the
system sans-serif, which costs no download. Headings, code, figures and the
terminal chrome stay mono. Use it for long posts that are mostly prose; leave
it off for posts that are mostly commands.

## The components

Each component keeps working in the RSS feed, in the Markdown copy of the page
(`index.md`, for agents) and in `llms-full.txt`, where there is no CSS or
script.

| Component          | Markdown                                                                                                      | On the page                                                                                                                      | In the Markdown copy and feeds                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Rule heading       | `### 1. Store money as integers`                                                                              | The number hangs in the margin on wide screens (`render-heading.html`)                                                           | The heading as written                                |
| Rule line          | The first paragraph under a rule heading                                                                      | Bold, with a dashed rule under it                                                                                                | The paragraph as written                              |
| Part opener        | `## Part 1: Behind the screen`, then a paragraph                                                              | "Part 1" as a small kicker over the title, a heavy rule above                                                                    | The heading and paragraph as written                  |
| Rules up front     | `{{< tldr >}}` after the introduction                                                                         | The numbered rules as `tldr` output, linked; replaces the plain contents                                                         | A numbered list of links                              |
| What the user gets | `> [!gets] What the user gets`, then the sentence, starting lowercase                                         | A tick, the label run into the sentence, on a green tint                                                                         | The blockquote alert as written                       |
| Guess the outputs  | `{{< guess hl="3" >}}`, a fenced block with each result after a space and `//`, then a note, `{{< /guess >}}` | Results hidden under "?" until "Show the results"; the line `hl` highlights; the note slides open. CSS only                      | The code with its results, then the note              |
| Diff               | A fenced block with the language `diff`, in unified form: `-`, `+` or a space, then the code                  | Removed lines on red, added on green (`render-codeblock-diff.html`)                                                              | The fenced block                                      |
| Widget             | `{{< widget name="bill-split" fallback="images/bill-split.png" alt="…" caption="…" >}}`                       | A live example (`_partials/widgets/<name>.html` and `assets/js/widgets/<name>.ts`), rendered at its starting state on the server | The fallback figure, its caption and a link to try it |
| Checklist          | `{{< checklist >}}` around the closing numbered lists                                                         | Checkboxes, kept in this browser (localStorage), and "Copy as Markdown"                                                          | The lists as written                                  |
| Reading rail       | `toc: true` in the front matter                                                                               | The contents beside the text on screens 82rem and wider, the current section marked; a progress line on top                      | Nothing                                               |

Raw HTML stays off in Markdown (`unsafe: false`), so every component is a
shortcode or a render hook, and rule headings and part openers are read from
their text: no Markdown attributes, so nothing needs stripping from the copies.
They are read only on a post with a `tldr`, so another post's numbered steps
stay plain headings. A new widget is a partial
and a script; its partial renders the starting state on the server, so the page
reads correctly before the script runs, and its rows never change in number.
A widget keeps the rules of its post: when an input is wrong, a line held from
the start says what to type (`aria-describedby`), not a red border alone.
It shows once the reader leaves the field or presses Enter (`change`), and
clears as soon as the input is valid, so a half-typed amount is no error.

## Checklist before publishing

1. A reader who reads only the headings and rule lines gets the point.
2. Each section has at most one example that stands out.
3. Every comparison shows the bad version first.
4. Every figure is readable on a phone, and its data makes the difference
   obvious.
5. No guess is answered by the text next to it.
6. Clicking, ticking and typing in every component moves nothing below it
   (`tests/post-components.spec.ts` covers the shared components).
7. The Markdown copy (`/posts/<slug>/index.md`) reads well on its own.
