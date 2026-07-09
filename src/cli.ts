#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { Command } from 'commander';
import { OpenRouterClient } from './llm/openrouter.js';
import { runPanels } from './engine.js';
import { pickLenses, resolveLenses } from './lenses.js';
import { claimTarget, diffTarget, parseFindings } from './targets.js';
import { prepareDiff, DEFAULT_DIFF_MAX_BYTES } from './diff.js';
import { renderResult, renderSummary } from './render.js';
import type { RefuteConfig, Target } from './types.js';

const DEFAULT_MODEL = process.env.REFUTE_MODEL ?? 'anthropic/claude-sonnet-4.6';
const DEFAULT_REFUTERS = 5;

interface CliOpts {
  refuters: string;
  lenses?: string;
  model: string;
  models?: string;
  threshold?: string;
  concurrency: string;
  pr?: string;
  findings?: string;
  maxDiffBytes: string;
  skepticPrior: boolean;
  json: boolean;
  fail: boolean;
  color: boolean;
}

function readSource(path: string): string {
  if (path === '-') return readFileSync(0, 'utf8');
  return readFileSync(path, 'utf8');
}

async function main(): Promise<void> {
  const program = new Command();
  program
    .name('refute')
    .description(
      'An adversarial verification panel: independent skeptics try to refute a claim, a PR diff, or a finding.',
    )
    .argument('[claim...]', 'claim text to scrutinize (or use --pr / --findings)')
    .option('-n, --refuters <n>', 'number of refuters when no explicit --lenses', String(DEFAULT_REFUTERS))
    .option('--lenses <ids>', 'comma-separated lens ids (correctness,evidence,edgecases,security,consistency,feasibility)')
    .option('-m, --model <model>', 'OpenRouter model id', DEFAULT_MODEL)
    .option('--models <ids>', 'comma-separated model ids — refuters round-robin across them (real diversity: different models, not just different lenses)')
    .option('--threshold <n>', 'votes needed to declare refuted (default: majority)')
    .option('-c, --concurrency <n>', 'max concurrent LLM calls', '5')
    .option('--pr <file>', 'review a PR/diff file ("-" for stdin)')
    .option('--max-diff-bytes <n>', 'byte budget for --pr diffs (truncated on file boundaries)', String(DEFAULT_DIFF_MAX_BYTES))
    .option('--findings <file>', 'review a findings file (JSON array/object or one claim per line)')
    .option('--no-skeptic-prior', 'do not lean refuted when uncertain')
    .option('--json', 'output machine-readable JSON', false)
    .option('--no-fail', 'always exit 0 (do not fail the build on a refutation)')
    .option('--no-color', 'disable ANSI color')
    .showHelpAfterError();

  program.parse();
  const opts = program.opts<CliOpts>();
  const claimWords = program.args;

  // resolve lenses
  const lenses = opts.lenses
    ? resolveLenses(opts.lenses)
    : pickLenses(parseInt(opts.refuters, 10) || DEFAULT_REFUTERS);

  // resolve targets
  const targets: Target[] = [];
  if (opts.pr) {
    const prep = prepareDiff(readSource(opts.pr), {
      maxBytes: parseInt(opts.maxDiffBytes, 10) || DEFAULT_DIFF_MAX_BYTES,
    });
    if (prep.droppedFiles.length > 0) {
      process.stderr.write(
        `refute: excluded ${prep.droppedFiles.length} lockfile/generated file(s) from the diff: ${prep.droppedFiles.join(', ')}\n`,
      );
    }
    if (prep.truncated) {
      process.stderr.write(
        'refute: diff truncated to fit --max-diff-bytes — omitted files are NOT reviewed\n',
      );
    }
    targets.push(diffTarget(prep.diff, opts.pr === '-' ? 'stdin diff' : opts.pr));
  }
  if (opts.findings) targets.push(...parseFindings(readSource(opts.findings)));
  if (claimWords.length > 0) targets.push(claimTarget(claimWords.join(' ')));

  if (targets.length === 0) {
    // exit 2, not commander's default 1 — in our contract 1 means "refuted".
    program.error('nothing to review — pass a claim, --pr <file>, or --findings <file>', { exitCode: 2 });
  }

  const config: RefuteConfig = {
    lenses,
    model: opts.model,
    models: opts.models
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    threshold: opts.threshold ? parseInt(opts.threshold, 10) : undefined,
    skepticPrior: opts.skepticPrior,
    concurrency: parseInt(opts.concurrency, 10) || 5,
  };

  let client;
  try {
    // REFUTE_API_KEY + REFUTE_BASE_URL drive any OpenAI-compatible provider
    // (Gemini, Anthropic compat, local models) without an OpenRouter account.
    client = new OpenRouterClient({
      apiKey: process.env.REFUTE_API_KEY ?? process.env.OPENROUTER_API_KEY,
      baseUrl: process.env.REFUTE_BASE_URL,
    });
  } catch (e) {
    // a missing key means the panel could not run: exit 2, never 1 ("refuted").
    program.error((e as Error).message, { exitCode: 2 });
    return;
  }

  const results = await runPanels(client, targets, config);

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  } else {
    const useColor = opts.color && process.stdout.isTTY === true;
    for (const r of results) process.stdout.write(`${renderResult(r, useColor)}\n\n`);
    if (results.length > 1) process.stdout.write(`${renderSummary(results, useColor)}\n`);
  }

  // Exit codes (CI-friendly, fail loudly — never pass silently on a non-result):
  //   0 = all survived · 1 = something refuted · 2 = inconclusive (panel could not run)
  const anyRefuted = results.some((r) => r.outcome === 'refuted');
  const anyInconclusive = results.some((r) => r.outcome === 'inconclusive');
  let code = 0;
  if (opts.fail) {
    if (anyRefuted) code = 1;
    else if (anyInconclusive) code = 2;
  }
  // exitCode (not process.exit) so piped stdout — `refute --json | jq` — flushes fully.
  process.exitCode = code;
}

main().catch((e) => {
  process.stderr.write(`refute: ${(e as Error).message}\n`);
  process.exitCode = 2;
});
