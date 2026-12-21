# Pages never scroll sideways, compact captcha on narrow phones: review (PR #201)

Branch `test/e2e-no-sideways-scroll` against `master` (v0.4.10): the convoy recipe
`e2e-no-sideways-scroll` and the Turnstile width fix from uxcringe.com PR #74. Checked against
`@playwright/test` 1.66.1, Hugo 0.170.1, Tailwind CSS 4.3.5 and Cloudflare's current Turnstile
client-side rendering docs (sizes, explicit rendering).

## Review Round 1

### Summary

The recipe is applied as written (Detect 2a-2f all hold), and the sweep found and fixed four real
overflows plus the captcha's. One Minor issue: the sweeps run close to Playwright's 30 s default
timeout.

### Minor

#### 1. Sweeps take up to 19 s locally against a 30 s timeout

`services/www/tests/page-width.spec.ts:23`

With CI's two workers the longest sweeps (`macos-secure-enclave-ssh-keys`, the publishing post)
took 18.0 s and 18.8 s on this machine; a slower CI runner can push them past the 30 s default and
make the suite time out instead of reporting widths. The recipe says to raise the file's timeout
when a sweep runs past the default.

Fix: `test.describe.configure({ mode: "parallel", timeout: 90_000 })`.

### Nits

- `assets.spec.ts`, narrow-widget test: the 140 px box height holds from CSS alone; asserting
  `data-size="compact"` states what the test means. The overflow check already proves the
  narrower widget rendered.

### Native-first audit

| Custom piece                   | Built-in checked (where)                                                                                                     | Verdict                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Width chosen in `contact.ts`   | Turnstile `size`: only `normal`, `flexible`, `compact`, no responsive mode (client-side rendering docs, configuration table) | **Keep**                                                   |
| Explicit `turnstile.render()`  | Implicit rendering reads `data-size` once, at a time the page does not control                                               | **Keep**: `defer` order makes explicit rendering race-free |
| Reserved height                | CSS container query on the field, `data-size` attribute selector                                                             | **Keep** (native)                                          |
| Scrollbar in headless Chromium | Playwright `ignoreDefaultArgs`                                                                                               | **Keep** (native)                                          |

### Checked and correct

- Detect after the change: one suite, sweep 320-1440 in 8 px steps, exact check, scrollbar kept and
  asserted, two frames per width, desktop Chromium only, every top-level section plus taxonomy and
  404 → `PRESENT`.
- Inline code wrap: `pre code { white-space: pre }` (specificity 0,0,2) still wins over the
  `max-sm` rule, so code blocks keep their lines; `inherit` keeps code in scrolling table cells on
  one line.
- Turnstile: `api.js?render=explicit` with plain `defer` runs before the deferred `contact.ts`;
  `reset("#contact-turnstile")` still works (assets project, 60/60 pass). The CSP allows the host,
  so the query string changes nothing there. No secret or user input is involved.
- Copy: no user-facing text changed.

## Round 1 resolution

| #   | Done                                                                       | Verified                          |
| --- | -------------------------------------------------------------------------- | --------------------------------- |
| 1   | `test.describe.configure({ mode: "parallel", timeout: 90_000 })`, with why | Sweep and assets specs: 78 passed |
| Nit | The narrow-widget test asserts `data-size="compact"` before the box height | Same run                          |

## Review Round 2

Only the round 1 fixes (`page-width.spec.ts:23-24`, one assertion in `assets.spec.ts`).

| #   | Status   |
| --- | -------- |
| 1   | Resolved |

### Summary

Both fixes are correct and minimal: `describe.configure` accepts `timeout` and applies it to every
test in the file. No Important or Minor findings; the review is clean.
