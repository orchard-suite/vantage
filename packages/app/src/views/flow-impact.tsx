/**
 * What saving a flow would touch (VAN-3179 point 6), drawn under the editor
 * as a person edits: the items it moves out of a stage it takes away, the
 * items it would strand, and each board, list default, or saved query that
 * names what it takes away. A save with any of the last two is refused, so
 * the list says what to change first.
 */
import type { KindImpact } from '../../../hub/src/setup/impact.ts';

const items = (n: number): string => `${n} item${n === 1 ? '' : 's'}`;

/** Whether a save of this path would be refused for what it touches. */
export const blocks = (i: KindImpact | undefined): boolean => !!i && (i.stranded.length > 0 || i.breaks.length > 0);

export function FlowImpact({ impact: i }: { readonly impact: KindImpact | undefined }) {
  if (!i || (!i.moves.length && !i.stranded.length && !i.breaks.length)) return null;
  return (
    <section className="fl-impact" aria-labelledby="fl-impact-h" role="status">
      <h3 id="fl-impact-h">{blocks(i) ? 'Saving is blocked until you change these' : 'What saving changes'}</h3>
      <ul>
        {i.moves.map((m) => (
          <li key={`m-${m.state}`}>
            {items(m.items)} in <b>{m.text}</b> move to <b>{m.toText}</b> ({m.keys.join(', ')}
            {m.items > m.keys.length ? ', and more' : ''}).
          </li>
        ))}
        {i.stranded.map((s) => (
          <li key={`s-${s.state}`} className="bad">
            {items(s.items)} still stand in <b>{s.text}</b> ({s.keys.join(', ')}
            {s.items > s.keys.length ? ', and more' : ''}). Move them out first.
          </li>
        ))}
        {i.breaks.map((b) => (
          <li key={`b-${b.href}-${b.name}`} className="bad">
            The {b.what}{' '}
            <a className="link" href={b.href}>
              {b.name}
            </a>{' '}
            breaks: {b.why}.
          </li>
        ))}
      </ul>
    </section>
  );
}
