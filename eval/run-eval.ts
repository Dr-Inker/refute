/**
 * refute eval v2 — does an adversarial panel catch more bad claims than a single reviewer,
 * and at what cost?
 *
 * Three arms, run sequentially over the labeled dataset (items concurrent within an arm):
 *   - single : one neutral reviewer call ("is this true or flawed?")
 *   - panel  : the full refute panel, one model (N skeptics + aggregation)
 *   - hetero : the refute panel round-robined across DIFFERENT models — lens diversity
 *              is not model diversity; this arm tests whether real diversity helps.
 *
 * Providers are routed by model-id prefix:
 *   gemini-* -> Google OpenAI-compat (GEMINI_API_KEY)
 *   claude-* -> Anthropic OpenAI-compat (ANTHROPIC_API_KEY)
 *   otherwise -> OpenRouter (OPENROUTER_API_KEY)
 *
 * env:
 *   REFUTE_EVAL_SINGLE       single-arm model          (default gemini-2.5-flash)
 *   REFUTE_EVAL_PANEL        same-model panel model    (default = REFUTE_EVAL_SINGLE)
 *   REFUTE_EVAL_HETERO       comma models for hetero   (default flash+haiku when both keys present; set to "skip" to disable)
 *   REFUTE_N                 panel size                (default 5)
 *   REFUTE_EVAL_CONCURRENCY  items in flight per arm   (default 3)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { OpenRouterClient } from '../src/llm/openrouter.js';
import type { LLMUsage } from '../src/llm/openrouter.js';
import { runPanel } from '../src/engine.js';
import { pickLenses, LENSES } from '../src/lenses.js';
import { claimTarget } from '../src/targets.js';
import { parseVerdict } from '../src/prompt.js';
import { mapWithConcurrency } from '../src/concurrency.js';
import type { LLMClient, LLMRequest } from '../src/llm/client.js';
import type { RefuteConfig } from '../src/types.js';

const HERE = dirname(fileURLToPath(import.meta.url));

interface Item {
  id: string;
  domain: string;
  label: 'true' | 'false';
  claim: string;
  /** 'easy' (v1 set: any modern model aces these solo) or 'hard' (built for headroom). */
  difficulty?: 'easy' | 'hard';
}
interface Confusion { tp: number; fp: number; tn: number; fn: number }

// ---------- provider routing ----------

interface Route { match: (model: string) => boolean; client: OpenRouterClient; name: string }

function buildRoutes(): Route[] {
  const routes: Route[] = [];
  if (process.env.GEMINI_API_KEY) {
    routes.push({
      name: 'gemini',
      match: (m) => m.startsWith('gemini'),
      client: new OpenRouterClient({
        apiKey: process.env.GEMINI_API_KEY,
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      }),
    });
  }
  if (process.env.ANTHROPIC_API_KEY) {
    routes.push({
      name: 'anthropic',
      match: (m) => m.startsWith('claude'),
      client: new OpenRouterClient({
        apiKey: process.env.ANTHROPIC_API_KEY,
        baseUrl: 'https://api.anthropic.com/v1',
      }),
    });
  }
  if (process.env.OPENROUTER_API_KEY) {
    routes.push({
      name: 'openrouter',
      match: () => true,
      client: new OpenRouterClient({ apiKey: process.env.OPENROUTER_API_KEY }),
    });
  }
  if (routes.length === 0) {
    console.error('eval: set GEMINI_API_KEY, ANTHROPIC_API_KEY, and/or OPENROUTER_API_KEY.');
    process.exit(1);
  }
  return routes;
}

class RoutingClient implements LLMClient {
  constructor(private readonly routes: Route[]) {}
  async complete(req: LLMRequest): Promise<string> {
    const route = this.routes.find((r) => r.match(req.model));
    if (!route) throw new Error(`no provider available for model "${req.model}"`);
    return route.client.complete(req);
  }
  usage(): LLMUsage {
    return this.routes.reduce(
      (acc, r) => ({
        calls: acc.calls + r.client.usage.calls,
        promptTokens: acc.promptTokens + r.client.usage.promptTokens,
        completionTokens: acc.completionTokens + r.client.usage.completionTokens,
      }),
      { calls: 0, promptTokens: 0, completionTokens: 0 },
    );
  }
  canServe(model: string): boolean {
    return this.routes.some((r) => r.match(model));
  }
}

// ---------- arms ----------

