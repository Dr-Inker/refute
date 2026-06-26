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
{ "refuted": true, "confidence": 0.0-1.0, "reasoning": "…", "killShot": "the single strongest concrete objection" }
```

## Aggregation (pure, deterministic — `src/aggregate.ts`)
- valid votes = verdicts without an error.
- `refuted` when `refutedVotes >= threshold`; default threshold = majority of valid votes.
- `score` = confidence-weighted mean of refuted votes (0..1).
- `killShot` = highest-confidence refuted verdict's killShot.
- 0 valid votes → `inconclusive`.

## Skeptic prior
When a refuter is genuinely uncertain it defaults to `refuted=true` (configurable). Verification
should be biased toward catching problems, not toward letting them pass.

## Interfaces
- **Library:** `import { runPanel, claimTarget, OpenRouterClient, LENSES } from '@dr-inker/refute'`.
- **CLI:** `refute "<claim>"`, `refute --pr <file|->`, `refute --findings <file.json>`.
  - flags: `-n/--refuters`, `--lenses a,b`, `-m/--model`, `--threshold`, `--concurrency`,
    `--no-skeptic-prior`, `--json`, `--no-fail` (don't exit non-zero on refuted).
  - exit code 1 when anything is refuted → CI/GitHub-Action friendly.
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
