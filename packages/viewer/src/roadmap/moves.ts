/**
 * Your move (VAN-3166 point 6): every gate that waits on the reader, and
 * every builder that looks stuck, each with its act. A gate's act opens
 * where it is answered, reviewed, approved, ruled, or applied; a nudge
 * tells the stuck builder to say where it stands, as its person would.
 */
import type { ScheduleAct, ScheduleMove } from '@vantage/layout/core';
import { h } from '../dom.ts';

const ACT: Readonly<Record<ScheduleAct, string>> = { answer: 'Answer', review: 'Review', approve: 'Approve', rule: 'Rule', apply: 'Apply', start: 'Start', nudge: 'Nudge it' };

/** The words a nudge sends a builder. */
export const nudgeText = (key: string): string => `You have been quiet a while on ${key}. Say where it stands: what you are waiting on, or what you do next.`;

export interface MovesHost {
  nudge(run: string, key: string): Promise<string | undefined>;
}

export function renderMoves(moves: readonly ScheduleMove[], host: MovesHost): HTMLElement {
  const el = h('section', 'sc-yours');
  el.setAttribute('aria-label', 'Your move');
  el.appendChild(h('b', 'sc-yours-h', 'Your move'));
  if (!moves.length) {
    el.appendChild(h('span', undefined, 'Nothing waits on you, and no builder looks stuck.'));
    return el;
  }
  const gates = moves.filter((m) => m.act !== 'nudge').length;
  const stuck = moves.length - gates;
  el.appendChild(h('span', undefined, [gates ? `${gates} wait${gates === 1 ? 's' : ''} on you.` : 'Nothing waits on your answer.', stuck ? `${stuck} builder${stuck === 1 ? ' looks' : 's look'} stuck.` : ''].filter(Boolean).join(' ')));
  const list = h('ul', 'sc-yours-list');
  for (const m of moves) {
    const li = h('li');
    const what = h('span', 'sc-yours-what');
    const key = h(m.url ? 'a' : 'span', 'rm-key', m.key);
    if (m.url && key instanceof HTMLAnchorElement) key.href = m.url;
    what.append(key, document.createTextNode(` ${m.title}: ${m.says}`));
    li.appendChild(what);
    if (m.act === 'nudge' && m.run) {
      const b = h('button', 'sc-act primary', ACT.nudge);
      b.type = 'button';
      const run = m.run;
      b.addEventListener('click', () => {
        b.disabled = true;
        void host.nudge(run, m.key).then((why) => {
          b.textContent = why ? 'Not sent' : 'Nudged';
          b.title = why ?? '';
        });
      });
      li.appendChild(b);
    } else if (m.url) {
      const a = h('a', 'sc-act primary', ACT[m.act]);
      a.href = m.url;
      li.appendChild(a);
    }
    list.appendChild(li);
  }
  el.appendChild(list);
  return el;
}
