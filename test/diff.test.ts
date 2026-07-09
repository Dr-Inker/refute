import { describe, it, expect } from 'vitest';
import { prepareDiff } from '../src/diff.js';

function fileChunk(path: string, body = '+content'): string {
  return [
    `diff --git a/${path} b/${path}`,
    'index 1111111..2222222 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    '@@ -1 +1 @@',
    '-old',
    body,
  ].join('\n');
}

describe('prepareDiff', () => {
  it('passes a clean diff through untouched', () => {
    const raw = fileChunk('src/app.ts');
    const r = prepareDiff(raw);
    expect(r.diff).toBe(raw);
    expect(r.droppedFiles).toEqual([]);
    expect(r.truncated).toBe(false);
  });

  it('drops lockfiles and generated files, keeping real source', () => {
    const raw = [
      fileChunk('src/app.ts'),
      fileChunk('package-lock.json'),
      fileChunk('assets/vendor.min.js'),
      fileChunk('node_modules/dep/index.js'),
      fileChunk('README.md'),
    ].join('\n');
    const r = prepareDiff(raw);
    expect(r.diff).toContain('src/app.ts');
    expect(r.diff).toContain('README.md');
    expect(r.diff).not.toContain('package-lock.json');
    expect(r.diff).not.toContain('vendor.min.js');
    expect(r.diff).not.toContain('node_modules/');
    expect(r.droppedFiles).toEqual([
      'package-lock.json',
      'assets/vendor.min.js',
      'node_modules/dep/index.js',
    ]);
  });

  it('truncates on file boundaries to the byte budget and says so in the diff', () => {
    const big = fileChunk('src/big.ts', `+${'x'.repeat(500)}`);
    const raw = [fileChunk('src/first.ts'), big].join('\n');
    const r = prepareDiff(raw, { maxBytes: 200 });
    expect(r.truncated).toBe(true);
    expect(r.diff).toContain('src/first.ts');
    expect(r.diff).not.toContain('src/big.ts');
    // the model must be told the diff is partial, or its verdict is silently unsound
    expect(r.diff).toMatch(/truncated/i);
  });

  it('keeps any preamble before the first file chunk', () => {
    const raw = `Some header line\n${fileChunk('src/app.ts')}`;
    const r = prepareDiff(raw);
    expect(r.diff).toContain('Some header line');
    expect(r.diff).toContain('src/app.ts');
  });

  it('handles renames (a/ and b/ paths differ) — excluded if either side matches', () => {
    const raw = [
      'diff --git a/yarn.lock b/renamed.lock',
      'similarity index 100%',
      'rename from yarn.lock',
      'rename to renamed.lock',
    ].join('\n');
    const r = prepareDiff(raw);
    expect(r.droppedFiles).toEqual(['yarn.lock']);
    expect(r.diff).not.toContain('yarn.lock');
  });
});
