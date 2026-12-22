# SEO & Index Coverage

Search-engine indexability for `gatezh.com`: the settings that live outside this
repo, the Search Console actions only a human can take, and a record of what is
already enforced in code so nobody re-fixes it.

Not required for a working deploy — see [deployment.md](./deployment.md) for
that. Everything here is about being _found_, not about the site functioning.

---

## 1. Cloudflare zone settings

Neither of these is visible from the repo, and neither can be set in code.

There are two independent URL-canonicalisation axes, and they use different
mechanisms — easy to conflate:

| Axis                                | Mechanism                                                    |
| ----------------------------------- | ------------------------------------------------------------ |
| `http://` → `https://` (**scheme**) | **Always Use HTTPS** toggle, SSL/TLS → Edge Certificates     |
| `www.` → apex (**hostname**)        | **Single Redirect rule**, Rules → Redirect Rules — no toggle |

> **The two axes are independent.** Always Use HTTPS rewrites the scheme only
> and leaves the hostname alone; collapsing `www` needs its own Redirect Rule.
>
> `www.gatezh.com` resolves and 301s to the apex, keeping the path and query
> ([#39](https://github.com/gatezh/blog/issues/39)):
>
> ```console
> $ curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' 'https://www.gatezh.com/about/?q=1'
> 301 https://gatezh.com/about/?q=1
> ```

Without the scheme redirect, a Workers custom domain answers on `http://` as
well as `https://`, so every page has a duplicate URL and Search Console files
them under "Alternate page with proper canonical tag".

- [x] **Always Use HTTPS** — already on (verified below). Set under SSL/TLS →
      Overview (the toggle is hidden if the encryption mode is `Off`) → Edge
      Certificates.

  ```console
  $ curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://gatezh.com/
  301 https://gatezh.com/
  ```

- [x] **HSTS** — on: 12 months, subdomains included, no preload
      ([#101](https://github.com/gatezh/blog/issues/101)). Same Edge Certificates page. Not an indexing signal on its own;
      it is the documented companion to the redirect above and stops browsers
      making the plain-http request at all on repeat visits.

  > Read the warning first. Once HSTS is live, browsers refuse plain http for
  > the whole max-age window. Do not enable it if you might move DNS off
  > Cloudflare, pause Cloudflare, or drop HTTPS on any subdomain within that
  > window. `Include subdomains` extends that to `comments.gatezh.com`. Leave
  > **Preload** off — the browser preload list is effectively a one-way door.

  A release warns on every run if the header is gone (`deploy-workers.yml`'s production checks):

  ```console
  $ curl -sI https://gatezh.com/ | grep -i strict-transport
  strict-transport-security: max-age=31536000; includeSubDomains
  ```

These are dashboard state, so they can drift silently. Re-check them whenever
index coverage looks wrong.

---

### AI crawlers: allowed

The site is built to be read by AI crawlers and agents — `robots.txt` allows
everyone, and `llms.txt`, `llms-full.txt` and a Markdown mirror of every page
exist for them — so the zone must not block them. Decided 2026-10-28.

| Bot setting (Security → Bots)                           | Value                                 |
| ------------------------------------------------------- | ------------------------------------- |
| Block AI bots (`ai_bots_protection`)                    | `disabled`                            |
| AI Labyrinth (`crawler_protection`)                     | `disabled`                            |
| Cloudflare-managed robots.txt (`is_robots_txt_managed`) | off — Hugo's robots.txt is the policy |

`robots.txt` (Hugo's `layouts/robots.txt`) says so explicitly with
[Content Signals](https://contentsignals.org/):
`Content-Signal: search=yes, ai-input=yes, ai-train=yes`. Training is allowed
on purpose: it is how a model comes to know who Serge is and what he does
without being asked, which is the point of a personal-brand site. Search and
AI-assistant access only help once someone is already asking.

Until that date `ai_bots_protection` was `block`, and ClaudeBot, GPTBot and the
rest got `403` while `robots.txt` invited them. Check or change it with `cf`:

```bash
cf bot-management get --zone gatezh.com
cf bot-management update --zone gatezh.com --ai-bots-protection disabled
```

The release's verify step requests the home page as several AI crawlers and fails
on anything but `200`, so a zone change that blocks them again shows up on the
next release.

## 2. Google Search Console

Only a human with property access can do these.

- [ ] **Submit the sitemap.** Search Console → Sitemaps → `https://gatezh.com/sitemap.xml`.
- [ ] **Request indexing for pages that matter.** URL Inspection → paste → Request
      Indexing. There is a small daily quota, so spend it on pages you would
      actually want ranking.
- [ ] **Confirm the property type.** A domain property crawls and reports every
      subdomain, `comments.gatezh.com` included. Any subdomain that resolves but
      should not be indexed needs an explicit signal.
- [ ] **Re-check coverage after a few weeks.** "Discovered — currently not
      indexed" drains gradually on a low-authority domain and is not a bug;
      `Last crawled: N/A` means Googlebot never fetched the URL at all, which no
      code change speeds up.

---

## 3. Already enforced — do not re-fix

Recorded so a future reader does not "discover" and undo any of it.

| Rule                                                      | Where                                                                        | Guarded by                 |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------- |
| Taxonomy/term listings are `noindex, follow`              | `themes/terminal/layouts/_partials/head.html`                                | `tests/e2e/seo.spec.ts`    |
| Indexable pages allow large image previews                | same (`max-image-preview:large`, which Discover needs)                       | `tests/e2e/seo.spec.ts`    |
| The 404 page is `noindex`                                 | same                                                                         | `tests/e2e/seo.spec.ts`    |
| Every page has a self-referencing canonical               | same                                                                         | `tests/e2e/seo.spec.ts`    |
| Taxonomy/term listings are excluded from the sitemap      | `hugo.yaml` → `cascade` (`sitemap.disable` on kinds taxonomy, term)          | `tests/e2e/seo.spec.ts`    |
| Every sitemap URL is reachable and indexable              | —                                                                            | `tests/e2e/seo.spec.ts`    |
| No `/page/1/` pagination alias stubs are emitted          | `hugo.yaml` → `pagination.disableAliases`                                    | `tests/e2e/seo.spec.ts`    |
| Internal page links all carry a trailing slash            | —                                                                            | `tests/e2e/seo.spec.ts`    |
| Legacy URLs 301 in one hop, with no meta-refresh stub     | `hugo.yaml` → `disableAliases` + `layouts/home._outputformat_redirects_.txt` | `tests/e2e/assets.spec.ts` |
| Every post links out to related posts                     | `hugo.yaml` → `related`                                                      | `tests/e2e/seo.spec.ts`    |
| `<lastmod>` tracks the last commit, not the authored date | `hugo.yaml` → `enableGitInfo`                                                | `tests/e2e/seo.spec.ts`    |
| …but `updated:` overrides it, frozen until bumped         | `hugo.yaml` → `frontmatter.lastmod`, theme `page.html`                       | `tests/e2e/seo.spec.ts`    |
| The deployed artifact is the build CI expects             | `<meta name="build-commit">`, `<meta name="build-id">`                       | `go-live` wait step        |
| Stale build output is never deployed                      | `--cleanDestinationDir`                                                      | —                          |
| Every page has a 1200 × 630 share image with alt text     | `_partials/share-image.html` (theme) + `params.images`                       | `tests/e2e/seo.spec.ts`    |
| `seoTitle:` changes `<title>` only, not og:title          | `themes/terminal/layouts/_partials/head.html`                                | `tests/e2e/seo.spec.ts`    |
| Article `image`: own image fitted to 16:9, 4:3, 1:1       | `_partials/share-image.html` + `share-image-fit.html` (theme)                | `tests/e2e/seo.spec.ts`    |
| Favicons, root `/favicon.ico` and `/apple-touch-icon*`    | `head.html` + `assets/brand/`, `static/favicon.ico`                          | both specs                 |
| Every top-level page is in both llms indexes              | `site.Home.RegularPages` in `layouts/llms*._outputformat_llmtext_.txt`       | `tests/e2e/agents.spec.ts` |

Six things that look redundant or incidental but are not:

- **Every file under `/js/`, `/brand/` and (in production) `/css/` must be
  fingerprinted.** `_headers` caches those paths as `immutable` for a year, so an
  unhashed file there would be pinned in browsers. `scripts/check-immutable-assets.ts`
  runs after `bun run build` (so in `check` and in both deploys) and fails the
  build on one; `tests/unit/static-files.test.ts` covers it in both environments.

- **`fetch-depth: 0` on every checkout that builds or serves the site** (the
  deploys' uploads, and `ci.yml`'s lint and browser-test jobs). `enableGitInfo`
  reads git history for each page's `<lastmod>`. On a shallow clone git reports
  the boundary commit as touching every file, so Hugo silently stamps one date
  on every page. `playwright.config.ts` also sets `captureGitInfo: { diff: false }`:
  on CI, Playwright before 1.63 fetches the PR base with `--depth=1` and makes
  a full clone shallow again. `tests/e2e/seo.spec.ts` fails when every `<lastmod>`
  is the same.
- **`--renderToMemory` on the Playwright web server.** `hugo server` otherwise
  writes into `./public`, and Hugo never prunes files the current build no longer
  produces, so tests asserting a URL is _gone_ would pass or fail on leftovers
  rather than on the config under test. This is not hypothetical: the `/page/1/`
  stubs appeared to survive `disableAliases` purely because six of them were
  leftovers from earlier builds.
- **Self-hosted fonts.** Keep JetBrains Mono under `/fonts/`. The site's CSP
  ([CSP.md](./CSP.md)) allows neither `fonts.googleapis.com` in `style-src` nor
  `fonts.gstatic.com` for font fetches, so a Google-hosted webfont is blocked
  on staging and production alike. Self-hosting also removes a render-blocking
  third-party stylesheet and two extra handshakes.
- **Two lines per alias in `/_redirects`.** `html_handling: auto-trailing-slash`
  answers the slash-less spelling of a path with its own 307 _before_ any
  redirect rule is consulted, so emitting only the canonical slash form turns
  every legacy URL into a 307 → 301 chain. Verified against
  `wrangler dev --local`; `tests/e2e/assets.spec.ts` asserts both spellings.
- **`disableAliases` and `pagination.disableAliases` are different settings.**
  Both are set and both are load-bearing. The top-level one stops Hugo writing a
  meta-refresh stub per `aliases:` entry — without it the stub is served `200` at
  the same URL and wins over the redirect rule, silently reinstating the meta
  refresh. The `pagination.` one stops the `/page/1/` stubs. A merge that
  collapses them breaks one or the other.

---

## 4. Reading a Search Console coverage export

The CSV export gives **counts and reasons, not URLs** — the URL list is only in
the web UI. Two things to establish before treating any of it as a bug:

1. **Which build was live during the reporting window.** The 2026-09-14 export
   covered 2026-06-16 → 2026-09-03, when production was still running the
   pre-phase-1 build: no canonical tags, no robots meta, taxonomy listings in the
   sitemap and `/404` answering `200`. Most of what it reported was already fixed
   in code and merely undeployed. `<meta name="build-commit">` on any page says
   which commit is actually live.
2. **Which bucket the reason falls into.** They are not equally actionable:

| Reason                               | Who decided       | Actionable in code?                                      |
| ------------------------------------ | ----------------- | -------------------------------------------------------- |
| `Page with redirect`                 | Googlebot fetched | Yes — it is reporting a redirect, which is often correct |
| `Crawled - currently not indexed`    | Googlebot fetched | Sometimes — thin or near-duplicate pages                 |
| `Discovered - currently not indexed` | Never fetched     | **No** — crawl budget and authority, not markup          |

`Discovered` is the one that looks alarming and responds to nothing. It drains
slowly on a low-authority domain; `Last crawled: N/A` in URL Inspection confirms
Googlebot never fetched the URL at all.

Known-good entries that will keep appearing under `Page with redirect`, because
they are the redirects this repo deliberately serves: the seven dated
`/posts/YYYY/MM/DD/<slug>` paths, the four Jekyll-era `/<slug>.html` paths, and
`/portfolio/`. All 301 to a canonical page.

Out of the nav on purpose: `/ever-learning/` (linked from `/about/`, in the
sitemap, llms.txt and the home feed) and `/early-projects/`, a deliberate
orphan: indexable, in the sitemap, linked from nowhere — the 2017 portfolio. A page reachable only from the sitemap is the usual
recipe for `Discovered - currently not indexed`, so if it lands there, that is
the cause and it is a known trade-off rather than a defect. Linking it from
`/about/` would be the fix if it ever matters.

---

## 5. The old site is still live at `gatezh.github.io`

**Resolved 2026-11-08:** the old site now redirects every URL to `gatezh.com`
(first item in the checklist below). The rest of this section is the original
finding.

`gatezh/gatezh.github.io` — the Jekyll site this blog replaced — still has
GitHub Pages enabled and `status: built`. Eight URLs are live and crawlable,
and four of them are the same posts `gatezh.com` publishes:

| Live on `gatezh.github.io`                              | Its `<link rel=canonical>`  | Status                       |
| ------------------------------------------------------- | --------------------------- | ---------------------------- |
| `/`                                                     | `https://gatezh.com/`       | resolves — consolidates fine |
| `/about/`                                               | `https://gatezh.com/about/` | resolves — consolidates fine |
| `/how-to-host-angular-application-on-github-pages.html` | `…/<slug>.html`             | **see below**                |
| `/getting-started-with-jekyll.html`                     | `…/<slug>.html`             | **see below**                |
| `/host-your-personal-blog-on-github-pages.html`         | `…/<slug>.html`             | **see below**                |
| `/using-anki-to-study-programming.html`                 | `…/<slug>.html`             | **see below**                |
| `/portfolio/`                                           | **none**                    | standalone duplicate         |
| `/feed.xml`                                             | none                        | duplicate feed               |

The four post canonicals point at `https://gatezh.com/<slug>.html`, and until
the `_redirects` work those URLs **404**. A canonical pointing at a 404 is
ignored, so Google saw four live duplicates competing with the canonical posts
rather than four pages deferring to them. That is a plausible contributor to
the "Crawled - currently not indexed" bucket, and it is invisible from inside
this repo.

Serving a 301 at `/<slug>.html` fixes it as a side effect: the canonicals now
resolve, and the duplicates consolidate. `/portfolio/` carries no canonical at
all, so it stays a standalone duplicate of `/early-projects/` regardless.

The `url: "https://gatezh.com"` in that repo's `_config.yml` is what generates
those canonicals. That file also still carries a Universal Analytics property
id, which is worth retiring along with the site — a shared analytics id is a
standard way to correlate separately-hosted sites back to one owner, so it is
deliberately not repeated here.

- [x] **Replace the old site with redirect pages.** Live since 2026-11-08,
      chosen over disabling Pages so links to it keep working.
      `gatezh/gatezh.github.io` now serves one page per URL above, each with a
      canonical and a 0-second meta refresh to the final `gatezh.com` address
      (Google treats that as a permanent redirect), including `/portfolio/` →
      `/early-projects/`. `feed.xml` is a single "moved" item, `404.html`
      links home, and the old analytics ids went with the templates. Expect
      the duplicates to drop out of Search Console's reports over the
      following weeks. Nothing was lost in the migration: the only unmigrated
      post is `published: false`, a draft index page.
- [ ] **Separately**, `angular2-reddit`, `ng-shop`, `inventory-app` and
      `Auction-app` also serve live Pages demos, with their repo `homepage`
      field still pointing at dead `http://gatezh.com/<project>` URLs. Those
      are real project demos rather than duplicates, so they are cleanup, not
      an indexing problem.

## 6. Roadmap

Open items, highest value first. Each is a gap against the other sites on this
stack, or a decision only the owner can make.

- [x] **Favicon.** Done. `assets/brand/favicon.svg` (an outlined "G." mark
      in the dark theme colours) plus 32 px and 192 px PNGs and a 180 px
      `apple-touch-icon` rendered from it, all fingerprinted under `/brand/`,
      and a real `/favicon.ico` (16, 32 and 48 px) in `static/`. The 192 px
      PNG is for Google Search, which reads no SVG favicons and recommends
      more than 48 px. `head.html` also publishes the touch icon at
      `/apple-touch-icon.png` and `/apple-touch-icon-precomposed.png`, which
      iOS and link-saving apps request by convention without reading the
      head: on 2026-11-11 those two paths drew about 2,300 404s.
- [x] **`og:image`.** Done. `params.images` is `[brand/share.png]`, a
      1200 × 630 PNG rendered from `brand/share-image.html` by
      `bun run brand`, emitted with `og:image:width`, `og:image:height` and
      `og:image:alt`. A page overrides it with `images:` / `imageAlt:` front
      matter, and only such a page's own image becomes its Article `image`:
      Google requires that image to represent the article, which the
      site-wide card does not.
- [ ] **Post-deploy redirect check.** Assert in the verify step that one known
      legacy URL (e.g. a `.html` path) answers `301`. Today only
      `tests/e2e/assets.spec.ts` covers `_redirects`, locally.
- [x] **Sitemap `lastmod` tripwire.** Done. `tests/e2e/seo.spec.ts` checks that
      every `<loc>` has a parseable `<lastmod>` and that more than one
      distinct value exists: a shallow CI checkout collapses them to one date.

Checked and dropped:

- **FAQ structured data:** Google no longer shows the FAQ rich result.
- **`llms.txt` for ranking:** Google says it does not affect Search; it stays
  for agents, not for rank.
- **IndexNow, verification meta tags, hreflang, a web manifest:** no gain for
  a single-language personal site already verified in Search Console.
