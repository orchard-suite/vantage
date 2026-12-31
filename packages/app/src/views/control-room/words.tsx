/** Written instructions as a person skims them: their headings and lines, the first few until the rest is asked for. */
import { useMemo, useState } from 'react';
import { n } from './meter.tsx';

interface Line {
  readonly head: boolean;
  readonly text: string;
}
const FIRST = 260;
const plain = (s: string): string => s.replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();

/** The text a line at a time: a heading, or a paragraph with its wrapped lines joined, or one point of a list. */
export function linesOfWords(text: string): readonly Line[] {
  const out: { head: boolean; text: string }[] = [];
  let open = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const head = /^#{1,6}\s+(.*)$/.exec(line);
    const point = /^(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (!line || /^(?:---+|```.*)$/.test(line)) open = false;
    else if (head) {
      out.push({ head: true, text: plain(head[1]!) });
      open = false;
    } else if (point || !open) {
      out.push({ head: false, text: point ? `• ${plain(point[1]!)}` : plain(line) });
      open = true;
    } else out.at(-1)!.text += ` ${plain(line)}`;
  }
  return out;
}

function first(lines: readonly Line[]): readonly Line[] {
  const out: Line[] = [];
  let left = FIRST;
  for (const l of lines) {
    if (left <= 0) break;
    out.push(l.text.length > left && !l.head ? { ...l, text: `${l.text.slice(0, left).replace(/\s+\S*$/, '')}…` } : l);
    left -= l.text.length;
  }
  while (out.at(-1)?.head) out.pop();
  return out;
}

export function Words({ text, all: whole, unit = '' }: { readonly text: string; /** Shows it whole from the start. */ readonly all?: true; /** What the count on the button counts. */ readonly unit?: string }) {
  const [all, setAll] = useState(!!whole);
  const lines = useMemo(() => linesOfWords(text), [text]);
  const some = useMemo(() => first(lines), [lines]);
  const shown = all ? lines : some;
  return (
    <div className="wd">
      {shown.map((l, i) => (l.head ? <b key={i}>{l.text}</b> : <p key={i}>{l.text}</p>))}
      {!all && some.at(-1) !== lines.at(-1) ? (
        <button type="button" className="lnk" onClick={() => setAll(true)}>
          Show all {n(text.length)}
          {unit}
        </button>
      ) : null}
    </div>
  );
}
