// Runs go-live.sh against stubbed `bunx` (wrangler), `curl` and `sleep`, with
// the environment and URL each caller passes deploy-workers.yml read from its
// YAML. The stubbed Cloudflare applies a version override only when it names
// the Worker by its deployed name, derived from wrangler.jsonc as wrangler
// derives it (an env's own `name`, else "-<env>" appended); deploy-workers.yml
// takes the names from wrangler's own upload output.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const SCRIPT = join(import.meta.dir, "go-live.sh");

const COMMIT = "b".repeat(40);
// build's build_id: `<run id>-<run attempt>`.
const OLD_BUILD = "41964656268-1";
const NEW_BUILD = "42320493291-2";

// The deployed name of a Worker, as wrangler derives it: the env's own `name`,
// else the top-level `name` plus "-<env>".
function deployedName(service: "api" | "www", wranglerEnv: string): string {
  const config = Bun.JSONC.parse(
    readFileSync(join(ROOT, "services", service, "wrangler.jsonc"), "utf8"),
  ) as {
    name: string;
    env?: Record<string, { name?: string }>;
  };
  return config.env?.[wranglerEnv]?.name ?? `${config.name}-${wranglerEnv}`;
}

// What a caller passes deploy-workers.yml: the environment and the site's URL.
function callerInputs(file: string): { environment: string; url: string } {
  const yaml = Bun.YAML.parse(readFileSync(join(ROOT, ".github/workflows", file), "utf8")) as {
    jobs: Record<string, { uses?: string; with?: { environment: string; url: string } }>;
  };
  const deploy = Object.values(yaml.jobs).find((job) =>
    job.uses?.endsWith("/.github/workflows/deploy-workers.yml"),
  );
  if (!deploy?.with) throw new Error(`${file} does not call deploy-workers.yml`);
  return deploy.with;
}

// What the go-live job's env must set for go-live.sh (its header lists them).
// The harness below fills each one in, so this keeps the job honest.
const GO_LIVE_ENV = [
  "WRANGLER_ENV",
  "API_WORKER",
  "WWW_WORKER",
  "API_VERSION_ID",
  "WWW_VERSION_ID",
  "WWW_URL",
  "EXPECT_BUILD",
  "DEPLOY_LABEL",
  "DEPLOY_MESSAGE",
  "CLOUDFLARE_ZERO_CLIENT_ID",
  "CLOUDFLARE_ZERO_CLIENT_SECRET",
];

test("deploy-workers.yml's go-live job sets every variable go-live.sh reads", () => {
  const yaml = Bun.YAML.parse(
    readFileSync(join(ROOT, ".github/workflows/deploy-workers.yml"), "utf8"),
  ) as { jobs: Record<string, { env?: Record<string, string> }> };
  expect(Object.keys(yaml.jobs["go-live"].env ?? {}).toSorted()).toEqual(GO_LIVE_ENV.toSorted());
});

