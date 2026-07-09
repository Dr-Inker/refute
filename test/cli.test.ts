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
