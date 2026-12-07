## What this changes

<!-- One paragraph. The failure mode fixed or the capability added. -->

## Why

<!-- The behaviour today, and why it is wrong or insufficient. -->

## Proof

<!-- Paste the test output, the curl transcript, or the screenshot. -->
```
cd backend && DB_CONNECTION=sqlite DB_DATABASE=:memory: php artisan test
```

## Checklist

- [ ] One concern in this PR
- [ ] A test covers the new behaviour (or the PR is documentation only)
- [ ] `php artisan test` passes
- [ ] `vendor/bin/phpstan analyse` reports no new error (level 5, baseline may only shrink)
- [ ] No `CHANGELOG.md` hunk: the entry is written at merge, under `## [Unreleased]`
- [ ] `npm run lint`, `npx tsc --noEmit` and `npm run build` pass (if the client changed)
- [ ] Documentation updated when behaviour changed (`README.md`, `WORKLESS.md`, `docs/`)
- [ ] No secret, token or credential in the diff
