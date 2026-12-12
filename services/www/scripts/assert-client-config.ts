// Builds the site the way a deploy does (`hugo --minify`, production) with
// sentinel values for every build-time setting a browser script reads, then
// checks each one reaches the rendered HTML verbatim. A value templated into
// executable JS, piped through `jsonify` or hand-quoted is encoded twice: the
// browser then gets it with literal quotes, an API base turns into a path on
// the site's own origin, an analytics key is rejected, and nothing fails.
// Here every such value travels in a data-* attribute (no second escaping
// pass), and this check keeps it that way. Run by ci.yml's lint job, or:
//
//   bun services/www/scripts/assert-client-config.ts
//
// A setting that renders nowhere fails too: a check that finds nothing is
// blind, not green. The temp output is removed; public/ is never touched.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = fileURLToPath(new URL("..", import.meta.url));

// Shaped like the real values, and distinctive enough to find.
const SENTINEL = {
  apiUrl: "https://api.example.test",
  turnstileSiteKey: "0xAssertClientConfigSiteKey",
  posthogKey: "phc_AssertClientConfigTestKey",
  posthogApiHost: "https://ph.example.test",
  remark42Host: "https://comments.example.test",
  gaId: "G-ASSERTCLIENT",
};

// What each script reads, and where. `pages` limits the check to HTML files
// whose path matches; every match of the attribute there must equal `want`.
const CHECKS: { attr: string; want: string; reader: string; pages?: RegExp }[] = [
  { attr: "data-api-url", want: SENTINEL.apiUrl, reader: "js/contact.ts", pages: /^contact\// },
  {
    attr: "data-sitekey",
    want: SENTINEL.turnstileSiteKey,
    reader: "Turnstile api.js",
    pages: /^contact\//,
  },
  { attr: "data-posthog-key", want: SENTINEL.posthogKey, reader: "js/posthog.ts" },
  { attr: "data-api-host", want: SENTINEL.posthogApiHost, reader: "js/posthog.ts" },
  // comments.html trims a trailing slash, so the sentinel is given with one.
  { attr: "data-host", want: SENTINEL.remark42Host, reader: "js/comments.ts" },
  { attr: "data-ga-id", want: SENTINEL.gaId, reader: "js/analytics.ts" },
];

/** Attribute values as the browser reads them: quoted, single-quoted or bare, entities decoded. */
function attributeValues(html: string, attr: string): string[] {
  const re = new RegExp(`\\s${attr}=(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "g");
  return [...html.matchAll(re)].map((m) => decodeEntities(m[1] ?? m[2] ?? m[3]));
}

function decodeEntities(value: string): string {
  const named: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, ref: string) => {
    if (ref[0] !== "#") return named[ref.toLowerCase()] ?? entity;
    const hex = ref[1] === "x" || ref[1] === "X";
    return String.fromCodePoint(Number.parseInt(ref.slice(hex ? 2 : 1), hex ? 16 : 10));
  });
}

const out = mkdtempSync(join(tmpdir(), "assert-client-config-"));
const failures: string[] = [];
try {
  const build = spawnSync("hugo", ["--minify", "--quiet", "--destination", out], {
    cwd: SITE,
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...process.env,
      // GA renders in production only (head.html).
      HUGO_ENVIRONMENT: "production",
      HUGO_PARAMS_APIURL: SENTINEL.apiUrl,
      HUGO_PARAMS_TURNSTILESITEKEY: SENTINEL.turnstileSiteKey,
      HUGO_PARAMS_POSTHOGKEY: SENTINEL.posthogKey,
      HUGO_PARAMS_POSTHOGAPIHOST: SENTINEL.posthogApiHost,
      HUGO_PARAMS_REMARK42HOST: `${SENTINEL.remark42Host}/`,
      HUGO_SERVICES_GOOGLEANALYTICS_ID: SENTINEL.gaId,
    },
  });
  if (build.error) throw build.error;
  if (build.status !== 0) failures.push(`hugo --minify exited with ${build.status}`);

  const pages = readdirSync(out, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".html"))
    .map((path) => ({ path, html: readFileSync(join(out, path), "utf8") }));

  for (const { attr, want, reader, pages: only } of build.status === 0 ? CHECKS : []) {
    const found = pages
      .filter(({ path }) => !only || only.test(path))
      .flatMap(({ path, html }) => attributeValues(html, attr).map((got) => ({ path, got })));
    if (found.length === 0) {
      failures.push(
        `${attr} (read by ${reader}) is on no page${only ? ` matching ${only}` : ""}: ` +
          "the template no longer renders it, so this check is blind",
      );
    }
    // One line per wrong value, not per page: a partial on every page would
    // otherwise repeat the same failure dozens of times.
    const wrong = new Map<string, string[]>();
    for (const { path, got } of found.filter(({ got }) => got !== want)) {
      wrong.set(got, [...(wrong.get(got) ?? []), path]);
    }
    for (const [got, [first, ...rest]] of wrong) {
      const hint = got.includes(want)
        ? " (double-encoded, e.g. piped through jsonify or hand-quoted)"
        : "";
      const where = rest.length > 0 ? `${first} and ${rest.length} more` : first;
      failures.push(
        `${attr} on ${where}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}${hint}`,
      );
    }
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`Client config did not render verbatim:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`OK: ${CHECKS.map(({ attr }) => attr).join(", ")} render verbatim`);
