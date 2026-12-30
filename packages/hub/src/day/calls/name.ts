/**
 * Naming a caller nobody knows: the customers the number may belong to,
 * a search for any other, and the catalog's own action that keeps the
 * answer, run in the reader's name, so the catalog says who may name one
 * and what the name reaches.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { HttpError, badRequest } from '../../http.ts';
import { dayOf } from '../../day.ts';
import { runAction } from '../../widgets/orrery-actions.ts';
import { readAgain } from '../read.ts';
import { callsSource, customerOf } from '../sources/calls.ts';
import { callReader } from './card.ts';
import { refsAt, textAt, thingAt, thingsOf } from './catalog.ts';

/** The most customers one search answers. */
const FOUND = 8;

export interface Candidate {
  readonly key: string;
  readonly title: string;
  /** Why it may be them: 2 contacts, shares this number. */
  readonly why?: string;
  /** The one contact of theirs who holds the number. */
  readonly contact?: string;
}

/** The customers a call's number may belong to, the likeliest first: those whose people hold it, those that share it, and those who called from it before. */
export async function candidates(ctx: AppContext, p: Principal, key: string): Promise<{ readonly noun: string; readonly candidates: readonly Candidate[] }> {
  const { s, r } = await callReader(ctx, p);
  const number = textAt(await thingAt(r, s.call, key), 'caller_number');
  if (!number) return { noun: s.customer.noun, candidates: [] };
  const holds = (field: string) => ({ field, op: 'contains', value: number });
  const [people, own, calls] = await Promise.all([
    s.contact ? thingsOf(r, s.contact.kind, { filter: holds('phones'), fields: [], relations: [s.contact.customer], limit: 50 }).then((g) => g.things) : [],
    thingsOf(r, s.customer.kind, { filter: { or: [holds('phones'), holds('shared_phones')] }, fields: [], relations: [], limit: 50 }).then((g) => g.things),
    thingsOf(r, s.call, { filter: { and: [{ field: 'caller_number', op: 'eq', value: number }, { relation: s.customer.relation, op: 'exists' }] }, fields: [], relations: [s.customer.relation, ...(s.customer.said ? [s.customer.said] : [])], sort: '-started_at', limit: 20 }).then((g) => g.things).catch(() => []),
  ]);
  const by = new Map<string, { title: string; people: string[]; shares: boolean }>();
  const at = (k: string, title: string | null | undefined) => by.get(k) ?? by.set(k, { title: title ?? k, people: [], shares: false }).get(k)!;
  for (const c of people) for (const d of refsAt(c, s.contact?.customer)) at(d.key, d.title).people.push(c.key);
  for (const d of own) at(d.key, d.title).shares = true;
  for (const c of calls) {
    const d = customerOf(c, s);
    if (d) at(d.key, d.title).shares = true;
  }
  const list = [...by].sort(([, a], [, b]) => b.people.length - a.people.length || a.title.localeCompare(b.title));
  return {
    noun: s.customer.noun,
    candidates: list.slice(0, FOUND).map(([k, c]) => ({ key: k, title: c.title, why: c.people.length ? `${c.people.length} contact${c.people.length === 1 ? '' : 's'}` : 'shares this number', ...(c.people.length === 1 ? { contact: c.people[0]! } : {}) })),
  };
}

/** The customers whose name holds these words. */
export async function findCustomers(ctx: AppContext, p: Principal, words: string): Promise<readonly Candidate[]> {
  const { s, r } = await callReader(ctx, p);
  if (words.trim().length < 2) return [];
  const got = await thingsOf(r, s.customer.kind, { filter: { search: words.trim() }, fields: [], relations: [], limit: FOUND });
  return got.things.map((t) => ({ key: t.key, title: t.title ?? t.key }));
}

/** Keeps who a caller was, as the reader's own act in the catalog, and reads the reader's calls of that day again. */
export async function nameCaller(ctx: AppContext, p: Principal, ask: { readonly key: string; readonly customer?: string | undefined; readonly contact?: string | undefined; readonly none?: boolean | undefined }): Promise<{ readonly message: string; readonly state: string; readonly link?: string }> {
  const { s, r } = await callReader(ctx, p);
  if (!s.name) throw new HttpError(404, 'this hub names no callers');
  if (!!ask.customer === !!ask.none) throw badRequest(`name the ${s.customer.noun} who called, or say it was none`);
  const call = await thingAt(r, s.call, ask.key);
  const acted = await runAction(ctx, p, s.name, { target: `${s.call}:${ask.key}`, inputs: ask.none ? { none: true } : { customer: ask.customer, ...(ask.contact ? { contact: ask.contact } : {}) } });
  if (acted.state === 'failed') throw new HttpError(409, acted.message);
  const at = textAt(call, 'started_at');
  for (const day of new Set([...(at ? [dayOf(at)] : []), dayOf()])) await readAgain(ctx, p, day, callsSource);
  return { message: acted.message, state: acted.state, ...(acted.link ? { link: acted.link } : {}) };
}
