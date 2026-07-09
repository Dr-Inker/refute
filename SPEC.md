# refute — spec

> An adversarial verification panel. Give it a claim, a PR diff, or a finding; it spawns
> N **independent skeptic agents**, each with a different lens, each told to **refute** it.
> Only what the panel can't break gets through. The opposite of an agreeable assistant.

## Why this exists
Most LLM tooling is built to be *helpful* — to agree, complete, and please. That's exactly
the wrong prior for verification. `refute` inverts it: every agent's job is to find the one
concrete reason the thing is wrong. A claim "survives" only if a diverse panel of skeptics
fails to land a blow. This is the discipline behind catching plausible-but-wrong outputs
(lookahead leaks, injection paths, unsupported metrics) before they ship.

## Core concepts
- **Target** — the thing under scrutiny: a `claim` (free text), a `diff` (a PR/patch), or a `finding` (structured item).
- **Lens** — an angle of attack: correctness, evidence, edge-cases, security, consistency, feasibility.
- **Refuter** — one agent = one lens, prompted to refute, returns a structured verdict.
- **Panel** — N refuters run independently (concurrent), then aggregate.
- **Verdict** — `refuted` (panel landed enough blows), `survived` (it held), or `inconclusive` (all errored).

## Verdict model (per refuter)
```json
{ "severity": "fatal|major|minor|none", "refuted": true, "confidence": 0.0-1.0, "reasoning": "…", "killShot": "the single strongest concrete objection" }
```
`severity` is the authoritative field: `refuted` is DERIVED as `severity ∈ {fatal, major}` — a
"minor" nitpick never counts as a refutation, whatever the model's loose `refuted` bool says.
If a model omits `severity`, the fallback derives at most `major` (never `fatal`) from the
refuted hint, so a sloppy response can't trip the fatal-override below.

## Aggregation (pure, deterministic — `src/aggregate.ts`)
- valid votes = verdicts without an error.
- **quorum**: a majority of the *dispatched* panel must return valid votes, else `inconclusive`
  (4 errors out of 5 must not leave one refuter deciding alone).
- **fatal-override**: one valid `fatal` verdict with confidence ≥ 0.6 refutes outright — a
  lens-specific decisive flaw (e.g. only the security lens spots the injection) needs no majority.
- otherwise `refuted` when `refutedVotes >= threshold`; default threshold = majority of valid
  votes; explicit thresholds below 1 are invalid and fall back to the majority rule.
- `score` = confidence-weighted mean over valid votes of (refuted ? confidence : 0), 0..1.
- `killShot` = the highest-severity refuted verdict's killShot, ties broken by confidence.

## Skeptic prior (tone, not thumb-on-scale)
`skepticPrior` (default on) sets the refuter's *search* posture: assume a flaw may be hiding and
dig for it. It does NOT bias the verdict — the severity rubric ("incomplete ≠ wrong"; only
fatal/major refute) governs the vote either way. The eval showed why: an actual lean-refuted
prior over-flags sound claims (100% false-alarm rate in v1 before severity gating).

## Interfaces
- **Library:** `import { runPanel, claimTarget, OpenRouterClient, LENSES } from '@dr-inker/refute'`.
- **CLI:** `refute "<claim>"`, `refute --pr <file|->`, `refute --findings <file.json>`.
  - flags: `-n/--refuters` (capped at the 6-lens catalog — duplicate lenses would double-count
    a vote), `--lenses a,b`, `-m/--model`, `--models a,b,c` (heterogeneous panel: refuters
    round-robin across models; each verdict records its model), `--threshold`, `--concurrency`,
    `--max-diff-bytes` (`--pr` diffs are lockfile-filtered + truncated on file boundaries),
    `--no-skeptic-prior`, `--json`, `--no-fail` (don't exit non-zero on refuted).
  - exit codes: `0` survived · `1` refuted · `2` panel could not run (missing key, usage error,
    below quorum). A non-result must never look like a refutation or a pass.
- **GitHub Action:** runs `refute --pr` on the PR diff and comments the kill-shots.

## Provider
Default = OpenRouter (`OPENROUTER_API_KEY`, `REFUTE_MODEL` override, default `anthropic/claude-sonnet-4.6`).
`LLMClient` interface is pluggable; `MockClient` powers deterministic tests.

## The proof (eval/)
A labeled set of claims (true + subtly-false). Compare **single-agent** ("is this true?") vs the
**refute panel** on catching the false ones. The README leads with these numbers.

## Quality bar
- Pure logic (aggregate, prompt-parse, targets, concurrency) is unit-tested with a mock client — deterministic, no network.
- `npm run build` and `npm test` both green before any "done".
- Dogfood: `refute` reviews its own design claims before release.

## Layout
```
src/types.ts        types
src/lenses.ts       built-in lenses + selection
src/prompt.ts       refuter prompt builder + JSON verdict parser
src/aggregate.ts    pure verdict aggregation
src/concurrency.ts  bounded-concurrency map
src/llm/client.ts   LLMClient interface
src/llm/openrouter.ts  OpenRouter client (fetch)
src/llm/mock.ts     deterministic mock client
src/engine.ts       runPanel(client, target, config)
src/targets.ts      claim/diff/findings parsers
src/render.ts       terminal + json output
src/index.ts        library exports
src/cli.ts          commander CLI
test/*.test.ts      unit tests
eval/                eval harness + dataset
.github/workflows/  PR action
```
