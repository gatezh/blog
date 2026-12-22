import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

/**
 * What Cloudflare's asset server does with a real build, exercised against
 * `wrangler dev --local` serving ./public with no Worker code: the generated
 * _headers (security headers, CSP, X-Robots-Tag) and _redirects, and the 404
 * status from `not_found_handling`. None of this is reachable from
 * `hugo server`.
 *
 * The build is a production one, so these also pin that production HTML is
 * NOT noindex. Staging's X-Robots-Tag is checked by its deploy's verify job.
 */

/** A post with comments, so the Remark42 embed is on the page. */
const POST = "/posts/docker-desktop-disk-full-macos/";

/** The placeholder reverse proxy from playwright.config.ts. */
const POSTHOG_PROXY = "https://proxy.example.test";

// page-width.spec.ts sweeps the hugo server build, which has no Turnstile widget, so the
// widget's narrow case is here; it needs a classic scrollbar on screen, as there.
test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    ignoreDefaultArgs: ["--hide-scrollbars"],
  },
});

/** Records every violation of the page's own policy, from the first byte. */
async function trackCspViolations(page: Page): Promise<() => Promise<string[]>> {
  // addInitScript runs through the DevTools protocol, outside the page's CSP,
  // and before any of the page's own scripts. A request the policy blocks is
  // reported here and never issued, so page.route never sees it: a stub cannot
  // hide a violation, and a request that reaches a stub was allowed.
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.defineProperty(window, "__cspViolations", { value: seen });
    document.addEventListener("securitypolicyviolation", (event) => {
      seen.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations);
}

/** Answers a third party with an empty script, so no test reaches it. */
async function stub(page: Page, pattern: string): Promise<string[]> {
  const hits: string[] = [];
  await page.route(pattern, (route) => {
    hits.push(route.request().url());
    return route.fulfill({ contentType: "application/javascript", body: "" });
  });
  return hits;
}

/** The build carries a placeholder PostHog token; never send it out. Returns
 *  the hits on the proxy and on PostHog's own hosts. */
async function stubPostHog(page: Page): Promise<{ proxy: string[]; direct: string[] }> {
  return {
    proxy: await stub(page, `${POSTHOG_PROXY}/**`),
    direct: await stub(page, "https://*.posthog.com/**"),
  };
}

/** The build is a production one with the real GA ID: keep gtag.js and every
 *  collection hit off the network, so no test sends page views to the
 *  production property. */
async function stubGoogleAnalytics(page: Page): Promise<void> {
  await stub(page, "https://*.googletagmanager.com/**");
  await page.route("**/g/collect**", (route) => route.fulfill({ status: 204 }));
}

test.describe("error pages", () => {
  // /404 itself answers 200 (it is the asset 404.html). That page carries
  // robots noindex, which tests/e2e/seo.spec.ts pins.
  test("an unknown path returns a real 404", async ({ request }) => {
    expect((await request.get("/no-such-page/")).status()).toBe(404);
  });
});

test.describe("agent text is crawlable but not indexable", () => {
  for (const path of [
    "/llms.txt",
    "/llms-full.txt",
    "/index.md",
    "/about/index.md",
    `${POST}index.md`,
  ]) {
    test(`${path} carries X-Robots-Tag: noindex`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      expect(res.headers()["x-robots-tag"]).toBe("noindex");
    });
  }

  test("HTML pages are not marked noindex in production", async ({ request }) => {
    for (const path of ["/", "/about/", POST]) {
      expect((await request.get(path)).headers()["x-robots-tag"]).toBeUndefined();
    }
  });
});