/** Single neutral reviewer (v1-identical prompt for comparability): true = flags the claim. */
async function singleAgent(client: LLMClient, model: string, claim: string): Promise<boolean> {
  const system =
    'You are a careful, neutral reviewer. Decide whether the following claim is TRUE and sound, or FALSE/flawed. ' +
    'Respond ONLY with JSON: {"refuted": <true if the claim is false or flawed>, "confidence": <0..1>, "reasoning": "<why>"}.';
  try {
    const raw = await client.complete({ system, user: `Claim:\n${claim}`, model });
    return parseVerdict(raw, LENSES.correctness!).refuted;
  } catch {
    return false;
  }
}

interface ArmRow { id: string; flagged: boolean; outcome?: string; killShot?: string; ms: number }
interface ArmStats {
  name: string;
  models: string[];
  rows: ArmRow[];
  usage: LLMUsage;
  wallMs: number;
  medianItemMs: number;
}

async function runArm(
  name: string,
  models: string[],
  client: RoutingClient,
  items: Item[],
  concurrency: number,
  fn: (item: Item) => Promise<Omit<ArmRow, 'id' | 'ms'>>,
): Promise<ArmStats> {
  const before = client.usage();
  const t0 = Date.now();
  const rows = await mapWithConcurrency(items, concurrency, async (item) => {
    const s = Date.now();
    const r = await fn(item);
    return { id: item.id, ...r, ms: Date.now() - s };
  });
  const after = client.usage();
  const sorted = rows.map((r) => r.ms).sort((a, b) => a - b);
  return {
    name,
    models,
    rows,
    usage: {
      calls: after.calls - before.calls,
      promptTokens: after.promptTokens - before.promptTokens,
      completionTokens: after.completionTokens - before.completionTokens,
    },
    wallMs: Date.now() - t0,
    medianItemMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
  };
}

// ---------- metrics ----------

function metrics(c: Confusion) {
  const total = c.tp + c.fp + c.tn + c.fn;
  const recall = c.tp + c.fn === 0 ? 0 : c.tp / (c.tp + c.fn);
  const precision = c.tp + c.fp === 0 ? 0 : c.tp / (c.tp + c.fp);
  const accuracy = total === 0 ? 0 : (c.tp + c.tn) / total;
  const fpr = c.fp + c.tn === 0 ? 0 : c.fp / (c.fp + c.tn);
  return { recall, precision, accuracy, fpr };
}

function tally(c: Confusion, shouldFlag: boolean, didFlag: boolean) {
  if (shouldFlag && didFlag) c.tp++;
  else if (shouldFlag && !didFlag) c.fn++;
  else if (!shouldFlag && didFlag) c.fp++;
  else c.tn++;
}

