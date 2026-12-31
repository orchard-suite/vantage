/**
 * The card of an approved item whose ground moved (VAN-3111), in the words
 * its reader answers on: what changed as one sentence, and each change with
 * its own words, so the answer is given where the change is read (VAN-5084).
 */
import type { FootingChange, FootingChanges } from '../tracking/footing-changes.ts';
import type { OneCard } from './item-acts.ts';
import { num } from './item-card-words.ts';
import { named } from './marks.ts';

/** What the card says of the changes, and the changes under it. */
export function changedSays(c: FootingChanges, author: boolean): Pick<OneCard, 'at' | 'say' | 'say2' | 'changes'> & { readonly pill: ['Stopped', 'stop'] } {
  const n = c.list.length + c.hidden;
  const only = n === 1 ? c.list[0] : undefined;
  const what = only ? only.says : c.list.length ? `${num(n)} things changed` : 'Something changed where you cannot open it';
  const list = c.list.map((x): FootingChange => ({ ...x, meta: named(x.meta) }));
  return {
    at: 'stale',
    pill: ['Stopped', 'stop'],
    say: `${what} after ${c.mine ? 'you approved this' : 'this was approved'}.`,
    say2: `No agent picks it up until ${author ? 'you say' : 'its owner says'} if the work is still right.`,
    changes: { list, ...(c.hidden && c.list.length ? { hidden: `${num(c.hidden)} more changed where you cannot open ${c.hidden === 1 ? 'it' : 'them'}.` } : {}) },
  };
}
