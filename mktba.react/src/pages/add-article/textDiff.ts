/** One run of a word diff: text both versions share, or text only the old or only the new one has. */
export type DiffPart = { kind: 'same' | 'removed' | 'added'; text: string };

/** Above this many token pairs the diff gives up on detail and shows the whole text as replaced. */
const MAX_CELLS = 2_000_000;

const tokenize = (text: string): string[] => text.match(/\s+|[^\s]+/g) ?? [];

const push = (parts: DiffPart[], kind: DiffPart['kind'], text: string) => {
  const last = parts[parts.length - 1];
  if (last?.kind === kind) {
    last.text += text;
  } else {
    parts.push({ kind, text });
  }
};

/**
 * E-17 (#147): the change from `before` to `after`, word by word (a longest common subsequence of
 * words and the whitespace between them), so the admin sees what the AI changed before applying it.
 */
export const diffWords = (before: string, after: string): DiffPart[] => {
  if (before === after) {
    return before ? [{ kind: 'same', text: before }] : [];
  }

  const a = tokenize(before);
  const b = tokenize(after);
  if (a.length * b.length > MAX_CELLS) {
    return [
      ...(before ? [{ kind: 'removed' as const, text: before }] : []),
      ...(after ? [{ kind: 'added' as const, text: after }] : []),
    ];
  }

  // lengths[i][j]: the longest common subsequence of a[i..] and b[j..].
  const width = b.length + 1;
  const lengths = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] =
        a[i] === b[j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }

  const parts: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push(parts, 'same', a[i]);
      i += 1;
      j += 1;
    } else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) {
      push(parts, 'removed', a[i]);
      i += 1;
    } else {
      push(parts, 'added', b[j]);
      j += 1;
    }
  }
  for (; i < a.length; i += 1) push(parts, 'removed', a[i]);
  for (; j < b.length; j += 1) push(parts, 'added', b[j]);
  return parts;
};
