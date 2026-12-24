# Releasing

A release is a claim: *this commit is what the README describes, and it works*.
The checklist below is what turns that claim into something a stranger can check.
Nothing here is decoration — every line has a command whose output decides.

## What a version number means

The `/api` contract is frozen since `1.0.0` (`docs/api.md`): from there, semver proper —
breaking changes are majors, additions minors, fixes patches.

| Change | Bump |
| --- | --- |
| New endpoint, new step type, new capability | **minor** (`0.2.0` → `0.3.0`) |
| Fix, doc, internal refactor | **patch** (`0.3.0` → `0.3.1`) |
| Breaking API change (route removed, payload reshaped) | **minor**, and say it loudly in the notes |
| From `1.0.0` on (the API is frozen) | semver proper: breaking → **major**, additions → **minor**, fixes → **patch** |

A release ships what the roadmap says it ships. If `WORKLESS.md` still shows a
feature as open, either it lands before the tag or the notes say why it did not.

## Gates

Run them in order. Any failure stops the release — no "I will fix it after the
tag": the tag is what people install.

### 1. The tree is what you think it is

```bash
git fetch origin && git status --short     # must be empty
git log --oneline origin/main..HEAD        # must be empty (you are on main, pushed)
```

### 2. CI is green on the exact commit being tagged

```bash
gh run list --limit 1 --json headSha,status,conclusion
```

`status: completed` **and** `conclusion: success`. A run still in progress is a
`no`, not a `maybe`: the Docker job is part of the contract.

### 3. Backend

```bash
cd backend
php artisan test                  # 0 failed, 0 errors (skips allowed and explained)
php vendor/bin/pint --test        # "pint: passed"
php vendor/bin/phpstan analyse --no-progress   # level 5, nothing outside the baseline
```

### 4. Frontend

```bash
cd frontend
npx tsc --noEmit                  # no output
npm run lint                      # 0 errors (warnings listed, not hidden)
npm run build                     # the route table prints, including any new route
```

### 5. Browser

```bash
cd frontend && npm run test:e2e
```

Every spec passes, unfiltered. If a spec is flaky, fix it or quarantine it in a
PR — a release does not go out on a suite that only passes when re-run.

### 6. The stack, for real

```bash
docker compose build              # no service name: each service has its own image
docker compose up -d --force-recreate
docker compose ps                 # every service healthy, migrate exited 0
curl -s -o /dev/null -w '%{http_code}\n' localhost:8000/up          # 200
curl -s localhost:8000/api/metrics | head                            # real counters
docker compose logs migrate | tail -3                                # seed ran / already exists
```

### 7. Documents tell the truth

- `README.md`: the feature table matches what ships; no test count quoted that
  you have not measured this release (they rot).
- `docs/api.md`: any new route is in the table.
- `CHANGELOG.md`: `## [Unreleased]` covers every user-visible change of the
  release, in the words of the person who will read it.
- `WORKLESS.md`: the phases that shipped are checked, and the "État au" line at
  the end of section 7 carries today's measured numbers.

## Cutting it

```bash
# 1. close the changelog: [Unreleased] -> [x.y.z] - YYYY-MM-DD, then open a fresh
#    empty [Unreleased] above it.
$EDITOR CHANGELOG.md
git add CHANGELOG.md && git commit -m "docs: changelog for vX.Y.Z"

# 2. wait for CI on that commit — steps 1 and 2 again

# 3. tag the commit that CI just verified, not an older one
git fetch --tags
git tag -a vX.Y.Z -m "vX.Y.Z — <one line that is true>"
git push origin vX.Y.Z

# 4. notes come from the changelog, not from memory
gh release create vX.Y.Z --verify-tag --title "vX.Y.Z — <one line>" --notes-file notes.md
```

The notes answer three questions, in this order: what can someone do now that
they could not before; what changed in behaviour; what is still a known limit.
Numbers in the notes are measured (`git rev-list --count vPREV..vX.Y.Z`,
`git diff --shortstat vPREV..vX.Y.Z`), never estimated.

### The updater manifest (`latest.json`)

`desktop/latest.json` is built by `node desktop/scripts/latest-json.mjs vX.Y.Z notes.md`
(it is a generated artifact and stays out of git) and attached to the release that ships
a new desktop bundle. The app reads it from
`https://github.com/<repo>/releases/latest/download/latest.json` — a URL that follows the
**Latest** release, whatever its tag.

A release cut without a desktop bundle (a server-only patch, like 1.1.1) lands as Latest
with no `latest.json`, and every installed app reads a 404. For those releases, attach the
manifest of the last bundle (`desktop/latest.json` on disk, or the asset of the previous
release):

```bash
gh release upload vX.Y.Z desktop/latest.json
curl -sL -o /dev/null -w '%{http_code}\n' \
  https://github.com/iruzen-dono/workless/releases/latest/download/latest.json   # 200
```

`.github/workflows/release-guard.yml` does the same on `release: published`: a release with
no `latest.json` gets the manifest of the previous release that has one copied onto it, and
the public URL is polled until it answers 200. The manual step above is for when the
workflow is disabled (a fork, an outage); a red release-guard run means the app updater is
broken.

## After

```bash
gh release view vX.Y.Z --json isDraft,tagName,publishedAt
git describe --tags --abbrev=0        # the tag you just pushed
```

Then update the vault note (`05 - Projets/workless.md`) with the version, the
date, and anything the release taught you. A release nobody wrote down is a
release that will be re-derived from scratch.

## What does not block a release

Known limits that are documented, reproducible, and honest: a feature behind an
opt-in flag, a missing hosted demo. What blocks is a
gap between what the README promises and what the code does.
