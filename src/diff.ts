/**
 * Diff preparation for --pr mode: a raw PR diff is unbounded, attacker-adjacent input.
 * Before it reaches the panel we (1) drop lockfiles/generated files that carry tokens but
 * no review signal, and (2) truncate to a byte budget on FILE boundaries — a mid-hunk cut
 * would hand the model a syntactically broken diff. Pure and unit-tested.
 */

export interface DiffPrepOptions {
  /** byte budget for the prepared diff; default 200 kB (~50k tokens). */
  maxBytes?: number;
}

export interface DiffPrepResult {
  diff: string;
  /** paths excluded as lockfile/generated noise. */
  droppedFiles: string[];
  /** true when file chunks were omitted to fit the byte budget. */
  truncated: boolean;
}

export const DEFAULT_DIFF_MAX_BYTES = 200_000;

/** Paths whose diffs carry no review signal but plenty of tokens. */
const EXCLUDED_PATH =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|composer\.lock|Gemfile\.lock|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum)$|(^|\/)node_modules\/|\.min\.(js|css)$|\.map$/;

const FILE_HEADER = /^diff --git a\/(.*) b\/(.*)$/;

interface FileChunk {
  path: string;
  altPath: string;
  text: string;
}

function splitDiff(raw: string): { preamble: string; chunks: FileChunk[] } {
  const preambleLines: string[] = [];
  const chunks: FileChunk[] = [];
  let current: FileChunk | null = null;
  for (const line of raw.split('\n')) {
    const m = FILE_HEADER.exec(line);
    if (m) {
      current = { path: m[1]!, altPath: m[2]!, text: line };
      chunks.push(current);
    } else if (current) {
      current.text += `\n${line}`;
    } else {
      preambleLines.push(line);
    }
  }
  return { preamble: preambleLines.join('\n'), chunks };
}

export function prepareDiff(raw: string, opts: DiffPrepOptions = {}): DiffPrepResult {
  const maxBytes = opts.maxBytes ?? DEFAULT_DIFF_MAX_BYTES;
  const { preamble, chunks } = splitDiff(raw);

  const droppedFiles: string[] = [];
  const kept: FileChunk[] = [];
  for (const c of chunks) {
    // renames: excluded if EITHER side matches (a lockfile renamed is still a lockfile).
    if (EXCLUDED_PATH.test(c.path) || EXCLUDED_PATH.test(c.altPath)) droppedFiles.push(c.path);
    else kept.push(c);
  }

  const parts: string[] = [];
  let size = 0;
  if (preamble.trim().length > 0) {
    parts.push(preamble);
    size += preamble.length;
  }

  let omitted = 0;
  for (const c of kept) {
    if (omitted === 0 && size + c.text.length + 1 <= maxBytes) {
      parts.push(c.text);
      size += c.text.length + 1;
    } else {
      omitted++;
    }
  }

  const truncated = omitted > 0;
  if (truncated) {
    // the model MUST know the diff is partial, or its verdict is silently unsound.
    parts.push(`[refute: diff truncated — ${omitted} more file(s) omitted to fit the ${maxBytes}-byte budget]`);
  }

  return { diff: parts.join('\n'), droppedFiles, truncated };
}
