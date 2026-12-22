---
description: Monorepo structure and configuration format conventions
---

# Monorepo Structure

This is a Bun monorepo for gatezh.com:
- `services/www` - Hugo static website (custom terminal theme with Tailwind CSS v4)
- `services/api` - Cloudflare Worker for contact form emails

```
├── services/
│   ├── www/                    # Hugo website, served as Workers static assets
│   │   ├── content/            # Site content (Markdown)
│   │   ├── assets/js/          # Site scripts (contact form, Turnstile)
│   │   ├── assets/brand/       # Favicons + share image (fingerprinted)
│   │   ├── brand/              # Share-image template + render script (`bun run brand`)
│   │   ├── tests/e2e/          # Playwright: blog, seo, agents, assets
│   │   ├── tests/unit/         # `bun test` over real Hugo builds (_headers, _redirects)
│   │   ├── scripts/            # Build checks; check-immutable-assets.ts runs after `build`
│   │   ├── layouts/            # Site-specific layouts (override theme),
│   │   │                       #   incl. the generated _headers/_redirects
│   │   ├── themes/terminal/    # Custom terminal theme
│   │   │   ├── assets/css/     # Tailwind CSS styles
│   │   │   ├── assets/js/      # Theme scripts (js.Build, no inline scripts)
│   │   │   └── layouts/        # Theme layouts and partials
│   │   ├── static/             # Static assets
│   │   ├── hugo.yaml           # Hugo configuration
│   │   ├── package.json        # Web app dependencies
│   │   ├── wrangler.jsonc      # Static assets; the script runs only for /api/contact
│   │   ├── worker/             # Forwards /api/contact to the api (API binding)
│   │   └── tsconfig.json       # Browser scripts; scripts/ and tests/ have their own
│   │
│   └── api/                    # Cloudflare Worker
│       ├── src/
│       │   └── index.ts        # Worker entry point
│       ├── tests/              # `bun test` unit tests
│       │   └── workers/        # Vitest in workerd (`test:workers`, vitest.config.ts)
│       ├── package.json        # Worker dependencies
│       ├── wrangler.jsonc      # Cloudflare Workers config
│       └── tsconfig.json       # TypeScript configuration
│
├── .github/
│   ├── workflows/
│   │   ├── audit.yml           # weekly `bun audit` (ci.yml runs it per PR)
│   │   ├── ci.yml              # PR checks + tests; also called by both deploys
│   │   ├── cleanup-pr-caches.yml # deletes a closed PR's Actions caches
│   │   ├── deploy-staging.yml  # push to master → staging
│   │   ├── outdated.yml        # monthly "Outdated npm dependencies" issue
│   │   ├── release.yml         # dispatch → v* tag → production
│   │   ├── rollback.yml        # dispatch → an uploaded version, no rebuild
│   │   └── upstream.yml        # monthly PR updating /upstream/
│   ├── actions/
│   │   ├── setup/              # mise tools + bun install (composite)
│   │   ├── check-deploy-config/ # deploy config gate (composite + tested script)
│   │   └── go-live/            # stage at 0%, wait, promote, restore (composite + tested script)
│   ├── dependabot.yml          # keeps action SHA pins current (7-day cooldown)
│   ├── actionlint.yaml         # actionlint config (runs in `bun run check`)
│   └── release.yml             # release-notes categories
│
├── .claude/                    # Claude Code configuration
│   ├── CLAUDE.md               # Critical rules
│   ├── settings.json           # Permissions, hooks, TS 7 LSP plugin (typescript-native-lsp)
│   ├── hooks/                  # Stop hook: no ending a session on a red PR; PreToolUse:
│   │                           #   no deploys through the Cloudflare MCP, no Claude
│   │                           #   credit in commits or PRs (+ tests)
│   ├── skills/                 # Project skills (stacked PRs, upstream devcontainer sync,
│   │                           #   sandbox-fetch-docs)
│   └── rules/                  # Modular topic rules
├── .devcontainer/              # Dev container configs (pre-built GHCR images)
│   ├── devcontainer.json       # Default devcontainer ("Local Development")
│   ├── docker-compose.yml      # Default compose (image only; pull via initializeCommand)
│   ├── init-plugins.sh         # Claude Code marketplaces + plugins (run once after sign-in)
│   └── claude-sandbox/         # Sandbox variant (image firewall + allowed-domains.txt)
├── docs/                       # Documentation and ADRs
├── .githooks/                  # pre-push: refuses pushes to master/main (bun install enables)
├── .mise.toml                  # Tool versions (bun, hugo, actionlint, shellcheck)
├── mise.lock                   # Their download checksums (CI installs --locked)
├── .oxlintrc.json              # OXC linter configuration (found by name; no -c)
├── tsconfig.json               # Root TypeScript configuration
└── package.json                # Root workspace config
```

# Configuration Formats

- Hugo configuration: **YAML** format (`services/www/hugo.yaml`, use `.yaml` not `.yml`)
- Worker configuration: **JSONC** format (`services/api/wrangler.jsonc`)
