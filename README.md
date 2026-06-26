# refute

**An adversarial verification panel.** Give it a claim, a PR diff, or a finding, and it spawns
*N independent skeptic agents* — each with a different lens, each told to **refute it**. Only what
the panel *can't break* gets through.

It's the opposite of an agreeable assistant. Most LLM tooling is built to help, complete, and agree
— exactly the wrong prior for verification. `refute` inverts it: every agent's only job is to find
the one concrete reason you're wrong.

```bash
npx @dr-inker/refute "Our backtest uses each day's closing price to decide that day's trade, so it has no lookahead bias."
```
```
✗ REFUTED  Our backtest uses each day's closing price to decide that…  (4/5 refuted · score 0.78)
  ↳ kill shot: Deciding a trade from the same bar's close is classic lookahead: at decision time
    (before the close) that price is unknown, so live fills can never match the backtest.
  • Correctness   [refuted 0.90] the close isn't available at the moment the trade is decided…
  • Evidence      [refuted 0.80] no out-of-sample or walk-forward result is offered…
  • Edge cases    [refuted 0.70] gaps/halts make the same-bar close especially unrealizable…
  • Security      [holds 0.40] not a security concern
  • Consistency   [refuted 0.75] "no lookahead" contradicts using same-bar information…
```

`refute` exits **1** when something is refuted and **2** when the panel can't run (e.g. no API key)
— so it fails your CI *loudly* instead of passing silently.

---

## Why a panel of skeptics

A single reviewer asked "is this right?" tends to be agreeable, and a confident-but-wrong LLM answer
is the hardest kind to catch. A panel fixes three things at once:

- **Independence** — each refuter runs blind to the others, so one missed angle doesn't sink the verdict.
- **Diversity** — different *lenses* (correctness, evidence, edge-cases, security, consistency, feasibility) catch different failure modes.
- **A material-flaw bar** — a refuter only refutes on an actually *fatal* or *major* flaw; "incomplete", "could be more precise", or an unmentioned caveat doesn't count. This calibration is what stops a panel of skeptics from refuting sound claims (see the eval below).

## Does the panel actually work? (an honest eval)

`npm run eval` runs a labeled set of 17 claims (11 subtly-false, 6 sound) through a single neutral
reviewer vs the full panel — measured here on `gemini-2.5-flash`. False claims *should* be refuted;
sound ones should survive.

| metric | single reviewer | refute panel (N=5) |
|---|---|---|
| recall — flawed claims caught | 100% | **100%** |
| precision | 100% | 78.6% |
| accuracy | 100% | 82.4% |
| false-alarm rate — sound claims wrongly flagged | 0% | 50% |

**What this honestly shows.** On this set both catch every flawed claim — but the panel *over-flags*:
tell five skeptics to find a flaw and they'll nitpick a sound claim until a majority "refute" it.
Building the eval is what exposed this — the first version had a **100% false-alarm rate** — and it
drove three calibration fixes: **severity gating** (a vote only counts for a *material* flaw),
a **fatal-override** (one lens finding a decisive flaw wins; scattered "major" nitpicks need a majority),
and a **strict severity rubric** ("incomplete ≠ wrong"). Those cut false alarms **100% → 66.7% → 50%**.

It is **not** beating a single strong reviewer yet, and I'd rather say so than fabricate a win — that's
the entire point of this tool. The honest read:
- The panel is **recall-maximizing** — best as a pre-filter that flags for human review, where a missed flaw costs more than a second look.
- Its durable edge over one yes/no is **auditability**: six per-lens verdicts and a named kill-shot, not an opaque verdict.
- **Open question / next:** the thesis — *a panel catches flaws a confident single agent misses* — needs a harder eval (subtle claims where single-agent over-confidence fails) plus per-lens calibration. The harness is here; grow [`eval/dataset.json`](eval/dataset.json) and re-run.


## How it works

```mermaid
flowchart LR
  T["Target<br/>claim · PR diff · finding"] --> P((Panel))
  P --> R1["Refuter<br/>Correctness"]
  P --> R2["Refuter<br/>Evidence"]
  P --> R3["Refuter<br/>Edge cases"]
  P --> R4["Refuter<br/>Security"]
  P --> R5["Refuter<br/>Consistency"]
  R1 --> A["Aggregate<br/>majority + strongest kill-shot"]
  R2 --> A
  R3 --> A
  R4 --> A
  R5 --> A
  A --> V{{"refuted · survived · inconclusive"}}
```