test.describe("security headers", () => {
  const cspOf = async (request: APIRequestContext, path: string) =>
    (await request.get(path)).headers()["content-security-policy"] ?? "";

  const directive = (csp: string, name: string) =>
    csp
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith(`${name} `)) ?? "";

  test("HTML carries an allowlist CSP", async ({ request }) => {
    const csp = await cspOf(request, "/");
    for (const expected of [
      "default-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ]) {
      expect(csp).toContain(expected);
    }

    // Every script is a file, so script-src must never need these back.
    // Compared as whole source tokens, so a trailing `https:` is caught too.
    const sources = directive(csp, "script-src").split(/\s+/).slice(1);
    expect(sources).toContain("'self'");
    for (const banned of ["'unsafe-inline'", "'unsafe-eval'", "'strict-dynamic'", "https:"]) {
      expect(sources).not.toContain(banned);
    }
    expect(sources.filter((s) => s.startsWith("'nonce-"))).toEqual([]);
  });

  test("the CSP grants PostHog the directives PostHog documents", async ({ request }) => {
    // https://posthog.com/docs/advanced/content-security-policy — the build
    // carries a placeholder token and proxy (playwright.config.ts). With a
    // reverse proxy, PostHog's own hosts are permitted "rather than" it, not
    // beside it: the browser tests below show nothing reaches them.
    const csp = await cspOf(request, "/");
    for (const name of ["script-src", "connect-src"]) {
      expect(directive(csp, name)).toContain(POSTHOG_PROXY);
      expect(directive(csp, name)).not.toContain("posthog.com");
    }
    expect(directive(csp, "worker-src")).toBe("worker-src 'self' blob: data:");
  });

  test("the CSP allows the Web Analytics beacon the zone injects", async ({ request }) => {
    // Nothing in the build loads it, so no page test can catch it being
    // blocked: Cloudflare adds the script at the edge, wrangler dev does not.
    // The automatic setup reports to the site's own /cdn-cgi/rum, so
    // connect-src needs nothing beyond 'self'; cloudflareinsights.com is for
    // the manually embedded snippet only.
    // https://developers.cloudflare.com/web-analytics/faq/
    const csp = await cspOf(request, "/");
    expect(directive(csp, "script-src")).toContain("https://static.cloudflareinsights.com");
    expect(directive(csp, "connect-src")).not.toContain("cloudflareinsights.com");
  });

  test("CSP violations are reported to PostHog", async ({ request }) => {
    // https://posthog.com/docs/csp-tracking — through the proxy, with the
    // placeholder token from playwright.config.ts.
    const endpoint = `${POSTHOG_PROXY}/report/?token=phc_playwright_placeholder`;
    const res = await request.get("/");
    const csp = res.headers()["content-security-policy"] ?? "";
    expect(directive(csp, "report-uri")).toBe(`report-uri ${endpoint}`);
    expect(directive(csp, "report-to")).toBe("report-to posthog");
    expect(res.headers()["reporting-endpoints"]).toBe(`posthog="${endpoint}"`);
  });

  test("the form's post reaches the api through the site Worker", async ({ page }) => {
    // Unstubbed: the binding hands the post to the real api (playwright.config.ts),
    // which has no Resend key, so its own 503 comes back. A 405 or the site's
    // 404 page here means run_worker_first or the binding is wrong.
    await stubGoogleAnalytics(page);
    await stubPostHog(page);
    const sent: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/api/contact") sent.push(`${r.method()} ${r.url()}`);
    });
    await page.goto("/contact/");
    const token = page.locator('#contact-form input[name="cf-turnstile-response"]');
    await expect(token).toHaveValue(/.+/, { timeout: 30_000 });
    await page.locator("#contact-name").fill("Ada");
    await page.locator("#contact-email").fill("ada@example.com");
    await page.locator("#contact-message").fill("Hello");
    await page.locator('#contact-form [type="submit"]').click();

    await expect(page.locator("#contact-status")).toHaveText(
      "Contact form is not configured on this deployment.",
    );
    // One POST to the page's own origin, so the browser needs no CORS preflight.
    expect(sent).toEqual([`POST ${new URL("/api/contact", page.url()).href}`]);
  });

  test("HTML carries no inline executable script", async ({ request }) => {
    for (const path of ["/", "/contact/", POST]) {
      const tags = (await (await request.get(path)).text()).match(/<script\b[^>]*>/g) ?? [];
      // JSON-LD is data, not script, and is not governed by script-src.
      // `\ssrc=` so a data-src attribute does not count as a source.
      const inline = tags.filter((t) => !/\ssrc=/.test(t) && !/application\/ld\+json/.test(t));
      expect(inline, `${path} has inline scripts`).toEqual([]);
    }
  });

  test("baseline headers are on every response", async ({ request }) => {
    const html = await (await request.get("/")).text();
    const css = /\/css\/[A-Za-z0-9._-]+\.css/.exec(html)?.[0];
    expect(css, "no hashed stylesheet found in the homepage").toBeTruthy();

    for (const path of ["/", "/llms.txt", css as string, "/no-such-page/"]) {
      const headers = (await request.get(path)).headers();
      expect(headers["x-content-type-options"], path).toBe("nosniff");
      expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
      expect(headers["x-frame-options"], path).toBe("DENY");
      expect(headers["content-security-policy"], path).toBeTruthy();
    }
  });

  test("fingerprinted assets are cached as immutable", async ({ request }) => {
    const html = await (await request.get("/")).text();
    for (const pattern of [
      /\/css\/[A-Za-z0-9._-]+\.css/,
      /\/js\/[A-Za-z0-9._-]+\.js/,
      /\/brand\/favicon\.[a-f0-9]+\.svg/,
      /\/brand\/portrait-\d+\.[a-f0-9]+\.webp/,
    ]) {
      const href = pattern.exec(html)?.[0];
      expect(href, `no ${pattern} asset on the homepage`).toBeTruthy();
      const cacheControl = (await request.get(href as string)).headers()["cache-control"];
      expect(cacheControl, href).toContain("immutable");
      expect(cacheControl, href).toContain("max-age=31536000");
    }
    // The HTML itself must keep revalidating, or a deploy would go unseen.
    expect((await request.get("/")).headers()["cache-control"] ?? "").not.toContain("immutable");
  });

  test("/favicon.ico is served from the root", async ({ request }) => {
    // Browsers and crawlers request this exact path without reading any markup.
    const res = await request.get("/favicon.ico");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/icon/);
    // Not fingerprinted, so it must keep revalidating like the HTML.
    expect(res.headers()["cache-control"] ?? "").not.toContain("immutable");
  });

  // iOS and apps that save a link (HN readers among them) request these by
  // convention, whatever the head links; without them every such visit 404s.
  for (const path of ["/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"]) {
    test(`${path} is served from the root`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(200);
      expect(res.headers()["content-type"]).toContain("image/png");
      expect(res.headers()["cache-control"] ?? "").not.toContain("immutable");
    });
  }

  // The policy is only useful if the site still works under it. This proves
  // the first hop: every tag the HTML loads, and what the vendor snippets
  // request directly, is allowed. Third parties are stubbed, so requests a
  // real vendor script would make later (GA's beacons, PostHog's recorder)
  // are not exercised here; GA's fallback beacon has its own test below.
  for (const path of ["/", "/contact/", POST]) {
    test(`${path} raises no CSP violations`, async ({ page }) => {
      const violations = await trackCspViolations(page);
      await stubPostHog(page);
      await stubGoogleAnalytics(page);
      await page.goto(path);
      await page.waitForLoadState("load");

      expect(await violations()).toEqual([]);
    });
  }
});

