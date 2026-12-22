// _headers caches every file under an immutable path for a year, and no purge
// reaches a browser's copy: a file there without a content hash in its name
// would be pinned at its old version. This fails the build when one appears.
// Usage: bun scripts/check-immutable-assets.ts [output dir, default public]
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { headerValues, parseHeaders } from "./headers";

const out = process.argv[2] ?? "public";
// Hugo's default fingerprint is sha256 (64 hex), placed before the extension.
const HASHED = /\.[0-9a-f]{64,}\.[A-Za-z0-9]+$/;

const failures: string[] = [];
const dirs: string[] = [];
for (const rule of parseHeaders(readFileSync(join(out, "_headers"), "utf8"))) {
  if (!headerValues(rule, "cache-control").some((v) => v.includes("immutable"))) continue;
  const { path } = rule;
  const dir = path.match(/^\/([\w.-]+(?:\/[\w.-]+)*)\/\*$/)?.[1];
  if (dir) dirs.push(dir);
  else failures.push(`${path} is cached as immutable, but only a /<dir>/* rule can be checked`);
}
if (dirs.length === 0)
  failures.push("_headers has no immutable /<dir>/* rule, so this check sees nothing");

let files = 0;
for (const dir of dirs) {
  const root = join(out, dir);
  const entries = existsSync(root)
    ? readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    : [];
  if (entries.length === 0)
    failures.push(`/${dir}/ is empty or missing, but _headers caches /${dir}/* as immutable`);
  for (const entry of entries) {
    files++;
    if (!HASHED.test(entry.name)) {
      const file = relative(root, join(entry.parentPath, entry.name));
      failures.push(
        `/${dir}/${file} is not fingerprinted, but _headers caches /${dir}/* as immutable`,
      );
    }
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`check-immutable-assets: ${failure}`);
  process.exit(1);
}
console.log(
  `OK: every file under ${dirs.map((d) => `/${d}/`).join(", ")} is fingerprinted (${files} files)`,
);
