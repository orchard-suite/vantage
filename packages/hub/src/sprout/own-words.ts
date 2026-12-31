/**
 * How long each person's own words to their agents are (VAN-2038, VAN-3123):
 * lengths and counts, never a word of them, kept so the Control room shows
 * everybody's without working one out as it opens. A save queues a count of
 * that person (`own-words`), a count of everyone runs each day, and one runs
 * within minutes while somebody was never counted.
 */
import type { AppContext } from '../context.ts';
import { cardsOf, cardText } from '../cards/fields.ts';
import { sproutForm } from '../cards/form.ts';
import type { Db } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { readPrefs } from '../prefs/repo.ts';
import { noProving } from '../proving/org.ts';
import { ownParts } from './stack-who.ts';

export interface OwnWords {
  /** The characters of each part, as their agents read it. */
  readonly facts: number;
  readonly cards: number;
  readonly standing: number;
  /** How many facts they keep, and how many of their cards say something. */
  readonly keptFacts: number;
  readonly keptCards: number;
}

export const ownTotal = (o: Pick<OwnWords, 'facts' | 'cards' | 'standing'>): number => o.facts + o.cards + o.standing;

/** Counts one person's words now, keeps the count, and answers it; none for somebody who left. */
export async function countOwn(ctx: AppContext, userId: string): Promise<OwnWords | undefined> {
  const p = await personPrincipal(ctx.db, userId);
  if (!p) {
    await ctx.db.query('delete from own_words where user_id = $1', [userId]);
    return undefined;
  }
  const [prefs, form] = await Promise.all([readPrefs(ctx.db, userId), sproutForm(ctx.db, p.orgId)]);
  const size = new Map((await ownParts(ctx, p, prefs)).map((x) => [x.name, x.text.length]));
  const own: OwnWords = {
    facts: size.get('facts') ?? 0,
    cards: size.get('cards') ?? 0,
    standing: size.get('standing') ?? 0,
    keptFacts: prefs['person.facts'].length,
    keptCards: cardsOf(form).filter((c) => cardText(c, prefs['sprout.cards'][c.id], form)).length,
  };
  await ctx.db.query(
    `insert into own_words (user_id, org_id, facts, cards, standing, kept_facts, kept_cards) values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (user_id) do update set facts = excluded.facts, cards = excluded.cards, standing = excluded.standing, kept_facts = excluded.kept_facts, kept_cards = excluded.kept_cards, counted_at = now()`,
    [userId, p.orgId, own.facts, own.cards, own.standing, own.keptFacts, own.keptCards],
  );
  return own;
}

/** The job: the one person it names, or everybody. */
export async function countOwnWords(ctx: AppContext, orgId: string, payload: Readonly<Record<string, unknown>>): Promise<void> {
  const one = payload['user'];
  const who = typeof one === 'string' ? [one] : (await ctx.db.query<{ id: string }>('select id from users where org_id = $1 and disabled_at is null order by id', [orgId])).map((u) => u.id);
  for (const id of who) await countOwn(ctx, id);
  if (typeof one !== 'string') ctx.log.info('own_words.counted', { orgId, people: who.length });
}

/** The organizations where somebody's words were never counted, such as a person who just came. */
export const uncountedOrgs = (db: Db): Promise<readonly string[]> =>
  db.query<{ id: string }>(`select distinct u.org_id as id from users u where u.disabled_at is null and ${noProving('u.org_id')} and not exists (select 1 from own_words o where o.user_id = u.id)`).then((r) => r.map((o) => o.id));

/** Everybody's lengths as last counted, by person; one nobody counted yet is not there. */
export async function ownWords(db: Db, orgId: string): Promise<ReadonlyMap<string, OwnWords>> {
  const rows = await db.query<OwnWords & { id: string }>('select user_id as id, facts, cards, standing, kept_facts as "keptFacts", kept_cards as "keptCards" from own_words where org_id = $1', [orgId]);
  return new Map(rows.map(({ id, ...o }) => [id, o]));
}
