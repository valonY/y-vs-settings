# Formatting Examples

## Write Mode — Non-Obvious Motivation

```text
Files: routes/users.js, controllers/profile.js

feat(api): add GET /users/:id/profile

- mobile client needs profile data without the full user payload
- cuts cold-launch bandwidth on LTE

Closes #128
```

## Write Mode — Ordinary Fix (Body Still Earns Its Place)

```text
Files: components/Button.tsx

fix(ui): correct button alignment

- button sat 4px off-center from a leftover margin in the old grid
  system
```

## Write Mode — Header-Only (Nothing Useful to Add)

```text
Files: package.json, package-lock.json

chore: bump lodash to 4.17.22
```

## Write Mode — Breaking Change

```text
Files: routes/orders.js, routes/checkout.js

feat(api)!: rename /v1/orders to /v1/checkout

- checkout handles partial refunds, which /v1/orders could not model
- rename exposes the semantic break to API consumers

BREAKING CHANGE: clients on /v1/orders must migrate to /v1/checkout
  before 2026-06-01; old route returns 410 afterward.
```

## Write Mode — Revert

```text
Files: src/cache/ttl.ts

revert(cache): restore synchronous TTL eviction

- reverts 8c4e19a
- async timer sweep raced with shutdown hooks and dropped final writes
```

## Repair Mode — Mixed Historical Commit (Reword Without Splitting)

```text
a3f9c21 update readme and fix login bug
  -> fix(auth): reject login on expired session tokens
     - session check compared against issue time instead of expiry
     - also documents the new SESSION_MAX_AGE env var in README.md
```

## Audit Mode — Read-Only Branch Review

```text
Branch audit (origin/main..HEAD, 3 commits):

PASS  4e12a9b  feat(cli): add --json output flag
FAIL  91bc30d  updated parser stuff
  - missing Conventional Commit type prefix
  - past tense ("updated") instead of imperative
  - vague subject; inspect `git show 91bc30d` before rewriting
WARN  f03d77a  fix(auth): fix token refresh bug when clock skew exceeds five minutes on mobile clients
  - house policy: header is 87 chars (recommended cap 72; CC 1.0.0 & default commitlint 100-char valid)
  - house policy: missing why-body for security-adjacent auth fix
  - suggested: fix(auth): tolerate clock skew during token refresh
```
