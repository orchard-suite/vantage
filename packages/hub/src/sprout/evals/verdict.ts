/**
 * How a judge's reply is read. The judge is asked to end with one line,
 * PASS, or FAIL: and the reason. A model sometimes gives the verdict
 * first and its reason after, so the verdict is the last line that opens
 * with one of the two words, and a line with no reason of its own takes
 * the words after it.
 */
export interface Verdict {
  readonly pass: boolean;
  readonly why: string;
}

const LINE = /^\**(PASS|FAIL)\b\**:?\s*(.*)$/;

/** The verdict a judge's reply holds, or none when no line opens with PASS or FAIL. */
export function verdictOf(reply: string): Verdict | undefined {
  const lines = reply.trim().split('\n').map((l) => l.trim());
  const at = lines.findLastIndex((l) => LINE.test(l));
  const hit = at < 0 ? null : LINE.exec(lines[at]!);
  if (!hit) return undefined;
  const after = lines.slice(at + 1).filter(Boolean).join(' ');
  return { pass: hit[1] === 'PASS', why: hit[2] || after || hit[1]! };
}