function confusionFor(items: Item[], rows: ArmRow[], subset?: (i: Item) => boolean): Confusion {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const c: Confusion = { tp: 0, fp: 0, tn: 0, fn: 0 };
  for (const it of items) {
    if (subset && !subset(it)) continue;
    const row = byId.get(it.id);
    if (!row) continue;
    tally(c, it.label === 'false', row.flagged);
  }
  return c;
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

// ---------- main ----------

async function main() {
  const raw = JSON.parse(readFileSync(join(HERE, 'dataset.json'), 'utf8')) as { items: Item[] };
  const items = raw.items;
  const hard = (i: Item) => i.difficulty === 'hard';
  const nHard = items.filter(hard).length;

  const SINGLE = process.env.REFUTE_EVAL_SINGLE ?? 'gemini-2.5-flash';
  const PANEL = process.env.REFUTE_EVAL_PANEL ?? SINGLE;
  const N = parseInt(process.env.REFUTE_N ?? '5', 10);
  const CONCURRENCY = parseInt(process.env.REFUTE_EVAL_CONCURRENCY ?? '3', 10);

  const client = new RoutingClient(buildRoutes());

  let heteroModels: string[] = [];
  const heteroEnv = process.env.REFUTE_EVAL_HETERO;
  if (heteroEnv !== 'skip') {
    heteroModels = (heteroEnv ?? 'gemini-2.5-flash,claude-haiku-4-5-20251001')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((m) => client.canServe(m));
    if (new Set(heteroModels).size < 2) heteroModels = []; // hetero needs real diversity
  }

  console.log(
    `refute eval v2 · ${items.length} claims (${nHard} hard) · N=${N}\n` +
      `  single: ${SINGLE}\n  panel : ${PANEL}\n  hetero: ${heteroModels.join(' + ') || '(skipped)'}\n`,
  );

  const panelCfg = (models?: string[]): RefuteConfig => ({
    lenses: pickLenses(N),
    model: PANEL,
    models,
    skepticPrior: true,
    concurrency: N,
  });

  const arms: ArmStats[] = [];
  arms.push(
    await runArm('single', [SINGLE], client, items, CONCURRENCY, async (it) => ({
      flagged: await singleAgent(client, SINGLE, it.claim),
    })),
  );
  console.log('single arm done.');
  arms.push(
    await runArm('panel', [PANEL], client, items, CONCURRENCY, async (it) => {
      const p = await runPanel(client, claimTarget(it.claim), panelCfg());
      return { flagged: p.outcome === 'refuted', outcome: p.outcome, killShot: p.killShot };
    }),
  );
  console.log('panel arm done.');
  if (heteroModels.length >= 2) {
    arms.push(
      await runArm('hetero', heteroModels, client, items, CONCURRENCY, async (it) => {
        const p = await runPanel(client, claimTarget(it.claim), panelCfg(heteroModels));
        return { flagged: p.outcome === 'refuted', outcome: p.outcome, killShot: p.killShot };
      }),
    );
    console.log('hetero arm done.');
  }

  // ---- report ----
  console.log('\n=== results ===');
  const header = ['metric', ...arms.map((a) => a.name.padEnd(8))].join('  ');
  console.log(header);
  const line = (label: string, f: (a: ArmStats) => string) =>
    console.log([label.padEnd(22), ...arms.map((a) => f(a).padEnd(8))].join('  '));

  const overall = arms.map((a) => metrics(confusionFor(items, a.rows)));
  const hardM = arms.map((a) => metrics(confusionFor(items, a.rows, hard)));
  line('recall (all)', (a) => pct(overall[arms.indexOf(a)]!.recall));
  line('precision (all)', (a) => pct(overall[arms.indexOf(a)]!.precision));
  line('accuracy (all)', (a) => pct(overall[arms.indexOf(a)]!.accuracy));
  line('false-alarm (all)', (a) => pct(overall[arms.indexOf(a)]!.fpr));
  if (nHard > 0) {
    line('recall (hard)', (a) => pct(hardM[arms.indexOf(a)]!.recall));
    line('false-alarm (hard)', (a) => pct(hardM[arms.indexOf(a)]!.fpr));
    line('accuracy (hard)', (a) => pct(hardM[arms.indexOf(a)]!.accuracy));
  }
  line('LLM calls', (a) => String(a.usage.calls));
  line('prompt tokens', (a) => String(a.usage.promptTokens));
  line('completion tokens', (a) => String(a.usage.completionTokens));
  line('wall time', (a) => `${(a.wallMs / 1000).toFixed(0)}s`);
  line('median item latency', (a) => `${(a.medianItemMs / 1000).toFixed(1)}s`);

  // per-item disagreement dump: where the panel and the single reviewer differ is the story.
  const single = arms[0]!;
  const singleBy = new Map(single.rows.map((r) => [r.id, r]));
  for (const arm of arms.slice(1)) {
    const wins: string[] = [];
    const losses: string[] = [];
    for (const it of items) {
      const s = singleBy.get(it.id)!;
      const p = arm.rows.find((r) => r.id === it.id)!;
      const shouldFlag = it.label === 'false';
      if (p.flagged === shouldFlag && s.flagged !== shouldFlag) wins.push(it.id);
      if (p.flagged !== shouldFlag && s.flagged === shouldFlag) losses.push(it.id);
    }
    console.log(`\n${arm.name} vs single — panel right/single wrong: ${wins.length ? wins.join(', ') : '(none)'}`);
    console.log(`${arm.name} vs single — panel wrong/single right: ${losses.length ? losses.join(', ') : '(none)'}`);
  }

  const out = {
    when: new Date().toISOString(),
    n: N,
    count: items.length,
    hardCount: nHard,
    arms: arms.map((a, i) => ({
      name: a.name,
      models: a.models,
      overall: { ...confusionFor(items, a.rows), ...overall[i] },
      hard: { ...confusionFor(items, a.rows, hard), ...hardM[i] },
      usage: a.usage,
      wallMs: a.wallMs,
      medianItemMs: a.medianItemMs,
      rows: a.rows,
    })),
  };
  mkdirSync(join(HERE, 'results'), { recursive: true });
  const file = join(HERE, 'results', `evalv2-n${N}-${items.length}claims.json`);
  writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`\nsaved ${file}`);
}

main().catch((e) => {
  console.error('eval failed:', (e as Error).message);
  process.exit(1);
});