// Stubs. `bunx wrangler` keeps each Worker's deployment in $STATE/<worker>.json;
// `curl` serves the version at 100%, or the one an override names if it is in
// the deployment, after $STATE/misses requests that the override has not
// reached yet. $STATE/hang-<call>-<worker> holds how many of those calls hang
// (`status` or `deploy`, the latter a deploy of one version at 100%), and
// $STATE/garbled-status-<worker> makes every status read print non-JSON.
const BUNX = `#!/usr/bin/env bash
echo "$*" >> "$STATE/calls.log"
shift
cwd=""; args=()
while [ $# -gt 0 ]; do
  case "$1" in --cwd) cwd="$2"; shift 2 ;; *) args+=("$1"); shift ;; esac
done
w=\${cwd#services/}
hang() {
  local f="$STATE/hang-$1-$w" n
  n=$(cat "$f" 2>/dev/null || echo 0)
  [ "$n" -gt 0 ] || return 0
  echo $((n - 1)) > "$f"
  exec tail -f /dev/null
}
case "\${args[0]} \${args[1]}" in
  "deployments status")
    hang status
    [ ! -f "$STATE/garbled-status-$w" ] || { echo "Error: <html>"; exit 0; }
    [ -f "$STATE/$w.json" ] || { echo "The Worker has no deployments." >&2; exit 1; }
    jq '{versions: .}' "$STATE/$w.json" ;;
  "triggers deploy")
    [ ! -f "$STATE/fail-triggers-$w" ] || { echo "API error" >&2; exit 1; } ;;
  "versions deploy")
    specs=()
    for a in "\${args[@]:2}"; do case "$a" in *@*%) specs+=("$a") ;; esac; done
    [ \${#specs[@]} != 1 ] || hang deploy
    [ \${#specs[@]} = 1 ] && [ -f "$STATE/fail-promote-$w" ] && { echo "API error" >&2; exit 1; }
    printf '%s\\n' "\${specs[@]}" \\
      | jq -R 'capture("(?<version_id>.*)@(?<p>[0-9]+)%") | {version_id, percentage: (.p | tonumber)}' \\
      | jq -s . > "$STATE/$w.json" ;;
  *) echo "unexpected wrangler call: $*" >&2; exit 1 ;;
esac
`;

const CURL = `#!/usr/bin/env bash
headers=(); url=""; dump=""; out=""
while [ $# -gt 0 ]; do
  case "$1" in
    -H) if [[ "$2" == @* ]]; then while IFS= read -r l; do headers+=("$l"); done < "\${2#@}"; else headers+=("$2"); fi; shift 2 ;;
    -D) dump="$2"; shift 2 ;;
    -o) out="$2"; shift 2 ;;
    --max-time | --retry | --retry-delay | -w | -A | -X) shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
# The api has no host: www's binding forwards /api/health to it.
case "$url" in
  "$WWW_URL/api/health") w=api; name="$STUB_API_NAME" ;;
  "$WWW_URL"*) w=www; name="$STUB_WWW_NAME" ;;
  *) echo "unexpected url: $url" >&2; exit 6 ;;
esac
override=""
for h in "\${headers[@]}"; do
  case "$h" in Cloudflare-Workers-Version-Overrides:*) override="\${h#*: }" ;; esac
done
printf '%s\\n' "\${headers[@]}" > "$STATE/last-headers"
dep="$STATE/$w.json"
version=$(jq -r '.[] | select(.percentage == 100) | .version_id' "$dep")
if [ -n "$override" ]; then
  want=$(grep -oE "(^|, )$name=\\"[^\\"]+\\"" <<< "$override" | sed -E 's/.*="([^"]+)"/\\1/' || true)
  misses=$(cat "$STATE/misses" 2>/dev/null || echo 0)
  if [ "$misses" -gt 0 ]; then
    echo $((misses - 1)) > "$STATE/misses"
  elif [ -n "$want" ] && jq -e --arg v "$want" 'any(.[]; .version_id == $v)' "$dep" > /dev/null; then
    version="$want"
  fi
fi
echo "$w $version \${override:+override}" >> "$STATE/served.log"
if [ "$w" = www ]; then
  printf '<meta name=build-commit content="%s"><meta name=build-id content="%s">' "$COMMIT" "$(cat "$STATE/build-$version")"
else
  [ "$dump" = - ] && printf 'HTTP/2 200\\r\\nworker-version: %s\\r\\n\\r\\n' "$version"
  [ "$out" = /dev/null ] || printf '{}'
fi
exit 0
`;

const SLEEP = `#!/usr/bin/env bash
echo 1 >> "$STATE/sleeps"
`;

