# Go-live form check retry — review (PR #200)

Branch `fix/go-live-form-check-retry` against `master` (aa0145d). No plan document: reviewed
against the PR description and the failed release run 50792692823. Tools involved: bash and
curl on the `ubuntu-24.04` runner; Cloudflare version overrides (docs read 2026-12-21).

## Review Round 1

### Summary

The fix is the right size: the only check whose live-version answer (405) reads as a failure
now retries the way the wait does, and a staged version that keeps answering wrong still
fails. One Minor: the docs and the workflow comment above the wait still say the checks run
only once the staged versions answer, which the failed run disproved.

### Important

None.

### Minor

#### 1. The wait is described as a guarantee that later requests reach the staged versions

`docs/deployment.md:89-94`, `.github/workflows/release.yml:400-401`,
`.github/workflows/deploy-staging.yml:301-302`

Both say the checks wait until the staged versions answer, implying every check then reaches
them. Run 50792692823's wait log shows the override going backwards (api staged on attempts
1-2, live on attempt 3), and Cloudflare documents the fallback per location: "If that
deployment does not include the version, Cloudflare uses the configured traffic percentages"
(https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/). Say in one
line that the spread is uneven, so a check whose live answer looks like a failure (the form
POST) retries, and checks the live version also passes are not proof of the staged one.

### Nits

None.

### Native-first audit

| Custom piece                         | Built-in checked (where)                              | Verdict                                                                                                                   |
| ------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 12-attempt loop around the form POST | curl `--retry` / `--retry-all-errors` (curl man page) | **Keep**: `--retry` covers transient codes only; with `-f`, `--retry-all-errors` would also retry the 400 the check wants |

### Checked and correct

- Loop under `bash -eo pipefail`: the `if` condition and `[ … ] || sleep 5` cannot trip `-e`;
  `attempt` holds the last attempt number in the error. Simulated with a stub curl: `405 405
  400` passes after 3 calls, constant `405` fails after 12.
- Both workflows changed identically; release keeps its `worker/index.ts` guard for old tags.
- Cost: a failing check now takes about a minute longer; a passing one is unchanged.
- Security: no new input, secret or header; the override header file is reused as before.

## Round 1 resolution

| #   | Done                                                                                                                               | Verified            |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 1   | `docs/deployment.md` step 4 and the comment above both wait steps now say the override spreads unevenly and the form check retries | Re-read in the diff |

## Review Round 2

| Finding | Status                                                                                                                                       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Resolved: one sentence in the doc, one line in each workflow comment; no new claim beyond the run's log and Cloudflare's documented fallback |

### Summary

Clean. The round 1 fix only adds wording; nothing else changed.

### Important

None.

### Minor

None.

### Nits

None.
