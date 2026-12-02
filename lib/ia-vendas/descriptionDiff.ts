export type DescriptionPart = { kind: "equal" | "removed" | "added"; text: string };

// Keep words and their following whitespace together; retain punctuation and line breaks.
export function descriptionDiff(before: string, after: string): DescriptionPart[] {
  const oldWords = before.match(/\S+\s*|\s+/g) ?? [];
  const newWords = after.match(/\S+\s*|\s+/g) ?? [];
  const parts: DescriptionPart[] = [];
  const append = (kind: DescriptionPart["kind"], text: string) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };

  // Trim shared edges before computing the word-level longest common subsequence.
  let start = 0;
  while (start < oldWords.length && start < newWords.length && oldWords[start] === newWords[start]) {
    append("equal", oldWords[start++]);
  }
  let oldEnd = oldWords.length, newEnd = newWords.length;
  while (oldEnd > start && newEnd > start && oldWords[oldEnd - 1] === newWords[newEnd - 1]) {
    oldEnd--; newEnd--;
  }
  const a = oldWords.slice(start, oldEnd), b = newWords.slice(start, newEnd);
  // Bound work for unusually long descriptions.
  if ((a.length + 1) * (b.length + 1) > 250_000) {
    append("removed", a.join(""));
    append("added", b.join(""));
  } else {
    const width = b.length + 1;
    const lcs = new Uint32Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        lcs[i * width + j] = a[i] === b[j]
          ? 1 + lcs[(i + 1) * width + j + 1]
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        append("equal", a[i++]); j++;
      } else if (i < a.length && (j === b.length || lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) {
        append("removed", a[i++]);
      } else {
        append("added", b[j++]);
      }
    }
  }
  append("equal", oldWords.slice(oldEnd).join(""));
  return parts;
}
