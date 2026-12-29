/**
 * The space a person keeps a conversation in (VAN-5087): the one they
 * started it in, or moved it to. It is their own mark, so it opens the
 * conversation to nobody; the list groups by it, and Sprout is told of it
 * once, as a fact, with the person's next words. A conversation on a thing
 * belongs to that thing's space, and the day's to none, so neither moves.
 */
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import type { AppContext } from '../context.ts';
import { channelName, maybe, type Db } from '../db/db.ts';
import { conflict } from '../http.ts';
import { spaceName } from '../web/library.ts';
import type { EventBody } from './contract.ts';
import { append, SPROUT_PERSON_PREFIX, type ConversationRow } from './store.ts';

export type Told = Extract<EventBody, { kind: 'space' }>['space'];

/** A space a conversation is kept in: its id, and as Sprout is told of it. */
export interface Kept {
  readonly id: string;
  readonly told: NonNullable<Told>;
}

/** The space at this slug, as a person who may open it keeps a conversation in it; any other is refused. */
export async function keptIn(ctx: Pick<AppContext, 'db'>, p: Principal, slug: string): Promise<Kept> {
  const w = await requireWorkspace(ctx.db, p, slug, 'viewer');
  return { id: w.id, told: { slug: w.slug, name: spaceName(w, p.userId) } };
}

/** The space of what each conversation was opened on, by the lasting key of the thing (thing-chat.ts), and the one its person keeps it in. A run a job made for one person belongs to no space. */
export const SPACES = `select c.id, coalesce(i.workspace_id, c.space_id, d.workspace_id, g.workspace_id, j.workspace_id) as thing, c.in_space as kept
  from sprout_conversations c
    left join item_rows i on i.id = c.item_id and i.org_id = c.org_id
    left join documents d on c.about_key like 'doc:%' and d.id = substr(c.about_key, 5)
    left join decisions r on c.about_key like 'record:%' and r.id = substr(c.about_key, 8)
    left join decision_registries g on g.id = r.registry_id
    left join job_fires f on c.about_key like 'run:%' and f.run = substr(c.about_key, 5) and f.org_id = c.org_id and f.person is null
    left join job_installs j on j.id = f.install_id
  where c.id = any($1::text[])`;

export interface SpaceRow {
  readonly id: string;
  readonly thing: string | null;
  readonly kept: string | null;
}

/** The space a conversation belongs to now, for a copy of it to be kept in. */
export async function spaceOf(db: Db, id: string): Promise<string | null> {
  const r = await maybe<SpaceRow>(db, SPACES, [[id]]);
  return r ? (r.thing ?? r.kept) : null;
}

/** Moves a person's own conversation into a space of theirs, or out of the one they kept it in. */
export async function moveTo(ctx: Pick<AppContext, 'db'>, p: Principal, row: ConversationRow, slug: string | null): Promise<void> {
  if (row.day) throw conflict("the chief of staff's conversation is the whole day's, so it goes in no space");
  const now = await maybe<SpaceRow>(ctx.db, SPACES, [[row.id]]);
  if (now?.thing) throw conflict('this conversation is about a thing, so it stays in the space that holds it');
  const to = slug === null ? undefined : await keptIn(ctx, p, slug);
  if ((to?.id ?? null) === (now?.kept ?? null)) return;
  // Where it is kept is a mark on the list, so the move is quiet: it keeps its place by time.
  await append(ctx.db, row.id, [{ kind: 'space', space: to?.told ?? null }], {
    quiet: true,
    also: async (tx) => {
      await tx.query('update sprout_conversations set in_space = $2 where id = $1', [row.id, to?.id ?? null]);
      await tx.notify(channelName(SPROUT_PERSON_PREFIX, p.userId), row.id);
    },
  });
}

/** Where the person keeps the conversation, while Sprout has not yet been told: the newest `space` event with no turn after it. */
export async function untoldSpace(db: Db, conversationId: string): Promise<string | undefined> {
  const r = await maybe<{ space: Told }>(
    db,
    `select body->'space' as space from sprout_events a where a.conversation_id = $1 and a.body->>'kind' = 'space'
       and not exists (select 1 from sprout_events t where t.conversation_id = a.conversation_id and t.seq > a.seq and t.body->>'kind' = 'turn.started')
     order by a.seq desc limit 1`,
    [conversationId],
  );
  return r ? spaceText(r.space) : undefined;
}

/** The space as the words Sprout reads before the person's own. */
export const spaceText = (s: Told): string => (s ? `[The person keeps this conversation in the space ${s.name}, /w/${s.slug}]` : '[The person took this conversation out of its space]');
