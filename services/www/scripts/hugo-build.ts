// Builds the site the way a deploy does, into a temp directory, for the unit
// tests in tests/unit. Every inherited HUGO* variable is dropped so a local
// .env.local or CI variable cannot change what is checked; each test passes
// the environment and params it means to test. public/ is never touched.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const site = join(import.meta.dirname, "..");

export interface BuildOptions {
  environment?: string;
  params?: Record<string, string>;
  /** Extra hugo flags, such as --contentDir for a fixture copy of content/. */
  flags?: string[];
}

export interface BuildResult {
  dir: string;
  status: number | null;
  output: string;
}

/** Runs `hugo --minify` (not --quiet: it hides errorf messages too); call cleanup(dir). */
export function buildSite({
  environment = "production",
  params = {},
  flags = [],
}: BuildOptions = {}): BuildResult {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("HUGO")),
  );
  for (const [key, value] of Object.entries(params))
    env[`HUGO_PARAMS_${key.toUpperCase()}`] = value;
  const dir = mkdtempSync(join(tmpdir(), "www-build-"));
  const result = spawnSync(
    "hugo",
    [
      "--minify",
      "--logLevel",
      "error",
      "--environment",
      environment,
      "--destination",
      dir,
      ...flags,
    ],
    { cwd: site, env, encoding: "utf8" },
  );
  if (result.error) throw result.error;
  return { dir, status: result.status, output: `${result.stdout}${result.stderr}` };
}

export function cleanup(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
