/**
 * refute eval — does an adversarial panel catch more bad claims than a single reviewer?
 *
 * For each labeled claim we run two methods and compare to ground truth:
 *   - single : one neutral reviewer call ("is this true or flawed?")
 *   - panel  : the full refute panel (N skeptics + aggregation)
 * A claim labeled "false" SHOULD be flagged (refuted); "true" should survive.
 *
 * Provider is configured by env (works for OpenRouter or any OpenAI-compatible base, incl. Gemini):
 *   REFUTE_API_KEY (or OPENROUTER_API_KEY), REFUTE_BASE_URL, REFUTE_MODEL, REFUTE_N
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { OpenRouterClient } from '../src/llm/openrouter.js';
import { runPanel } from '../src/engine.js';
import { pickLenses, LENSES } from '../src/lenses.js';
import { claimTarget } from '../src/targets.js';
import { parseVerdict } from '../src/prompt.js';
import type { LLMClient } from '../src/llm/client.js';
import type { RefuteConfig } from '../src/types.js';

const HERE = dirname(fileURLToPath(import.meta.url));

interface Item { id: string; domain: string; label: 'true' | 'false'; claim: string }
interface Confusion { tp: number; fp: number; tn: number; fn: number }

const API_KEY = process.env.REFUTE_API_KEY ?? process.env.OPENROUTER_API_KEY;
const BASE_URL = process.env.REFUTE_BASE_URL;
const MODEL = process.env.REFUTE_MODEL ?? 'anthropic/claude-sonnet-4.6';
const N = parseInt(process.env.REFUTE_N ?? '5', 10);

if (!API_KEY) {
  console.error('eval: set REFUTE_API_KEY (or OPENROUTER_API_KEY). For Gemini also set REFUTE_BASE_URL + REFUTE_MODEL.');
  process.exit(1);
}

const client: LLMClient = new OpenRouterClient({ apiKey: API_KEY, baseUrl: BASE_URL });

/** Single neutral reviewer: returns true if it flags the claim as false/flawed. */
async function singleAgent(claim: string): Promise<boolean> {
  const system =
    'You are a careful, neutral reviewer. Decide whether the following claim is TRUE and sound, or FALSE/flawed. ' +
    'Respond ONLY with JSON: {"refuted": <true if the claim is false or flawed>, "confidence": <0..1>, "reasoning": "<why>"}.';
  try {
    const raw = await client.complete({ system, user: `Claim:\n${claim}`, model: MODEL });
    return parseVerdict(raw, LENSES.correctness!).refuted;
  } catch {
    return false;
  }
}

function metrics(c: Confusion) {
  const total = c.tp + c.fp + c.tn + c.fn;
  const recall = c.tp + c.fn === 0 ? 0 : c.tp / (c.tp + c.fn); // caught bad claims
  const precision = c.tp + c.fp === 0 ? 0 : c.tp / (c.tp + c.fp);
  const accuracy = total === 0 ? 0 : (c.tp + c.tn) / total;
  const fpr = c.fp + c.tn === 0 ? 0 : c.fp / (c.fp + c.tn); // wrongly flagged good claims
  return { recall, precision, accuracy, fpr };
}

function pct(n: number) { return `${(n * 100).toFixed(1)}%`; }

async function main() {
  const raw = JSON.parse(readFileSync(join(HERE, 'dataset.json'), 'utf8')) as { items: Item[] };
  const items = raw.items;
  const config: RefuteConfig = { lenses: pickLenses(N), model: MODEL, skepticPrior: true, concurrency: N };

  const single: Confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };
  const panel: Confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };
  const rows: any[] = [];

  console.log(`refute eval · model=${MODEL} · N=${N} · ${items.length} claims\n`);
  console.log('label  single  panel   id');
  console.log('-----  ------  ------  --------------------');

  for (const it of items) {
    const shouldFlag = it.label === 'false';
    const sFlag = await singleAgent(it.claim);
    const p = await runPanel(client, claimTarget(it.claim), config);
    const pFlag = p.outcome === 'refuted';

    tally(single, shouldFlag, sFlag);
    tally(panel, shouldFlag, pFlag);

    rows.push({ id: it.id, domain: it.domain, label: it.label, single: sFlag, panel: pFlag, panelOutcome: p.outcome, killShot: p.killShot });
    const mark = (correct: boolean) => (correct ? ' ok ' : 'MISS');
    console.log(
      `${it.label.padEnd(5)}  ${mark(sFlag === shouldFlag)}    ${mark(pFlag === shouldFlag)}   ${it.id}`,
    );
  }

  const sm = metrics(single);
  const pm = metrics(panel);
  console.log('\n=== results ===');
  console.log('metric        single    panel');
  console.log(`recall(bad)   ${pct(sm.recall).padEnd(7)}  ${pct(pm.recall)}   <- caught flawed claims`);
  console.log(`precision     ${pct(sm.precision).padEnd(7)}  ${pct(pm.precision)}`);
  console.log(`accuracy      ${pct(sm.accuracy).padEnd(7)}  ${pct(pm.accuracy)}`);
  console.log(`false-alarm   ${pct(sm.fpr).padEnd(7)}  ${pct(pm.fpr)}   <- wrongly flagged sound claims`);

  const out = { model: MODEL, n: N, count: items.length, single: { ...single, ...sm }, panel: { ...panel, ...pm }, rows };
  mkdirSync(join(HERE, 'results'), { recursive: true });
  const file = join(HERE, 'results', `eval-${MODEL.replace(/[^a-z0-9]+/gi, '-')}-n${N}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`\nsaved ${file}`);
}

function tally(c: Confusion, shouldFlag: boolean, didFlag: boolean) {
  if (shouldFlag && didFlag) c.tp++;
  else if (shouldFlag && !didFlag) c.fn++;
  else if (!shouldFlag && didFlag) c.fp++;
  else c.tn++;
}

main().catch((e) => {
  console.error('eval failed:', (e as Error).message);
  process.exit(1);
});