/**
 * The vendor snippets carry nothing CSP-specific: Turnstile's api.js is
 * Cloudflare's documented explicit rendering, and PostHog's loader is copied
 * verbatim into js/posthog.ts. These tests are the evidence that this holds: a
 * real browser runs each one under the policy the generated _headers enforce,
 * and any violation of that policy fails the test.
 */
test.describe("vendor snippets run unmodified under the enforced CSP", () => {
  test("PostHog's snippet loads its SDK through the proxy with nothing blocked", async ({
    page,
  }) => {
    const violations = await trackCspViolations(page);
    await stubGoogleAnalytics(page);
    const posthog = await stubPostHog(page);

    await page.goto("/");

    // The snippet injects array.js. A policy that blocked it would stop the
    // request from ever being made, so reaching the stub is the proof.
    await expect
      .poll(() => posthog.proxy.some((url) => url === `${POSTHOG_PROXY}/static/array.js`))
      .toBe(true);
    expect(posthog.direct).toEqual([]);
    expect(await violations()).toEqual([]);
  });

  test("Turnstile renders, issues a token, and resets with nothing blocked", async ({ page }) => {
    const violations = await trackCspViolations(page);
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await stubGoogleAnalytics(page);
    await stubPostHog(page);
    // Fail the submission deterministically, which drives the handler into
    // turnstile.reset("#contact-turnstile").
    await page.route("**/api/contact", (route) => route.abort());
    // Every layout shift from first paint: the widget loading into its box
    // and the error appearing must move nothing.
    await page.addInitScript(() => {
      const w = window as unknown as { __shifts: number[] };
      w.__shifts = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          w.__shifts.push((entry as unknown as { value: number }).value);
      }).observe({ type: "layout-shift", buffered: true });
    });
    const shifts = () =>
      page.evaluate(() => (window as unknown as { __shifts: number[] }).__shifts);

    // The anchor puts the form in the viewport, where a shift counts.
    await page.goto("/contact/#contact-form");

    // Cloudflare's always-pass test key resolves without interaction, and the
    // token lands in the hidden input Turnstile adds inside the <form>.
    const token = page.locator('#contact-form input[name="cf-turnstile-response"]');
    await expect(token).toHaveValue(/.+/, { timeout: 30_000 });
    // The flexible widget fills the reserved box exactly.
    expect((await page.locator("#contact-turnstile").boundingBox())?.height).toBe(65);

    await page.locator("#contact-name").fill("Ada");
    await page.locator("#contact-email").fill("ada@example.com");
    await page.locator("#contact-message").fill("Hello");
    await page.locator('#contact-form [type="submit"]').click();

    await expect(page.locator("#contact-status")).toContainText("Network error");
    // Reset by container selector was accepted, and the widget re-issued a token.
    await expect(token).toHaveValue(/.+/, { timeout: 30_000 });
    // Includes shifts right after the click, which CLS itself would excuse.
    expect(await shifts()).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(await violations()).toEqual([]);
  });

  test("a column under 300 px gets the compact widget, which fits and moves nothing", async ({
    page,
  }) => {
    await stubGoogleAnalytics(page);
    await stubPostHog(page);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/contact/#contact-form");
    const submitTop = () =>
      page.locator("#contact-submit").evaluate((el) => el.getBoundingClientRect().top + scrollY);
    const before = await submitTop();
    const token = page.locator('#contact-form input[name="cf-turnstile-response"]');
    await expect(token).toHaveValue(/.+/, { timeout: 30_000 });
    const root = await page.evaluate(() => {
      const r = document.documentElement;
      return { overflow: r.scrollWidth - r.clientWidth, scrollbar: innerWidth - r.clientWidth };
    });
    expect(root.scrollbar).toBeGreaterThan(0);
    expect(root.overflow).toBe(0);
    await expect(page.locator("#contact-turnstile")).toHaveAttribute("data-size", "compact");
    expect((await page.locator("#contact-turnstile").boundingBox())?.height).toBe(140);
    expect(await submitTop()).toBe(before);
    // A wider window (a phone turned sideways) keeps the box the rendered widget's height.
    await page.setViewportSize({ width: 800, height: 800 });
    await expect(page.locator("#contact-turnstile")).toHaveCSS("height", "140px");
  });

  test("contact outcomes reach PostHog, and nothing the visitor typed does", async ({ page }) => {
    await stubGoogleAnalytics(page);
    await stubPostHog(page);
    // The stubbed array.js never loads the SDK, so the snippet's queue
    // (window.posthog) keeps every call the page made.
    const captured = () =>
      page.evaluate(() => JSON.stringify((window as unknown as { posthog: unknown[] }).posthog));
    let answer: { status: number; body: object } = { status: 500, body: { error: "boom" } };
    await page.route("**/api/contact", (route) =>
      route.fulfill({ status: answer.status, json: answer.body }),
    );

    await page.goto("/contact/");
    const token = page.locator('#contact-form input[name="cf-turnstile-response"]');
    await expect(token).toHaveValue(/.+/, { timeout: 30_000 });
    await page.locator("#contact-name").fill("Ada");
    await page.locator("#contact-email").fill("ada@example.com");
    await page.locator("#contact-message").fill("Hello there");
    const submit = page.locator('#contact-form [type="submit"]');

    await submit.click();
    await expect
      .poll(captured)
      .toContain('"contact_form_failed",{"reason":"rejected","status":500}');

    answer = { status: 200, body: { success: true } };
    await expect(token).toHaveValue(/.+/, { timeout: 30_000 });
    await submit.click();
    await expect.poll(captured).toContain('"contact_form_submitted"');

    for (const typed of ["Ada", "ada@example.com", "Hello there"]) {
      expect(await captured()).not.toContain(typed);
    }
  });

  test("gtag's fallback beacon is allowed when its primary hit fails", async ({ page }) => {
    // The one test that runs the real gtag.js, because the path it covers only
    // exists inside it: when the hit to *.google-analytics.com fails (a filter
    // list, a flaky network), gtag retries at www.google.com/g/collect. Every
    // hit is still kept off the network: the primary is aborted and the
    // fallback answered here, so nothing reaches the production property.
    const violations = await trackCspViolations(page);
    await stubPostHog(page);
    await page.route("https://*.googletagmanager.com/**", (route) =>
      new URL(route.request().url()).pathname === "/gtag/js"
        ? route.continue()
        : route.fulfill({ status: 204 }),
    );
    await page.route("https://*.google-analytics.com/**", (route) => route.abort());
    const fallback: string[] = [];
    await page.route("https://*.google.com/**", (route) => {
      fallback.push(route.request().url());
      return route.fulfill({ status: 204 });
    });

    await page.goto("/");

    // A policy without *.google.com blocks the retry before it reaches the
    // network: it never arrives here, and a connect-src violation fires
    // instead. Wait for whichever comes first, then require the allowed one.
    const retried = () => fallback.some((url) => new URL(url).pathname === "/g/collect");
    await expect
      .poll(async () => retried() || (await violations()).length > 0, { timeout: 20_000 })
      .toBe(true);
    expect(await violations()).toEqual([]);
    expect(retried(), "gtag never retried at www.google.com/g/collect").toBe(true);
  });
});

