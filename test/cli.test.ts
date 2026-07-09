import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const TSX = join(HERE, '..', 'node_modules', '.bin', 'tsx');
const CLI = join(HERE, '..', 'src', 'cli.ts');

interface CliRun { code: number; stdout: string; stderr: string }

function runCli(args: string[], env: Record<string, string> = {}): Promise<CliRun> {
  return new Promise((resolve) => {
    execFile(
      TSX,
      [CLI, ...args],
      // OPENROUTER_API_KEY is blanked so tests never depend on (or spend) a real key.
      { env: { ...process.env, OPENROUTER_API_KEY: '', ...env }, timeout: 15_000 },
      (err, stdout, stderr) => {
        const code = err && typeof (err as NodeJS.ErrnoException).code === 'number'
          ? ((err as NodeJS.ErrnoException).code as unknown as number)
          : err
            ? 1
            : 0;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

// Exit-code contract: 0 = survived, 1 = refuted, 2 = the panel could not run.
// A missing key or a usage error is a NON-RESULT and must never look like a refutation (1).
describe('cli exit codes', () => {
  it('exits 2 when the API key is missing (panel cannot run)', async () => {
    const r = await runCli(['some claim to check']);
    expect(r.stderr).toMatch(/OPENROUTER_API_KEY/);
    expect(r.code).toBe(2);
  });

  it('exits 2 when there is nothing to review (usage error, not a refutation)', async () => {
    const r = await runCli([], { OPENROUTER_API_KEY: 'sk-or-fake' });
    expect(r.stderr).toMatch(/nothing to review/);
    expect(r.code).toBe(2);
  });
});

describe('cli provider env routing', () => {
  it('honors REFUTE_API_KEY + REFUTE_BASE_URL (full panel drive: dead endpoint → all error → quorum fails → inconclusive, exit 2)', async () => {
    const r = await runCli(['--json', 'water is wet'], {
      REFUTE_API_KEY: 'k',
      REFUTE_BASE_URL: 'http://127.0.0.1:9', // discard port: connection refused, no network leaves the box
    });
    expect(r.code).toBe(2);
    const results = JSON.parse(r.stdout);
    expect(results[0].outcome).toBe('inconclusive');
    expect(results[0].verdicts.every((v: { error?: string }) => v.error)).toBe(true);
  });
});

describe('cli --pr diff filtering', () => {
  it('reports excluded lockfiles on stderr (target prep runs before the key check → no network)', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'refute-cli-'));
    const diff = [
      'diff --git a/src/app.ts b/src/app.ts',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1 +1 @@',
      '-a',
      '+b',
      'diff --git a/package-lock.json b/package-lock.json',
      '--- a/package-lock.json',
      '+++ b/package-lock.json',
      '@@ -1 +1 @@',
      '-x',
      '+y',
    ].join('\n');
    const file = join(dir, 'pr.diff');
    writeFileSync(file, diff);
    const r = await runCli(['--pr', file]); // no key: exits 2 AFTER printing the exclusion notice
    expect(r.stderr).toMatch(/excluded 1 lockfile\/generated file/);
    expect(r.stderr).toMatch(/package-lock\.json/);
    expect(r.code).toBe(2);
  });
});
