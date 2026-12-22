// _headers and _redirects are applied by Cloudflare's asset server, never by `hugo server`, so
// Playwright's chromium project cannot see them. Built here with the settings a deploy uses.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { headerValues, parseHeaders } from "../../scripts/headers";
import { buildSite, cleanup } from "../../scripts/hugo-build";

const CHECK = join(import.meta.dir, "../../scripts/check-immutable-assets.ts");
const params = { posthogKey: "phc_unit_test", posthogApiHost: "https://ph.example.test" };
const dirs: string[] = [];
let production = "";
let staging = "";

function build(environment: string): string {
  const result = buildSite({ environment, params });
  dirs.push(result.dir);
  if (result.status !== 0) throw new Error(`hugo exited ${result.status}\n${result.output}`);
  return result.dir;
}

const headers = (dir: string) => parseHeaders(readFileSync(join(dir, "_headers"), "utf8"));
const immutablePaths = (dir: string) =>
  headers(dir)
    .filter((rule) => headerValues(rule, "cache-control").some((v) => v.includes("immutable")))
    .map((rule) => rule.path);

function runCheck(dir: string) {
  const result = Bun.spawnSync([process.execPath, CHECK, dir], { stdout: "pipe", stderr: "pipe" });
  return { status: result.exitCode, output: `${result.stdout}${result.stderr}` };
}

beforeAll(() => {
  production = build("production");
  staging = build("staging");
}, 120_000);

afterAll(() => {
  for (const dir of dirs) cleanup(dir);
});

test("_headers has one /* rule, without Cache-Control, carrying the PostHog origin", () => {
  const all = headers(production).filter((rule) => rule.path === "/*");
  expect(all).toHaveLength(1);
  expect(headerValues(all[0], "cache-control")).toEqual([]);
  expect(headerValues(all[0], "content-security-policy")[0]).toContain("https://ph.example.test");
});

test("only fingerprinted directories are immutable, and staging leaves out unhashed CSS", () => {
  expect([...immutablePaths(production)].sort()).toEqual(["/brand/*", "/css/*", "/js/*"]);
  expect([...immutablePaths(staging)].sort()).toEqual(["/brand/*", "/js/*"]);
});

test("staging pages are noindex, production pages are not", () => {
  const noindex = (dir: string) =>
    headerValues(
      headers(dir).find((rule) => rule.path === "/*")!,
      "x-robots-tag",
    );
  expect(noindex(staging)).toEqual(["noindex"]);
  expect(noindex(production)).toEqual([]);
});

test("every file under an immutable path is fingerprinted in both builds", () => {
  for (const dir of [production, staging]) {
    const { status, output } = runCheck(dir);
    expect({ status, output }).toEqual({ status: 0, output: expect.stringContaining("OK:") });
  }
});

test("the check fails on an unhashed file and on a missing directory", () => {
  const fixture = mkdtempSync(join(tmpdir(), "www-unit-immutable-"));
  dirs.push(fixture);
  writeFileSync(
    join(fixture, "_headers"),
    "/js/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/css/*\n  Cache-Control: public, max-age=31536000, immutable\n",
  );
  mkdirSync(join(fixture, "js/nested"), { recursive: true });
  writeFileSync(join(fixture, "js/nested/unhashed.js"), "//");
  const { status, output } = runCheck(fixture);
  expect(status).toBe(1);
  expect(output).toContain("/js/nested/unhashed.js is not fingerprinted");
  expect(output).toContain("/css/ is empty or missing");
});

test("_redirects holds 301 lines, including the feed spellings", () => {
  const lines = readFileSync(join(production, "_redirects"), "utf8").trim().split("\n");
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) expect(line).toMatch(/^\S+ \S+ 301$/);
  expect(lines.some((line) => line.startsWith("/feed "))).toBe(true);
});