test.describe("request path handling", () => {
  test("a scheme-relative path does not leave the origin", async ({ request }, info) => {
    // The URL is spelled out in full: a relative "//evil.example/..." would be
    // resolved against baseURL by the request context and actually leave the
    // origin, testing nothing about the asset router.
    const base = info.project.use.baseURL as string;
    const res = await request.get(`${base}//evil.example/about/`, { maxRedirects: 0 });
    expect(res.status(), "//host/ paths must not serve page content").not.toBe(200);

    // auto-trailing-slash answers with a redirect; it must stay on this site.
    const location = res.headers().location;
    if (location) expect(location).not.toMatch(/^(https?:)?\/\//);
  });

  test("dot segments do not escape the site", async ({ request }) => {
    for (const path of ["/../../etc/passwd", "/about/..%2f..%2fetc%2fpasswd"]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect([301, 307, 308, 404]).toContain(res.status());
    }
  });

  test("non-GET methods are rejected", async ({ request }) => {
    for (const method of ["post", "put", "delete"] as const) {
      const res = await request[method]("/about/");
      expect(res.status()).toBe(405);
    }
  });
});

/**
 * Legacy URLs are served a single 301 from the generated /_redirects table,
 * rather than the meta-refresh stub Hugo writes for an `aliases:` entry.
 *
 * The pairs are spelled out rather than parsed out of public/_redirects on
 * purpose. Deriving the fixture from the generated artefact is precisely how
 * four published posts disappeared unnoticed in f683a0f: tests/e2e/seo.spec.ts swept
 * whatever the sitemap advertised, so when the sitemap shrank the sweep shrank
 * with it and stayed green. A list that cannot shrink by itself is the point.
 */
const CANONICAL = {
  angular: "/posts/how-to-host-angular-application-on-github-pages/",
  jekyll: "/posts/getting-started-with-jekyll/",
  blog: "/posts/host-your-personal-blog-on-github-pages/",
  anki: "/posts/using-anki-to-study-programming/",
  graphql: "/posts/graphql-schema-use-it-in-a-sentence/",
  www: "/posts/how-to-redirect-www-to-root-domain-on-cloudflare-pages/",
  remark42: "/posts/add-remark42-comments-to-hugo-website/",
} as const;

/** Dated Hugo-era paths. Both spellings, because auto-trailing-slash would
 *  otherwise answer the slash-less one with a 307 of its own first. */
const DATED: Array<[string, string]> = [
  ["/posts/2017/03/31/how-to-host-angular-application-on-github-pages", CANONICAL.angular],
  ["/posts/2017/04/04/getting-started-with-jekyll", CANONICAL.jekyll],
  ["/posts/2017/04/04/host-your-personal-blog-on-github-pages", CANONICAL.blog],
  ["/posts/2017/07/16/using-anki-to-study-programming", CANONICAL.anki],
  ["/posts/2020/06/22/graphql-schema-use-it-in-a-sentence", CANONICAL.graphql],
  ["/posts/2024/06/15/posts/fixing-www-issue-for-cloudflare-pages-website", CANONICAL.www],
  ["/posts/2024/06/22/add-remark42-comments-to-hugo-website", CANONICAL.remark42],
];

/** Jekyll-era URLs. Archived 200 in the Wayback CDX index for 2017-2019, so
 *  these were real published URLs and not a guess from the dead `permalink:`
 *  front matter they were recovered from. */
const DOT_HTML: Array<[string, string]> = [
  ["/how-to-host-angular-application-on-github-pages.html", CANONICAL.angular],
  ["/getting-started-with-jekyll.html", CANONICAL.jekyll],
  ["/host-your-personal-blog-on-github-pages.html", CANONICAL.blog],
  ["/using-anki-to-study-programming.html", CANONICAL.anki],
];

/** The 2017 portfolio, restored at /early-projects/. Also archived 200 in the
 *  CDX index. It reaches the redirect table the same way every other entry
 *  does — an `aliases:` value on the page — with no special-casing anywhere. */
const PAGES: Array<[string, string]> = [["/portfolio", "/early-projects/"]];

test.describe("legacy URLs redirect in one hop", () => {
  const directoryStyle = [...DATED, ...PAGES];
  const cases: Array<[string, string]> = [
    ...directoryStyle,
    ...directoryStyle.map(([from, to]): [string, string] => [`${from}/`, to]),
    ...DOT_HTML,
  ];

  for (const [from, to] of cases) {
    test(`${from} -> ${to}`, async ({ request }, info) => {
      const res = await request.get(from, { maxRedirects: 0 });

      expect(
        res.status(),
        "a 307 here means the rule was missed and only the slash form is covered",
      ).toBe(301);
      // Cloudflare echoes the target as written in _redirects, which is a
      // site-relative path — resolve before comparing rather than assuming a
      // shape, so the assertion holds whichever form the edge returns.
      const location = new URL(res.headers().location, info.project.use.baseURL as string);
      expect(location.pathname).toBe(to);
    });
  }

  test("destinations are pages, not further redirects", async ({ request }) => {
    for (const to of [...Object.values(CANONICAL), ...PAGES.map(([, to]) => to)]) {
      const res = await request.get(to, { maxRedirects: 0 });
      expect(res.status(), `${to} must terminate the redirect chain`).toBe(200);
    }
  });

  test("no meta-refresh alias stub survives", async ({ request }) => {
    // disableAliases stops Hugo writing these. If it is ever removed, the stub
    // is served 200 at the same URL and silently wins over the redirect rule —
    // the failure this whole feature exists to prevent, and one that a status
    // check alone would not catch.
    for (const [from] of directoryStyle) {
      const res = await request.get(`${from}/`, { maxRedirects: 0 });
      expect(res.status()).toBe(301);
      expect(await res.text()).not.toContain("http-equiv");
    }
  });

  for (const from of ["/feed", "/feed/", "/rss", "/rss/", "/feed.xml", "/rss.xml", "/atom.xml"]) {
    test(`guessed feed URL ${from} -> /index.xml`, async ({ request }, info) => {
      const res = await request.get(from, { maxRedirects: 0 });
      expect(res.status()).toBe(301);
      const location = new URL(res.headers().location, info.project.use.baseURL as string);
      expect(location.pathname).toBe("/index.xml");
    });
  }

  test("the renamed Touch ID image keeps its old URLs", async ({ request }) => {
    const dir = "/posts/macos-secure-enclave-ssh-keys/images/";
    for (const old of ["Touch%20ID%20prompt.png", "Touch%2520ID%2520prompt.png"]) {
      const res = await request.get(`${dir}${old}`, { maxRedirects: 0 });
      expect(res.status(), old).toBe(301);
      expect(new URL(res.headers().location, "http://x").pathname, old).toBe(
        `${dir}touch-id-prompt.png`,
      );
    }
    expect((await request.get(`${dir}touch-id-prompt.png`)).status()).toBe(200);
  });

  test("the redirect table itself is not served", async ({ request }) => {
    expect((await request.get("/_redirects")).status()).toBe(404);
  });
});
