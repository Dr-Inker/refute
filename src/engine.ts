import type { LLMClient } from './llm/client.js';
import type { PanelResult, RefuteConfig, RefuterVerdict, Target } from './types.js';
import { buildRefuterPrompt, parseVerdict } from './prompt.js';
import { aggregate } from './aggregate.js';
import { mapWithConcurrency } from './concurrency.js';

/**
 * Run the adversarial panel over a single target.
 * Each lens becomes one independent refuter; failures degrade to an error-verdict
 * (excluded from the vote) rather than tanking the whole panel.
 */
export async function runPanel(
  client: LLMClient,
  target: Target,
  config: RefuteConfig,
): Promise<PanelResult> {
  const models = config.models?.filter((m) => m.length > 0);
  const verdicts: RefuterVerdict[] = await mapWithConcurrency(
    config.lenses,
    config.concurrency,
    async (lens, i) => {
      const model = models && models.length > 0 ? models[i % models.length]! : config.model;
      const { system, user } = buildRefuterPrompt(target, lens, config.skepticPrior);
      try {
        const raw = await client.complete({ system, user, model });
        return { ...parseVerdict(raw, lens), model };
      } catch (e) {
        return {
          lens: lens.id,
          lensName: lens.name,
          severity: 'none',
          refuted: false,
          confidence: 0,
          reasoning: '',
          model,
          error: (e as Error).message,
        };
      }
    },
  );

  return aggregate(target, verdicts, config.lenses.length, config.threshold);
}

/** Run the panel over many targets (sequentially across targets; concurrent within each). */
export async function runPanels(
  client: LLMClient,
  targets: Target[],
  config: RefuteConfig,
): Promise<PanelResult[]> {
  const out: PanelResult[] = [];
  for (const target of targets) {
    out.push(await runPanel(client, target, config));
  }
  return out;
}
