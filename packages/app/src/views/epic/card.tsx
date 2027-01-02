/**
 * What an epic's squares stand for, where the pointer rests on them or the
 * keyboard reaches them (VAN-3181): its whole title, where it stands, and
 * the exact parts that tie it to the epic in view.
 */
import { useEffect } from 'react';
import type { EpicNode } from '../../../../hub/src/web/epic-graph.ts';
import { useRestCard } from '../../kit/rest-card.ts';
import { STANDS } from './plan.ts';
import type { Fit } from './route.tsx';

/** How many of the parts between two epics are named before the rest are counted. */
const NAMED = 3;

const find = (t: Element): { readonly what: string; readonly el: Element } | null => {
  const el = t.closest?.<HTMLElement>('[data-epic]');
  return el ? { what: el.dataset['epic']!, el } : null;
};

/** Where it stands, in a word or two. */
function standsOf(n: EpicNode): string {
  if (!n.parts.length) return STANDS[n.state].toLowerCase();
  if (n.state === 'shipped') return 'shipped';
  return n.moving || n.parts.includes('working') ? 'building' : n.parts.includes('shipped') ? 'paused' : 'not started';
}

export function EpicCard({ fit }: { readonly fit: Fit }) {
  const { over, card, open, close } = useRestCard(find, '.em-card', 'middle');
  useEffect(() => {
    const focus = (e: FocusEvent): void => {
      const t = e.target as Element;
      const found = t.matches?.(':focus-visible') ? find(t) : null;
      if (found) open(found.what, found.el);
      else close();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('focusin', focus);
    document.addEventListener('keydown', key);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('focusin', focus);
      document.removeEventListener('keydown', key);
      document.removeEventListener('pointerdown', close);
    };
  }, [open, close]);
  const n = over ? fit.known.get(over.what) : undefined;
  if (!n) return null;
  const { route, graph } = fit;
  const needs = n.key === route.here ? undefined : route.needs[n.key];
  const shipped = n.parts.filter((x) => x === 'shipped').length;
  return (
    <div className="em-card" ref={card} role="tooltip">
      <b>{n.title}</b>
      <p>
        {n.program}, {standsOf(n)}
        {n.parts.length ? `, ${shipped} of ${n.parts.length} parts shipped` : null}
      </p>
      {needs ? (
        <>
          <h4>{needs.ours ? 'This epic needs' : 'It needs, from this epic'}</h4>
          <ul>
            {needs.rows.slice(0, NAMED).map((x) => (
              <li key={x.title}>
                <i className={x.done ? 'shipped' : 'later'} aria-hidden="true" />
                <span>
                  {x.title}
                  {x.done ? <span className="sr-only">, shipped</span> : null}
                </span>
              </li>
            ))}
            {needs.rows.length > NAMED ? <li className="more">{needs.rows.length - NAMED} more</li> : null}
          </ul>
        </>
      ) : n.key !== route.here && graph.path.has(n.key) ? (
        <p>{graph.up.has(n.key) ? 'Comes before this epic, through other work.' : 'Comes after this epic, through other work.'}</p>
      ) : null}
    </div>
  );
}
