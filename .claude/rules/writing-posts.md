---
description: How posts are written and structured, and the components a reader-friendly post uses
globs: services/www/content/**, services/www/figures/**
---

# Writing posts

Read `docs/writing-posts.md` before drafting or restructuring a post. In short:

- One loud thing per section: heading and rule line (the skim layer), at most
  one example that stands out, then the payoff (`> [!gets]`).
- Comparisons show the bad example first, then the good one, with data that
  exaggerates the difference.
- A guess lives inside its example (`guess` shortcode), never before it.
- Nothing a reader does moves the page; expanding and collapsing animate.
- Figures come from the post's demo (`services/www/figures/<post>/`), readable
  on a phone; text diagrams are at most ~38 characters wide.
- No decorative hero images; the share image is the post's most telling figure.
- Components (`tldr`, `guess`, `widget`, `checklist`, diff blocks, rule headings
  `### 1. …`, part openers `## Part 1: …`) each have a Markdown and feed
  fallback; keep them working. No Markdown attributes: they would leak into the copies.
