# Changelog

## 0.2.0 — 2026-07-09

First published release. Everything below came out of an external critique pass,
fixed test-first (40 → 62 unit tests).

### Fixed
- **Exit-code contract**: a missing API key or usage error now exits `2` ("panel could not
  run"), not commander's default `1` — which the contract reserves for "refuted". CI can no
  longer mistake a misconfiguration for a finding.
- **`--threshold 0`/negative** refuted everything (`refutedVotes >= 0`); thresholds below 1
  now fall back to the majority rule.
- **Severity fallback** for models that omit `severity` derived `fatal` at high confidence,
  letting the sloppiest responses trip the fatal-override; it now derives at most `major`.
- **Piped output truncation**: `process.exitCode` replaces `process.exit()` so
  `refute --json | jq` always receives the full document.
- **Providers rejecting `response_format: json_object`** (e.g. Anthropic's OpenAI-compat
  endpoint) failed every refuter; the client now retries once without it and remembers.
- **CLI provider routing**: `REFUTE_API_KEY` + `REFUTE_BASE_URL` were documented but only the
  library honored them; the CLI now drives any OpenAI-compatible provider.

### Added
- **Quorum floor**: a majority of the *dispatched* panel must return valid votes, else the
  outcome is `inconclusive` — 4 errors out of 5 no longer leave one refuter deciding alone.
- **Heterogeneous panels**: `--models a,b,c` round-robins refuters across models; every
  verdict is stamped with its model and multi-model output names who said what. On the eval
  this dominates the same-model panel on every metric.
- **Diff preparation** for `--pr`: lockfiles/generated files are dropped, and the diff is
  truncated on file boundaries to `--max-diff-bytes` (default 200 kB) with an explicit
  marker so the panel knows what it did not see.
- **Prompt-injection guard**: reviewed content is declared untrusted data; embedded attempts
  to steer the review are treated as evidence of a flaw (best-effort — see README Limitations).
- **Usage accounting**: `OpenRouterClient.usage` tallies calls + tokens.
- **Eval v2**: 87-claim dataset (70 hard claims, adversarially authored and blind
  label-verified), three arms (single / panel / heterogeneous panel), per-arm token cost,
  latency, and per-difficulty breakdown. Headline: the hetero panel caught 100% of hard
  flawed claims (single reviewer: 95.7%) at ~3× the false alarms and ~25× the tokens.

### Changed
- **`-n/--refuters` caps at the 6-lens catalog** — cycling duplicated lenses double-counted
  a vote from near-identical calls.
- **GitHub Action is non-blocking by default** (`fail-on-refuted: 'false'`): the measured
  false-alarm rate says the panel is a commenting reviewer until its precision earns blocking.
  The composite action now fetches the base ref itself (works under `fetch-depth: 1`) and
  skips fork PRs (no secrets) with a warning instead of failing them.
- SPEC.md re-synced with the implemented verdict model (severity is authoritative;
  skeptic-prior is a search-posture toggle, not a vote bias).

## 0.1.0 — 2026-06-26 (unreleased)

Initial build: lens-based refuter panel, pure aggregation, OpenRouter client, CLI,
GitHub Action, mock-driven test suite, v1 eval (17 claims).
