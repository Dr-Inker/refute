/** An angle of attack a refuter takes. */
export interface Lens {
  id: string;
  name: string;
  /** What this skeptic is specifically told to attack. */
  instruction: string;
}

export type TargetKind = 'claim' | 'diff' | 'finding';

/** The thing under scrutiny. */
export interface Target {
  kind: TargetKind;
  /** Short human label for output. */
  label: string;
  /** The actual content to scrutinize. */
  content: string;
  /** Optional surrounding context (not itself under attack). */
  context?: string;
}

/**
 * Severity of the worst flaw a refuter found through its lens.
 * Only `fatal`/`major` count as a refutation — `minor` nitpicks and `none` do not.
 * This is what keeps a panel of skeptics from refuting perfectly sound claims.
 */
export type Severity = 'fatal' | 'major' | 'minor' | 'none';

/** One refuter's structured verdict. */
export interface RefuterVerdict {
  lens: string;
  lensName: string;
  /** worst-flaw severity through this lens. */
  severity: Severity;
  /** true = a MATERIAL flaw (severity fatal/major). Derived from severity. */
  refuted: boolean;
  /** 0..1 confidence in the call. */
  confidence: number;
  reasoning: string;
  /** The single strongest concrete objection, when refuted. */
  killShot?: string;
  /** The model that produced (or failed to produce) this verdict. */
  model?: string;
  /** Set when the call errored or could not be parsed (vote is excluded). */
  error?: string;
}

export type Outcome = 'refuted' | 'survived' | 'inconclusive';

/** Aggregated panel result for one target. */
export interface PanelResult {
  target: Target;
  outcome: Outcome;
  /** refuters that voted refuted (excluding errored). */
  refutedVotes: number;
  /** valid (non-errored) verdicts. */
  validVotes: number;
  /** total refuters dispatched. */
  total: number;
  /** 0..1 confidence-weighted refutation score. */
  score: number;
  /** strongest kill shot across refuting verdicts. */
  killShot?: string;
  verdicts: RefuterVerdict[];
}

export interface RefuteConfig {
  /** lenses to use; one refuter per lens. */
  lenses: Lens[];
  /** provider model id. */
  model: string;
  /**
   * Optional heterogeneous panel: refuter i runs on models[i % models.length], overriding
   * `model`. Lens diversity is not model diversity — a single model's blind spots are
   * correlated across all its refuters; mixing models is the defense.
   */
  models?: string[];
  /** votes needed to declare refuted; default = majority of valid votes. */
  threshold?: number;
  /** when uncertain, lean refuted. default true. */
  skepticPrior: boolean;
  /** max concurrent LLM calls. */
  concurrency: number;
}
