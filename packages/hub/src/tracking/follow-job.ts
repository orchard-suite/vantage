/**
 * The follow-ups of requests whose askers went quiet (VAN-3163 point 5). One
 * delayed job stands for each request that waits, at the moment its time to
 * answer is up. When it fires it works the wait out again, so an answer, a
 * day off named since, or a longer time on the type changes what it does. It
 * writes the next follow-up as a draft, which a person sends, and after the
 * last one it asks the request's owner what becomes of it. It sends nothing.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { askFollow } from '../service-desk/draft.ts';
import type { Ticket } from '../service-desk/tickets.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { itemTransaction } from './feed.ts';
import { dueNow, endsOf, followedOne, setFollow, standingFollow, ticketsFor } from './follow-stand.ts';
import { membersOf, namedBy } from './gate.ts';
import { followQuestion, isFollowAsk } from './hub-questions.ts';
import { kindById } from './kinds.ts';
import { hubAsksOf } from './questions.ts';
import { stateById } from './state-read.ts';

/** Runs one job: a request's moment, or with no item, every open request of a space or the organization whose type follows up. Answers how many it looked at. */
export async function followUp(ctx: AppContext, orgId: string, payload: Readonly<Record<string, unknown>>, now = Date.now()): Promise<number> {
  const { item, workspace } = payload;
  const rows = await ctx.db.query<{ id: string; workspace_id: string }>(
    `select i.id, i.workspace_id from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'request' and i.class not in ('done', 'parked') and i.asker_id is not null
        and ($2::text is null or i.id = $2) and ($3::text is null or i.workspace_id = $3)
        and exists (select 1 from jsonb_array_elements(k.definition -> 'types') t where t ->> 'name' = i.labels ->> 'type' and t ? 'followUp')
      order by i.id`,
    [orgId, typeof item === 'string' ? item : null, typeof workspace === 'string' ? workspace : null],
  );
  const all = (await ticketsFor(ctx.db, orgId, rows, now)).filter((t) => t.follow);
  for (const t of all) await goesOn(ctx, orgId, t, now);
  return all.length;
}

async function goesOn(ctx: AppContext, orgId: string, t: Ticket, now: number): Promise<void> {
  const calls = dueNow(t);
  if (calls === 'owner') await askOwner(ctx.db, orgId, t, now);
  else if (calls === 'ask') {
    if ((await standingFollow(ctx.db, t.id)) === undefined) await askFollow(ctx, orgId, t, now);
  } else if (t.step.what === 'wait') await setFollow(ctx.db, orgId, t, now);
}

/** Asks the request's owner, or its space's while nobody owns it, what becomes of it. They are told once this commits, as of any question of the hub's own. */
async function askOwner(db: Db, orgId: string, { id }: Ticket, now: number): Promise<void> {
  await itemTransaction(db, async (tx) => {
    const s = await stateById(tx, id, true);
    const def = s && (await kindById(tx, s.kindId))?.definition;
    if (!s || !def || s.questions.some(isFollowAsk)) return;
    const t = await followedOne(tx, s, now);
    if (!t || dueNow(t) !== 'owner') return;
    const lead = s.owner ?? { kind: 'user' as const, id: (await workspaceById(tx, s.workspaceId))?.owner_user_id ?? '' };
    if (!lead.id) return;
    const members = await membersOf(tx, orgId, def);
    await hubAsksOf(tx, orgId, s, [lead], followQuestion(s.key, s.title, { sent: t.talk?.waits?.again ?? 0, days: t.follow!.days, asked: t.asked, may: [...endsOf(def, s.state).keys()] }), (x) => namedBy(def, x, members));
  });
}
