export type {
  Lens,
  Target,
  TargetKind,
  Severity,
  RefuterVerdict,
  Outcome,
  PanelResult,
  RefuteConfig,
} from './types.js';

export { runPanel, runPanels } from './engine.js';
export { aggregate } from './aggregate.js';
export { LENSES, DEFAULT_LENS_ORDER, pickLenses, resolveLenses } from './lenses.js';
export { buildRefuterPrompt, parseVerdict, extractJson } from './prompt.js';
export { claimTarget, diffTarget, parseFindings, truncate } from './targets.js';
export { prepareDiff, DEFAULT_DIFF_MAX_BYTES } from './diff.js';
export type { DiffPrepOptions, DiffPrepResult } from './diff.js';
export { renderResult, renderSummary } from './render.js';
export { mapWithConcurrency } from './concurrency.js';

export type { LLMClient, LLMRequest } from './llm/client.js';
export { OpenRouterClient } from './llm/openrouter.js';
export type { OpenRouterOptions, LLMUsage } from './llm/openrouter.js';
export { MockClient, scriptedVerdicts } from './llm/mock.js';
export type { MockResponder } from './llm/mock.js';
