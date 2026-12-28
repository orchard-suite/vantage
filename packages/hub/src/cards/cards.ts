/**
 * A person's answers on their Sprout cards (VAN-5096): read, saved one card
 * at a time, and put back. They are the preference `sprout.cards`, so every
 * change is a version (prefs/history.ts). The person changes any of it,
 * signed in; Sprout fills a card only in a conversation its person is in,
 * and never a section that is the person's own to change.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { versionOf, versions, type VersionVia } from '../prefs/history.ts';
import { readPrefs, writePrefs } from '../prefs/repo.ts';
import { standingRoom } from '../sprout/stack.ts';
import { AnswersSchema } from './schema.ts';
import { alwaysText, cardsOf, cardText, sectionOf, TALK, tidy, type Answers, type CardId, type Cards, type CardSpec, type Form } from './fields.ts';
import { sproutForm } from './form.ts';

export const NAME = 'sprout.cards' as const;

/** The card an organization asks, by its name. */
export function cardIn(form: Form, id: string): CardSpec {
  const card = cardsOf(form).find((c) => c.id === id);
  if (!card) throw notFound(`no card ${id}; there are ${cardsOf(form).map((c) => c.id).join(', ')}`);
  return card;
}

/** Whether the person is in the conversation a call comes from: it is their own, no job's and no background run's, and its newest message is one they wrote. */
export async function personIsHere(db: Db, p: Principal): Promise<boolean> {
  if (!p.conversation || p.background) return false;
  const r = await maybe<{ hub: boolean }>(
    db,
    `select coalesce((e.body->>'hub')::boolean, false) as hub from sprout_conversations c
       join lateral (select body from sprout_events where conversation_id = c.id and body->>'kind' = 'sent' order by seq desc limit 1) e on true
      where c.id = $1 and c.user_id = $2 and c.job_run is null`,
    [p.conversation, p.userId],
  );
  return r !== undefined && !r.hub;
}

/** Whether a call is the person themselves: signed in, on no token. */
export const signedInPerson = (p: Principal): boolean => !p.agent && !p.connector && !p.module && p.via !== 'token' && p.via !== 'issuer';

/** Checks answers against the card they are for: a field it does not have, or an answer of the wrong kind, is refused by name. */
export function checked(card: CardSpec, input: unknown): Answers {
  const r = AnswersSchema.safeParse(input);
  if (!r.success) throw badRequest(`the answers do not read: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const fields = new Map(card.sections.flatMap((s) => s.fields.map((f) => [f.id, f] as const)));
  for (const [id, v] of Object.entries(r.data)) {
    if (card.id === 'talk') {
      const t = TALK.find((x) => x.id === id);
      if (!t) throw badRequest(`${card.title} asks ${TALK.map((x) => x.id).join(', ')}, not ${id}`);
      if (v !== t.a.value && v !== t.b.value) throw badRequest(`${id} is ${t.a.value} or ${t.b.value}`);
      continue;
    }
    const f = fields.get(id);
    if (!f) throw badRequest(`${card.title} asks ${[...fields.keys()].join(', ')}, not ${id}`);
    const fits = f.kind === 'switch' ? typeof v === 'boolean' : f.kind === 'text' ? typeof v === 'string' : f.kind === 'people' ? Array.isArray(v) : typeof v === 'object' && !Array.isArray(v);
    if (!fits) throw badRequest(`${id} takes ${f.kind === 'switch' ? 'true or false' : f.kind === 'text' ? 'words' : f.kind === 'people' ? 'a list of people, each with a name' : 'a place for each day, such as mon: home'}`);
  }
  return tidy(r.data);
}

export interface Saved {
  readonly cards: Cards;
  /** The version this made; none when nothing changed. */
  readonly version?: number;
}

/**
 * Saves one card. The words every conversation reads share the stack's
 * budget (VAN-0027), so a save that adds to them past the room left is
 * refused with what to cut; one that makes them shorter always goes.
 */
export async function saveCard(ctx: AppContext, p: Principal, id: string, input: unknown, via: VersionVia = 'save'): Promise<Saved> {
  const form = await sproutForm(ctx.db, p.orgId);
  const card = cardIn(form, id);
  const before = (await readPrefs(ctx.db, p.userId))[NAME];
  const answers = checked(card, input);
  if (via === 'agent') {
    const own = [...new Set([...Object.keys(answers), ...Object.keys(before[card.id] ?? {})])].filter((f) => sectionOf(card, f)?.own && JSON.stringify(answers[f]) !== JSON.stringify(before[card.id]?.[f]));
    if (own.length) throw forbidden(`${sectionOf(card, own[0]!)!.title} is the person's alone to change, on their Your Sprout page. Tell them where it is; do not try another way`);
  }
  const { [card.id]: _was, ...rest } = before;
  const next: Cards = Object.keys(answers).length ? { ...rest, [card.id]: answers } : rest;
  if (JSON.stringify(before[card.id] ?? {}) === JSON.stringify(answers)) return { cards: before };
  const grew = alwaysText(form, next).length - alwaysText(form, before).length;
  if (card.when === 'always' && grew > 0) {
    const room = await standingRoom(ctx, p);
    const standing = (await readPrefs(ctx.db, p.userId))['sprout.instructions'].trim().length;
    const over = room.above + standing + grew - room.budget;
    if (over > 0) throw badRequest(`your agents read at most ${room.budget} characters of instructions in all, and this card would put you ${over} past it. Cut ${over} here or in your own words first`);
  }
  await writePrefs(ctx.db, p.userId, { [NAME]: next }, via);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.card.save', surface: p.surface, target: `user:${p.userId}`, details: { card: card.id, via } });
  const newest = (await versions(ctx.db, p.userId, NAME, 1))[0];
  return { cards: next, ...(newest ? { version: newest.version } : {}) };
}

/** Puts one card back to what it said before a version changed it, and leaves every other card as it is now. */
export async function undoCard(ctx: AppContext, p: Principal, id: string, version: number): Promise<Saved> {
  const form = await sproutForm(ctx.db, p.orgId);
  const card = cardIn(form, id);
  if (!(await versionOf(ctx.db, p.userId, NAME, version))) throw notFound(`version ${version} of your cards`);
  const was = version > 1 ? await versionOf(ctx.db, p.userId, NAME, version - 1) : undefined;
  return saveCard(ctx, p, card.id, ((was?.value ?? {}) as Cards)[card.id as CardId] ?? {}, 'restore');
}

/** The lines a change to a card adds and takes away, as agents read them. */
export function changed(card: CardSpec, before: Answers | undefined, after: Answers | undefined, form: Form): { readonly added: readonly string[]; readonly removed: readonly string[] } {
  const lines = (a: Answers | undefined): string[] => cardText(card, a, form).split('\n').slice(1).map((l) => l.replace(/^\s*- /, ''));
  const [was, now] = [lines(before), lines(after)];
  return { added: now.filter((l) => !was.includes(l)), removed: was.filter((l) => !now.includes(l)) };
}
