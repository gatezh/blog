---
description: Hugo terminal theme conventions, Tailwind CSS, and layout structure
globs: services/www/**
---

# Hugo Theme

- Uses custom terminal theme in `services/www/themes/terminal/`
- Theme uses Tailwind CSS v4 via Hugo's `css.TailwindCSS` function
- Site-specific layouts in `services/www/layouts/` override theme (e.g., `contact.html`)
- **No inline `<script>`.** Scripts are TypeScript files under `assets/js/`
  (theme or site), built by the theme's `_partials/js.html` (`js.Build` +
  fingerprint, loaded with SRI). Pass Hugo values via `data-*` attributes and
  read them from `document.currentScript.dataset`. The CSP in the generated
  `_headers` allows no inline script. JSON-LD stays inline (it is data).
  Never `jsonify` or hand-quote such a value: it reaches the script with
  literal quotes. `services/www/scripts/assert-client-config.ts` (`bun run
  check`) builds with sentinels and fails on that; add a new attribute to its
  `CHECKS`.

## Layout structure (Hugo v0.146+)

Any directory under `layouts/` that is **not** underscore-prefixed is a routable
page path. Non-routable templates live in the reserved underscore directories.
There is no `_default/` directory any more.

| Kind | Template |
|---|---|
| Home | `layouts/home.html` |
| Single page | `layouts/page.html` |
| List / section | `layouts/list.html`, or `layouts/<section>/section.html` |
| Base template | `layouts/baseof.html` |
| Partials | `layouts/_partials/` |
| Shortcodes | `layouts/_shortcodes/` |
| Render hooks | `layouts/_markup/` |
| 404 | `layouts/404.html` |

`{{ partial "head.html" . }}` resolves from `_partials/` — partial names do not
carry the directory.

A bare `.html` file at the layouts root that is not one of the reserved names
above is a **layout identifier**, matched against `layout:` in front matter —
not a routable path. `layouts/about.html` and `layouts/contact.html` are that
case (`content/about/index.md` sets `layout: about`). The "non-underscore
directory = page path" rule applies to *directories*; do not "fix" these into
`layouts/about/page.html`.

## Theme features

- Theme switcher (light/dark/system, default system) in the footer: native
  radio inputs, text labels, no icons (`_partials/theme-toggle.html`). Colours
  are `light-dark()` tokens picked by `color-scheme` on `<html>`, so the
  system theme renders before any script; `theme-init.ts` (on load) and
  `theme-toggle.ts` (on change) add `light` or `dark` only for an explicit
  choice, never for "system".
- `bun run dev` serves Hugo from memory (`--renderToMemory`): a build or a
  test run writing `public/` must never change what the dev server serves.
- Footer (`_partials/footer.html`): the question with its contact link
  first, then a site map from `menu.footer` in `hugo.yaml` (top-level entries
  are columns named by what their links are, children the links; the `talks`
  column lists the talks page's entries; the header shows `menu.main` only),
  then the copyright and the theme switcher
- Terminal-inspired aesthetic with monospace typography
- Code highlighting uses Chroma CSS classes (`markup.highlight.noClasses:
  false`). Their colours are **generated** into
  `themes/terminal/assets/css/chroma.css` by `bun run chroma` (from
  `services/www`): GitHub light and dark merged into `light-dark()` pairs,
  each checked to 4.5:1 on the code background. Never edit it by hand;
  `css.html` appends it to `main.css` before Tailwind.
- Remark42 comments integration with theme synchronization
- JSON-LD structured data via `layouts/_partials/seo.html` (site-level override:
  Person + WebSite on homepage, Article on posts, WebPage on other pages)
- SEO meta tags in `themes/terminal/layouts/_partials/head.html`: author,
  keywords, Open Graph article metadata, Twitter card

## Build notes

- `hugo.yaml` sets `security.node.permissions.allowRead: [".", "../../node_modules"]`.
  Hugo v0.161+ runs Tailwind under `node --permission`, and this monorepo hoists
  `node_modules` to the repo root; without that entry the build fails with
  "Access to this API has been restricted".
- `security.exec.allow` replaces Hugo's default list, so it must keep
  `^tailwindcss$` (dropped from the defaults in 0.165) and `^git$`
  (`enableGitInfo`). A new external tool Hugo runs needs its own entry.
- Tailwind's classes come from `hugo_stats.json` (`buildStats`, `@source` in
  the theme's `main.css`), so `head.html` renders `css.html` inside
  `templates.Defer`: called directly, it would build the CSS before the
  stats are complete. Keep it deferred.
- Hugo templates are formatted by `gotmplfmt` (`bun run format:hugo`), not
  oxfmt — oxfmt would mangle Go template syntax and is configured to skip them.
