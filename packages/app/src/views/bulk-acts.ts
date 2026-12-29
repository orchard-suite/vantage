/**
 * Acts on several picked items: one call for each, through the same gate
 * as an act on one, with how many landed and why any was refused. The bar
 * of the Work tab and Orchestrate's panel both act through here.
 */
import { useState } from 'react';
import type { NewPlan } from '../../../hub/src/web/work-bulk.ts';
import { itemHref } from '../../../hub/src/web/item-href.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import type { PlanDates } from './plan-pop.tsx';
import { didIt } from '../lib/did.ts';

const enc = encodeURIComponent;
const put = (body: Readonly<Record<string, unknown>>): Promise<unknown> => send('PUT', '/api/v1/items', body);

/** The calls one item takes. */
export const itemCalls = {
  move: (item: string, to: string, note: string) => send('POST', `/api/v1/items/${enc(item)}/move`, { to, ...(note.trim() ? { note: note.trim() } : {}) }),
  assign: (item: string, owner: string) => put({ item, owner: owner.trim() || null }),
  /** A plan's key, or none: out of the plan it is in (VAN-3211). */
  plan: (item: string, plan: string) => put({ item, plan: plan || null }),
  /** Starts it now, as the reader's own word. */
  start: (item: string) => put({ item, start: true }),
  /** First in the reader's lineup, which lives in `steer`. */
  first: (item: string, steer: string) => send('POST', `/api/v1/steering/${enc(steer)}/lineup`, { item, place: 'first' }),
  type: (item: string, type: string) => put({ item, labels: { type } }),
  delegate: (item: string, agent: string | true) => put({ item, delegate: agent }),
  /** A value a numeric label reads as a number; an empty one clears it. */
  label: (item: string, name: string, value: string, numeric: readonly string[]) => {
    const v = value.trim();
    const n = Number(v);
    return put({ item, labels: { [name]: v === '' ? null : numeric.includes(name) && !Number.isNaN(n) ? n : v } });
  },
} as const;

export interface Bulk {
  readonly busy: boolean;
  /** How the last act went, in words. */
  readonly said: string;
  readonly say: (text: string) => void;
  /** Runs the call for each key; answers whether every one landed. */
  readonly each: (keys: readonly string[], call: (key: string) => Promise<unknown>) => Promise<boolean>;
  /** A new plan is made in its Plans list, the work joins it, and the page goes to it (VAN-3211). */
  readonly makePlan: (at: NewPlan, title: string, dates: PlanDates, keys: readonly string[]) => Promise<void>;
}

/** `done` runs once every call of an act landed, before the page is read again. */
export function useBulk(done: () => void): Bulk {
  const { refresh } = useActs();
  const [said, say] = useState('');
  const [busy, setBusy] = useState(false);
  const each: Bulk['each'] = async (keys, call) => {
    if (!keys.length) return false;
    setBusy(true);
    let landed = 0;
    // Each reason once, with every item it stopped.
    const refused = new Map<string, string[]>();
    for (const key of keys) {
      try {
        await call(key);
        landed++;
      } catch (e) {
        const why = e instanceof Error ? e.message : 'refused';
        refused.set(why, [...(refused.get(why) ?? []), key]);
      }
    }
    setBusy(false);
    if (landed > 1) didIt('many-at-once');
    say(`${landed} of ${keys.length} landed${refused.size ? `. Refused: ${[...refused].map(([why, at]) => `${at.join(', ')}: ${why}`).join('; ')}` : '.'}`);
    if (landed && !refused.size) done();
    if (landed) await refresh();
    return landed > 0 && !refused.size;
  };
  const makePlan: Bulk['makePlan'] = async (at, title, dates, keys) => {
    setBusy(true);
    let key: string;
    try {
      const labels = { ...(dates.start ? { start: dates.start } : {}), ...(dates.end ? { end: dates.end } : {}) };
      key = (await send<{ key: string }>('PUT', '/api/v1/items', { kind: at.kind, title, owner: 'me', ...(Object.keys(labels).length ? { labels } : {}) })).key;
    } catch (e) {
      setBusy(false);
      return say(e instanceof Error ? e.message : 'The plan was not made.');
    }
    // Every item in: go to the plan. A refusal stays on screen, so it is read before the plan is opened.
    if (await each(keys, (k) => itemCalls.plan(k, key))) navigate(itemHref(at.slug, key));
    else say(`Made ${key} (${title}), and some of the work did not join it. Open the plan to add the rest.`);
  };
  return { busy, said, say, each, makePlan };
}
