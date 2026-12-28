/**
 * A person's cards as text (VAN-5096), read and changed with the five
 * verbs at `instructions/@me/cards` and `instructions/@me/cards/<card>`.
 * The header's `answers` are the card; the words under it are what they
 * write, worked out from them. An agent changes a card only in a
 * conversation its person is in, on their word; the conversation shows the
 * change, with Undo.
 */
import { parse, stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sha256 } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { readPrefs } from '../prefs/repo.ts';
import { append } from '../sprout/store.ts';
import type { ChangeResult } from '../text/change.ts';
import { cardIn, changed, personIsHere, saveCard, signedInPerson, undoCard } from './cards.ts';
import { cardsOf, cardText, TALK, type CardSpec, type Field } from './fields.ts';
import { sproutForm } from './form.ts';

export const CARDS_AT = 'instructions/@me/cards';

const takes = (f: Field): string => (f.kind === 'switch' ? 'true or false' : f.kind === 'text' ? 'words, a line for each thing' : f.kind === 'people' ? 'a list of { name, email?, note? }' : '{ mon: home | office | off, … }');
const asks = (c: CardSpec): Record<string, string> =>
  c.id === 'talk'
    ? Object.fromEntries(TALK.map((t) => [t.id, `${t.label}: ${t.a.value} or ${t.b.value}`]))
    : Object.fromEntries(c.sections.flatMap((s) => s.fields.map((f) => [f.id, `${s.title && s.title !== f.label ? `${s.title}: ` : ''}${f.label}; ${s.own ? 'only the person changes it, on their page' : takes(f)}`])));

const thing = async (address: string, text: string): Promise<{ address: string; version: string; text: string }> => ({ address, version: (await sha256(text)).slice(0, 16), text });

/** The list of cards, or one card with its answers and the words they write. */
export async function cardsThing(ctx: AppContext, p: Principal, id: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const form = await sproutForm(ctx.db, p.orgId);
  const cards = (await readPrefs(ctx.db, p.userId))['sprout.cards'];
  if (!id) return thing(CARDS_AT, ['# Your Sprout cards', '', ...cardsOf(form).map((c) => `- ${c.title}: ${cardText(c, cards[c.id], form) ? 'filled in' : 'blank'}. ${c.read}. ${CARDS_AT}/${c.id}`), '', 'Your writing voice is at voice/@me. The page is Preferences, Your Sprout.', ''].join('\n'));
  const card = cardIn(form, id);
  const head = { card: card.id, title: card.title, read: card.read, writes: 'the person, on their page; or you, in a conversation they are in, when they ask. Send the header back with answers changed; the words under it are worked out from them', asks: asks(card), answers: cards[card.id] ?? {} };
  return thing(`${CARDS_AT}/${card.id}`, `---\n${stringify(head, { lineWidth: 0 })}---\n${cardText(card, cards[card.id], form)}\n`);
}

/** The answers a write's header gives. */
function answersIn(text: string): unknown {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  let head: unknown;
  try {
    head = m ? parse(m[1]!) : undefined;
  } catch (err) {
    throw badRequest(`the header does not read as YAML: ${(err as Error).message}`);
  }
  if (!head || typeof head !== 'object' || !('answers' in head)) throw badRequest('send the card back as you read it, with answers: in its header changed; the words under the header are worked out from them');
  return head.answers ?? {};
}

export async function writeCards(ctx: AppContext, p: Principal, id: string | undefined, text: string): Promise<ChangeResult> {
  if (!id) throw badRequest(`write one card: ${CARDS_AT}/mail, for one`);
  const here = await personIsHere(ctx.db, p);
  if (!here && !signedInPerson(p)) throw forbidden('a card is changed by its person, or by you in a Sprout conversation they are in, when they ask');
  const form = await sproutForm(ctx.db, p.orgId);
  const card = cardIn(form, id);
  const before = (await readPrefs(ctx.db, p.userId))['sprout.cards'][card.id];
  const saved = await saveCard(ctx, p, card.id, answersIn(text), here ? 'agent' : 'save');
  const address = `${CARDS_AT}/${card.id}`;
  if (saved.version === undefined) return { address, status: 'unchanged', message: `${card.title} already says that` };
  const lines = changed(card, before, saved.cards[card.id], form);
  if (here) {
    const turn = await maybe<{ turn: string | null }>(ctx.db, "select body->>'turn' as turn from sprout_events where conversation_id = $1 and body->>'kind' = 'turn.started' order by seq desc limit 1", [p.conversation]);
    await append(ctx.db, p.conversation!, [{ kind: 'tuned', turn: turn?.turn ?? '', card: card.id, title: card.title, version: saved.version, ...lines }]);
  }
  return { address, status: 'saved', version: String(saved.version), message: `saved ${card.title}; every conversation that opens from now on reads it${here ? '. The person sees the change here, with Undo: say it is done in a few words, and do not list it again' : ''}` };
}

/** Puts back what Sprout changed on a card in this conversation, and marks the change there as taken back. */
export async function undoTuned(ctx: AppContext, p: Principal, conversation: string, version: number): Promise<{ readonly ok: true }> {
  if (!signedInPerson(p)) throw forbidden('only the person, signed in, takes back a change to their own card');
  const was = await maybe<{ card: string; undone: boolean }>(
    ctx.db,
    `select e.body->>'card' as card, exists (select 1 from sprout_events u where u.conversation_id = e.conversation_id and u.body->>'kind' = 'tuned.undone' and (u.body->>'version')::int = $3) as undone
       from sprout_events e join sprout_conversations c on c.id = e.conversation_id
      where e.conversation_id = $1 and c.user_id = $2 and e.body->>'kind' = 'tuned' and (e.body->>'version')::int = $3 limit 1`,
    [conversation, p.userId, version],
  );
  if (!was) throw notFound('that change here');
  if (was.undone) return { ok: true };
  await undoCard(ctx, p, was.card, version);
  await append(ctx.db, conversation, [{ kind: 'tuned.undone', version }]);
  return { ok: true };
}