type Harness = {
  state: string;
  run: (command: string, env?: Record<string, string>) => { code: number | null; out: string };
  read: (name: string) => string;
  deployment: (worker: "api" | "www") => { version_id: string; percentage: number }[];
  setDeployment: (
    worker: "api" | "www",
    versions: { version_id: string; percentage: number }[],
  ) => void;
  output: () => Record<string, string>;
  summary: () => string;
};

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "go-live-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function harness(workflow: string, overrides: Record<string, string> = {}): Harness {
  const state = join(dir, "state");
  const bin = join(dir, "bin");
  const workspace = join(dir, "workspace");
  const temp = join(dir, "runner-temp");
  // A fresh Cloudflare for each harness, also within one test.
  rmSync(state, { recursive: true, force: true });
  for (const d of [state, bin, workspace, temp]) mkdirSync(d, { recursive: true });
  for (const [name, body] of [
    ["bunx", BUNX],
    ["curl", CURL],
    ["sleep", SLEEP],
  ]) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  writeFileSync(join(state, "build-www-old"), OLD_BUILD);
  writeFileSync(join(state, "build-www-new"), NEW_BUILD);
  writeFileSync(
    join(state, "www.json"),
    JSON.stringify([{ version_id: "www-old", percentage: 100 }]),
  );
  writeFileSync(
    join(state, "api.json"),
    JSON.stringify([{ version_id: "api-old", percentage: 100 }]),
  );

  const { environment: wranglerEnv, url } = callerInputs(workflow);
  // deploy-workers.yml's go-live env, with the caller's inputs and the names
  // and versions the upload reports.
  const env: Record<string, string> = {
    WRANGLER_ENV: wranglerEnv,
    WWW_URL: url,
    DEPLOY_LABEL: wranglerEnv,
    API_WORKER: deployedName("api", wranglerEnv),
    WWW_WORKER: deployedName("www", wranglerEnv),
    API_VERSION_ID: "api-new",
    WWW_VERSION_ID: "www-new",
    EXPECT_BUILD: NEW_BUILD,
    // Both versions come from one commit (a redeploy of the live one): only
    // the build id tells them apart.
    COMMIT,
    DEPLOY_MESSAGE: "deploy message",
    CLOUDFLARE_ZERO_CLIENT_ID: "",
    CLOUDFLARE_ZERO_CLIENT_SECRET: "",
    ...overrides,
  };
  // Catches a harness that drifts from GO_LIVE_ENV, and so from the job.
  expect(GO_LIVE_ENV.filter((key) => !(key in env))).toEqual([]);
  Object.assign(env, {
    PATH: `${bin}:${process.env.PATH}`,
    STATE: state,
    STUB_API_NAME: deployedName("api", wranglerEnv),
    STUB_WWW_NAME: deployedName("www", wranglerEnv),
    RUNNER_TEMP: temp,
    GITHUB_OUTPUT: join(dir, "output"),
    GITHUB_STEP_SUMMARY: join(dir, "summary"),
  });
  writeFileSync(env.GITHUB_OUTPUT, "");
  writeFileSync(env.GITHUB_STEP_SUMMARY, "");

  const read = (name: string) =>
    existsSync(join(state, name)) ? readFileSync(join(state, name), "utf8") : "";
  return {
    state,
    read,
    run(command, extra = {}) {
      const proc = Bun.spawnSync(["bash", SCRIPT, command], {
        cwd: workspace,
        env: { ...env, ...extra },
      });
      return { code: proc.exitCode, out: proc.stdout.toString() + proc.stderr.toString() };
    },
    deployment: (worker) => JSON.parse(read(`${worker}.json`)),
    setDeployment: (worker, versions) =>
      writeFileSync(join(state, `${worker}.json`), JSON.stringify(versions)),
    output: () =>
      Object.fromEntries(
        readFileSync(env.GITHUB_OUTPUT, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => line.split(/=(.*)/s).slice(0, 2) as [string, string]),
      ),
    summary: () => readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"),
  };
}

const sleeps = (h: Harness) => h.read("sleeps").split("\n").filter(Boolean).length;
const wranglerCalls = (h: Harness) => h.read("calls.log").split("\n").filter(Boolean);

