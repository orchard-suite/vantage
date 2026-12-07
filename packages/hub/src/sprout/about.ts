/**
 * A conversation opened from a card (VAN-5039): Ask on the Desk starts one
 * with what the card showed already in it, so the person asks "what is
 * this telling me?" without moving anything. The hub writes the card's
 * facts as an `about` event: the thing and its link, who is on the other
 * end, the question and the last note, and what each answer would cause.
 * Sprout reads it once, before the person's first words. Opening it moves
 * nothing and wakes nothing.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { people } from '../tracking/read.ts';
import { stateOf } from '../tracking/kinds.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { workspaceSlug } from '../text/links.ts';
import { lastNoteOf, questionOf } from '../desk/stage.ts';
import { otherEndOf, outcomeOf } from '../desk/other-end.ts';
import type { About, AboutRef } from './contract.ts';

/** What Sprout is told to do with a card it was opened from. */
const HOW =
  'The person opened this conversation from the card above, to ask about it. Opening it moved nothing and woke nothing. Explain what the card asks and what each answer would cause, in plain words. When they tell you their answer, or a change, make that call as them with the hub tools and say what it caused. Never accept a record, approve a proposal, or rule on anything for them: those stay acts on the Desk.';

/** A card's item as Sprout reads it. */
async function aboutItem(ctx: AppContext, p: Principal, key: string): Promise<About> {
  const f = await findItem(ctx, p, key);
  const s = f.item;
  const href = `/w/${encodeURIComponent(await workspaceSlug(ctx, s.workspaceId))}/work/${encodeURIComponent(s.key)}`;
  const def = f.kind.definition;
  const waits = !!stateOf(def, s.state)?.waits;
  const q = waits ? await questionOf(ctx, f) : null;
  const end = await otherEndOf(ctx, f, q?.by ?? null, (ids) => people(ctx, ids));
  const note = await lastNoteOf(ctx, f);
  const moves = openMoves(def, s, f.caller, await membersOf(ctx.dbRead, p.orgId, def));
  const back = waits ? moves.find((m) => !stateOf(def, m.to)?.waits && m.to !== s.state) : undefined;
  const answer = back ? await outcomeOf(ctx, f, { type: 'moved', to: back.to }, 'answer') : null;
  const lines = [
    `# ${s.key}: ${s.title}`,
    `Link: ${href}`,
    `State: ${stateOf(def, s.state)?.text ?? s.state}.`,
    `Who is on the other end: ${end.line}`,
    ...(q ? ['', '## The question it asks', q.text] : []),
    ...(note ? ['', `## Its last note (${note.at})`, note.text] : []),
    ...(answer ? ['', '## What an answer would cause', answer.before, `The answer is a move of ${s.key} to ${back!.to} with the answer as its note.`] : []),
    ...(moves.length ? ['', '## Moves open to the person', ...moves.map((m) => `- ${m.label} (to ${m.to})`)] : []),
    '',
    HOW,
  ];
  return { href, title: `${s.key}: ${s.title}`, text: lines.join('\n') };
}

/** What a conversation opened from this thing starts with. */
export async function aboutOf(ctx: AppContext, p: Principal, ref: AboutRef): Promise<About> {
  if ('item' in ref) return aboutItem(ctx, p, ref.item);
  throw new HttpError(400, 'a conversation opens from an item');
}

/**
 * What the conversation was opened from, while Sprout has not yet read it:
 * the newest `about` event with no turn after it. Told once, with the
 * person's first words.
 */
export async function untoldAbout(db: Db, conversationId: string): Promise<About | undefined> {
  const r = await maybe<{ about: About }>(
    db,
    `select body->'about' as about from sprout_events a where a.conversation_id = $1 and a.body->>'kind' = 'about'
       and not exists (select 1 from sprout_events t where t.conversation_id = a.conversation_id and t.seq > a.seq and t.body->>'kind' = 'turn.started')
     order by a.seq desc limit 1`,
    [conversationId],
  );
  return r?.about;
}

/** The about as the words Sprout reads before the person's own. */
export const aboutText = (a: About): string => `[Opened from ${a.title}]\n\n${a.text}`;