Each lens becomes one refuter (an independent LLM call) that returns a structured verdict
`{ severity, refuted, confidence, reasoning, killShot }`, where only a `fatal`/`major` severity counts
as a refutation. Aggregation is pure and deterministic: a claim is **refuted** when one lens lands a
confident *fatal* flaw, or a (configurable) majority of lenses land a material flaw; the reported
**kill shot** is the highest-severity objection. A refuter that errors is excluded from the vote rather
than tanking it; if *every* refuter errors the result is **inconclusive**.

## Install & use

```bash
npm install -g @dr-inker/refute      # or: npx @dr-inker/refute …
export OPENROUTER_API_KEY=sk-or-...   # https://openrouter.ai/keys
```

```bash
# a claim
refute "Mean reversion is the dominant, reliable edge on 5-minute Bitcoin."

# a pull request / patch (use - for stdin)
git diff origin/main...HEAD | refute --pr -

# a findings file (JSON array/object, or one claim per line)
refute --findings audit-findings.json

# tune the panel
refute --lenses security,edgecases "the upload endpoint validates file type by extension" -m anthropic/claude-sonnet-4.6
refute -n 7 --threshold 2 "…"        # 7 refuters, fail on any 2 refutations
refute "…" --json                     # machine-readable output
```

### Lenses
| id | attacks |
|----|---------|
| `correctness` | a concrete case/step where it's factually wrong |
| `evidence` | unsupported, cherry-picked, or non-reproducible claims |
| `edgecases` | boundaries, empty/null/overflow, races, ordering |
| `security` | injection, auth bypass, data exposure, unvalidated input |
| `consistency` | contradictions, hidden assumptions, over-generalization |
| `feasibility` | performance, cost, latency, operational reality |

## As a library

```ts
import { runPanel, claimTarget, pickLenses, OpenRouterClient } from '@dr-inker/refute';

const client = new OpenRouterClient(); // reads OPENROUTER_API_KEY
const result = await runPanel(client, claimTarget('All prime numbers are odd.'), {
  lenses: pickLenses(5),
  model: 'anthropic/claude-sonnet-4.6',
  skepticPrior: true,
  concurrency: 5,
});
console.log(result.outcome, result.killShot); // 'refuted', '2 is an even prime.'
```

The `LLMClient` interface is one method (`complete`), so the panel is provider-agnostic and trivially
mockable — the test suite runs the full engine against a deterministic `MockClient`, no network.

## In CI (GitHub Action)

Drop in [`.github/workflows/refute.yml`](.github/workflows/refute.yml) (panel runs on every PR diff and
comments the kill-shots), or use the composite action:

```yaml
- uses: Dr-Inker/refute@v0.1
  with:
    openrouter-api-key: ${{ secrets.OPENROUTER_API_KEY }}
    refuters: '5'
```

## Providers

Default is **OpenRouter**, but `OpenRouterClient` speaks plain OpenAI-compatible `/chat/completions`,
so it also drives **Google Gemini** (`baseUrl: https://generativelanguage.googleapis.com/v1beta/openai`,
`model: gemini-2.5-flash`), local models (Ollama/LM Studio), or any OpenAI-style gateway — just pass
`{ apiKey, baseUrl }` and a `model`. Override the default model anywhere with `REFUTE_MODEL`.

## Exit codes
| code | meaning |
|------|---------|
| `0` | everything survived |
| `1` | something was refuted |
| `2` | inconclusive — the panel couldn't run (bad key, network, all errored) |

Pass `--no-fail` to always exit `0`.

## Design principles
- **Refute, don't please.** A vague "looks fine" is a failed review.
- **Honest by construction.** No fabricated confidence; errors surface as errors; CI fails loudly, never silently.
- **Pure core.** Aggregation, parsing, and target handling are deterministic and unit-tested.

## Development

```bash
npm install
npm test          # 40 unit tests, no network
npm run build
npm run eval      # live eval (needs a key); see eval/
```

## License
MIT © Sam (Dr. Inker)