for (const [workflow, envArg] of [
  ["deploy-staging.yml", "--env=staging"],
  ["release.yml", "--env=production"],
] as const) {
  describe(workflow, () => {
    test("stage deploys each new version at 0% beside the live one, api first, with no triggers", () => {
      const h = harness(workflow);
      const { code } = h.run("stage");

      expect(code).toBe(0);
      expect(h.output()).toMatchObject({ api_live: "api-old", www_live: "www-old" });
      expect(h.deployment("api")).toEqual([
        { version_id: "api-new", percentage: 0 },
        { version_id: "api-old", percentage: 100 },
      ]);
      expect(h.deployment("www")).toEqual([
        { version_id: "www-new", percentage: 0 },
        { version_id: "www-old", percentage: 100 },
      ]);
      const calls = wranglerCalls(h).filter((c) => !c.includes("deployments status"));
      expect(calls.map((c) => c.split(" ").slice(1, 5).join(" "))).toEqual([
        `versions deploy --cwd services/api`,
        `versions deploy --cwd services/www`,
      ]);
      expect(calls.every((c) => c.includes(` ${envArg} `) || c.endsWith(` ${envArg}`))).toBe(true);
    });

    test("stage replaces a stale 0% version a failed run left, and reads only the 100% one as live", () => {
      const h = harness(workflow);
      h.setDeployment("api", [
        { version_id: "api-stale", percentage: 0 },
        { version_id: "api-old", percentage: 100 },
      ]);

      expect(h.run("stage").code).toBe(0);
      expect(h.output().api_live).toBe("api-old");
      expect(h.deployment("api")).toEqual([
        { version_id: "api-new", percentage: 0 },
        { version_id: "api-old", percentage: 100 },
      ]);
    });

    test("stage leaves a Worker that already serves its new version alone (a re-run)", () => {
      const h = harness(workflow);
      h.setDeployment("api", [{ version_id: "api-new", percentage: 100 }]);

      const { code, out } = h.run("stage");

      expect(code).toBe(0);
      expect(out).toContain("api already serves api-new.");
      expect(wranglerCalls(h).some((c) => c.includes("versions deploy --cwd services/api"))).toBe(
        false,
      );
      expect(h.deployment("api")).toEqual([{ version_id: "api-new", percentage: 100 }]);
    });

    test("stage stops before changing anything when a Worker has no version at 100%", () => {
      const h = harness(workflow);
      h.setDeployment("www", [
        { version_id: "www-a", percentage: 50 },
        { version_id: "www-b", percentage: 50 },
      ]);

      const { code, out } = h.run("stage");

      expect(code).not.toBe(0);
      expect(out).toContain("a Worker has no version at 100%");
      expect(wranglerCalls(h).filter((c) => !c.includes("deployments status"))).toEqual([]);
    });

    test("stage fails when a Worker has no deployment at all", () => {
      const h = harness(workflow);
      rmSync(join(h.state, "api.json"));

      expect(h.run("stage").code).not.toBe(0);
      expect(wranglerCalls(h).filter((c) => !c.includes("deployments status"))).toEqual([]);
    });

    test("wait reaches both staged versions through the override, by their deployed names", () => {
      const h = harness(workflow);
      h.run("stage");

      const { code } = h.run("wait");

      expect(code).toBe(0);
      expect(sleeps(h)).toBe(0);
      expect(h.read("served.log")).toBe("www www-new override\napi api-new override\n");
      const headers = readFileSync(h.output().headers, "utf8");
      expect(headers).toContain("Cloudflare-Workers-Version-Overrides: ");
    });

    test("wait keeps trying while the override spreads", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "misses"), "3");

      expect(h.run("wait").code).toBe(0);
      expect(sleeps(h)).toBe(2);
    });

    test("wait fails after 12 attempts when the override never applies", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "misses"), "1000");

      const { code, out } = h.run("wait");

      expect(code).not.toBe(0);
      expect(sleeps(h)).toBe(12);
      expect(out).toContain("::error::the override reaches www build-id");
      expect(h.output().headers).toBeUndefined();
    });

    test("wait does not take the live version for the staged one when both come from the same commit", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "misses"), "1000");

      const { code, out } = h.run("wait");

      expect(code).not.toBe(0);
      expect(out).toContain(`www build '${OLD_BUILD}'`);
    });

    test("wait fails when the override names a Worker that is not deployed under that name", () => {
      const h = harness(workflow, { API_WORKER: "gatezh-com-email-worker-typo" });
      h.run("stage");

      expect(h.run("wait").code).not.toBe(0);
    });

    test("wait sends the Access service token when one is set", () => {
      const h = harness(workflow, {
        CLOUDFLARE_ZERO_CLIENT_ID: "id",
        CLOUDFLARE_ZERO_CLIENT_SECRET: "secret",
      });
      h.run("stage");

      expect(h.run("wait").code).toBe(0);
      expect(h.read("last-headers")).toContain(
        "CF-Access-Client-Id: id\nCF-Access-Client-Secret: secret\n",
      );
    });

    test("promote applies each Worker's triggers, then its version at 100%, api first, then confirms plain requests reach them", () => {
      const h = harness(workflow);
      h.run("stage");
      h.run("wait");
      writeFileSync(join(h.state, "served.log"), "");
      writeFileSync(join(h.state, "calls.log"), "");

      expect(h.run("promote").code).toBe(0);
      const changes = wranglerCalls(h).filter((c) => !c.includes("deployments status"));
      expect(changes.map((c) => c.split(" ").slice(1, 5).join(" "))).toEqual([
        "triggers deploy --cwd services/api",
        "versions deploy --cwd services/api",
        "triggers deploy --cwd services/www",
        "versions deploy --cwd services/www",
      ]);
      expect(
        changes
          .filter((c) => c.includes("triggers deploy"))
          .every((c) => c.includes(" --show-diff")),
      ).toBe(true);
      expect(changes.every((c) => c.includes(` ${envArg} `) || c.endsWith(` ${envArg}`))).toBe(
        true,
      );
      expect(h.deployment("api")).toEqual([{ version_id: "api-new", percentage: 100 }]);
      expect(h.deployment("www")).toEqual([{ version_id: "www-new", percentage: 100 }]);
      expect(h.read("served.log")).toBe("www www-new \napi api-new \n");
    });

    test("promote fails when a deploy fails, after the api went first", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "fail-promote-www"), "");

      expect(h.run("promote").code).not.toBe(0);
      expect(h.deployment("api")).toEqual([{ version_id: "api-new", percentage: 100 }]);
    });

    test("promote stops before a Worker's version when its triggers fail", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "fail-triggers-www"), "");

      expect(h.run("promote").code).not.toBe(0);
      expect(h.deployment("api")).toEqual([{ version_id: "api-new", percentage: 100 }]);
      expect(h.deployment("www")).toEqual([
        { version_id: "www-new", percentage: 0 },
        { version_id: "www-old", percentage: 100 },
      ]);
    });

    test("promote fails when a Worker is not its new version alone at 100% afterwards", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "garbled-status-api"), "");
      writeFileSync(join(h.state, "calls.log"), "");

      const { code, out } = h.run("promote");

      expect(code).not.toBe(0);
      expect(out).toContain("could not read api's deployment after its promote");
      expect(
        wranglerCalls(h).some((c) => c.includes("--cwd services/www") && c.includes("@100%")),
      ).toBe(false);
    });

    test("restore after a failed promote takes out what was not promoted and keeps what was", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "fail-promote-www"), "");
      expect(h.run("promote").code).not.toBe(0);
      rmSync(join(h.state, "fail-promote-www"));

      const restore = h.run("restore", {
        PROMOTE: "failure",
        WWW_LIVE: "www-old",
        API_LIVE: "api-old",
      });

      expect(restore.code).toBe(0);
      expect(h.deployment("api")).toEqual([{ version_id: "api-new", percentage: 100 }]);
      expect(h.deployment("www")).toEqual([{ version_id: "www-old", percentage: 100 }]);
      const summary = h.summary();
      expect(summary).toContain("## promote failed");
      expect(summary).toContain("- www: the version this run staged was taken out again");
      expect(summary).toContain("- api: api-new is live");
      expect(summary).toContain(
        `${envArg.replace("--env", "-f environment")} -f worker=api -f version_id=api-old `,
      );
      expect(summary).not.toContain("worker=www");
    });

    test("restore after a cancelled promote takes out both when neither landed", () => {
      const h = harness(workflow);
      h.run("stage");

      expect(
        h.run("restore", { PROMOTE: "cancelled", WWW_LIVE: "www-old", API_LIVE: "api-old" }).code,
      ).toBe(0);
      expect(h.deployment("www")).toEqual([{ version_id: "www-old", percentage: 100 }]);
      expect(h.deployment("api")).toEqual([{ version_id: "api-old", percentage: 100 }]);
      expect(h.summary()).toContain("## promote cancelled");
    });

    test("restore cuts a hung wrangler call and tries it once more", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "hang-status-www"), "1");
      writeFileSync(join(h.state, "hang-deploy-api"), "1");
      writeFileSync(join(h.state, "calls.log"), "");

      const started = Date.now();
      const restore = h.run("restore", {
        PROMOTE: "",
        WWW_LIVE: "www-old",
        API_LIVE: "api-old",
        CALL_TIMEOUT: "1",
      });

      expect(restore.code).toBe(0);
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(restore.out).toContain("::warning::wrangler deployments status timed out after 1 s");
      expect(restore.out).toContain("::warning::wrangler versions deploy timed out after 1 s");
      expect(h.deployment("www")).toEqual([{ version_id: "www-old", percentage: 100 }]);
      expect(h.deployment("api")).toEqual([{ version_id: "api-old", percentage: 100 }]);
      expect(sleeps(h)).toBe(2);
    });

    test("restore fails, restoring nothing, when a Worker's reads fail twice", () => {
      for (const file of ["hang-status-www", "garbled-status-www"]) {
        const h = harness(workflow);
        h.run("stage");
        writeFileSync(join(h.state, file), "2");

        const restore = h.run("restore", {
          PROMOTE: "",
          WWW_LIVE: "www-old",
          API_LIVE: "api-old",
          CALL_TIMEOUT: "1",
        });

        expect(restore.code).not.toBe(0);
        expect(restore.out).toContain("::error::could not take the staged versions out of: www");
        expect(
          wranglerCalls(h).filter(
            (c) => c.includes("--cwd services/www") && c.includes("deployments status"),
          ),
        ).toHaveLength(3);
        expect(h.deployment("www")).toEqual([
          { version_id: "www-new", percentage: 0 },
          { version_id: "www-old", percentage: 100 },
        ]);
        // api is still taken out.
        expect(h.deployment("api")).toEqual([{ version_id: "api-old", percentage: 100 }]);
      }
    });

    test("restore after a failed check takes the staged versions out, www first", () => {
      for (const outcome of ["skipped", ""]) {
        const h = harness(workflow);
        h.run("stage");
        expect(h.run("wait").code).toBe(0);
        writeFileSync(join(h.state, "calls.log"), "");

        const restore = h.run("restore", {
          PROMOTE: outcome,
          WWW_LIVE: "www-old",
          API_LIVE: "api-old",
        });

        expect(restore.code).toBe(0);
        expect(h.deployment("www")).toEqual([{ version_id: "www-old", percentage: 100 }]);
        expect(h.deployment("api")).toEqual([{ version_id: "api-old", percentage: 100 }]);
        const deploys = wranglerCalls(h).filter((c) => c.startsWith("wrangler versions deploy"));
        expect(deploys.map((c) => /--cwd (\S+)/.exec(c)?.[1])).toEqual([
          "services/www",
          "services/api",
        ]);
        expect(h.summary()).toContain("go-live stopped before promoting");
        expect(h.summary()).toContain("taken out again");
        // The override that reached them a moment ago now falls back to the live versions.
        expect(h.run("wait").code).not.toBe(0);
      }
    });

    test("restore after a failed stage takes out only what was staged", () => {
      const h = harness(workflow);
      h.setDeployment("api", [
        { version_id: "api-new", percentage: 0 },
        { version_id: "api-old", percentage: 100 },
      ]);

      expect(h.run("restore", { PROMOTE: "", WWW_LIVE: "www-old", API_LIVE: "api-old" }).code).toBe(
        0,
      );
      const deploys = wranglerCalls(h).filter((c) => c.startsWith("wrangler versions deploy"));
      expect(deploys.map((c) => /--cwd (\S+)/.exec(c)?.[1])).toEqual(["services/api"]);
      expect(h.deployment("api")).toEqual([{ version_id: "api-old", percentage: 100 }]);
    });

    test("restore after a promote that succeeded, then a cancel, says the new versions are live", () => {
      const h = harness(workflow);
      h.run("stage");
      expect(h.run("promote").code).toBe(0);
      writeFileSync(join(h.state, "calls.log"), "");

      const restore = h.run("restore", {
        PROMOTE: "success",
        WWW_LIVE: "www-old",
        API_LIVE: "api-old",
      });

      expect(restore.code).toBe(0);
      expect(wranglerCalls(h)).toEqual([]);
      expect(h.summary()).toContain("promoted both versions");
      expect(h.summary()).not.toContain("stopped before promoting");
    });

    test("restore changes nothing when stage never read what was live", () => {
      const h = harness(workflow);

      expect(h.run("restore", { PROMOTE: "", WWW_LIVE: "", API_LIVE: "" }).code).toBe(0);
      expect(wranglerCalls(h)).toEqual([]);
      expect(h.summary()).toContain("go-live stopped before promoting");
    });

    test("restore leaves a Worker alone that a later deploy moved on", () => {
      const h = harness(workflow);
      h.setDeployment("www", [
        { version_id: "www-new", percentage: 0 },
        { version_id: "www-later", percentage: 100 },
      ]);

      expect(h.run("restore", { PROMOTE: "", WWW_LIVE: "www-old", API_LIVE: "api-old" }).code).toBe(
        0,
      );
      expect(wranglerCalls(h).filter((c) => c.startsWith("wrangler versions deploy"))).toEqual([]);
      expect(h.deployment("www")).toEqual([
        { version_id: "www-new", percentage: 0 },
        { version_id: "www-later", percentage: 100 },
      ]);
    });

    test("restore fails, and prints the command, when taking a staged version out fails", () => {
      const h = harness(workflow);
      h.run("stage");
      writeFileSync(join(h.state, "fail-promote-www"), "");

      const restore = h.run("restore", { PROMOTE: "", WWW_LIVE: "www-old", API_LIVE: "api-old" });

      expect(restore.code).not.toBe(0);
      expect(restore.out).toContain("::error::could not take the staged versions out of: www");
      // api is still taken out.
      expect(h.deployment("api")).toEqual([{ version_id: "api-old", percentage: 100 }]);
      expect(h.summary()).toContain(
        `${envArg.replace("--env", "-f environment")} -f worker=www -f version_id=www-old `,
      );
      expect(h.summary()).not.toContain("worker=api");
    });
  });
}

test("an unknown command fails", () => {
  const h = harness("release.yml");
  expect(h.run("deploy").code).toBe(2);
});

// An empty env selects wrangler.jsonc's top level: the local-only placeholder.
test("an empty WRANGLER_ENV fails before any wrangler call", () => {
  const h = harness("release.yml");
  const { code, out } = h.run("stage", { WRANGLER_ENV: "" });

  expect(code).not.toBe(0);
  expect(out).toContain("WRANGLER_ENV is empty");
  expect(wranglerCalls(h)).toEqual([]);
});
