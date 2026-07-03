// config.js — build-time configuration.
//
// The __GA_*__ tokens below are PLACEHOLDERS. They are replaced with real values
// by GitHub Actions at package time (from repository Secrets) — see
// .github/workflows/release.yml. The committed file always keeps the placeholders,
// so no keys ever live in the repo.
//
// While the placeholders are present, analytics stays DISABLED — which is the
// correct behavior for local development.
//
// To test analytics locally, temporarily edit the values here and run:
//   git update-index --skip-worktree config.js
// (that keeps your local edits from being committed). Undo with --no-skip-worktree.

self.__WAVEFLARE_ENV = {
  GA_ID: "__GA_ID__",
  GA_SECRET: "__GA_SECRET__"
};
