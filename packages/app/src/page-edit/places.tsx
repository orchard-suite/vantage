/** Where a person and someone else changed the same lines of a page (VAN-3046): each place, both sides, and a pick. The rest was merged. */
import { useState } from 'react';
import { renderDoc } from '../../../render/src/doc.ts';
import type { MergePart } from '../../../hub/src/documents/page-edit.ts';

type Pick = 'mine' | 'theirs' | 'both';

/** The page once every place is picked. */
export const joined = (parts: readonly MergePart[], picks: ReadonlyMap<number, Pick>): string =>
  parts
    .map((p, i) => ('text' in p ? p.text : picks.get(i) === 'mine' ? p.mine : picks.get(i) === 'both' ? `${p.theirs}\n\n${p.mine}` : p.theirs))
    .join('\n');

export function Places({ parts, onPicked }: { readonly parts: readonly MergePart[]; readonly onPicked: (markdown: string) => void }) {
  const [picks, setPicks] = useState<ReadonlyMap<number, Pick>>(new Map());
  const places = parts.flatMap((p, i) => ('text' in p ? [] : [{ i, ...p }]));
  const side = (i: number, pick: Pick, name: string, text: string) => (
    <button type="button" className="pe-side" aria-pressed={picks.get(i) === pick} onClick={() => setPicks(new Map(picks).set(i, pick))}>
      <span className="pe-side-name">{name}</span>
      {text.trim() ? <span className="v-prose" dangerouslySetInnerHTML={{ __html: renderDoc('', text).html }} /> : <span className="pe-side-none">Taken out</span>}
    </button>
  );
  return (
    <section className="pe-places" aria-label="Places both of you changed">
      <p>
        Someone saved this page while you were editing. {places.length === 1 ? 'One place' : `${places.length} places`} changed on both sides. Pick what to keep.
      </p>
      {places.map((p) => (
        <div key={p.i} className="pe-place">
          {side(p.i, 'mine', 'Yours', p.mine)}
          {side(p.i, 'theirs', 'Theirs', p.theirs)}
          <button type="button" className="btn sm" aria-pressed={picks.get(p.i) === 'both'} onClick={() => setPicks(new Map(picks).set(p.i, 'both'))}>
            Keep both
          </button>
        </div>
      ))}
      <button type="button" className="btn sm primary" disabled={picks.size < places.length} onClick={() => onPicked(joined(parts, picks))}>
        Put them in the page
      </button>
    </section>
  );
}
