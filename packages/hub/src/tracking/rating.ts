/**
 * How a solved request went, from 1 to 5, by a person who asked for it
 * (VANW-1048, VANW-8038). Only a desk whose Playbook asks for it has one,
 * and only after its person said the request is solved: someone still
 * stuck has something better to say. It is an event of its own, since the
 * answer it follows is already in the log.
 */
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { stakeholderText } from '../filers.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { findReadable, requireNotManaged } from './access.ts';
import { isAsker } from './asker-shape.ts';
import { membersOf, namedBy } from './gate.ts';
import { SOLVED } from './hub-questions.ts';
import { COMMENT_MAX, STARS } from './rating-shape.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

/** The question whose yes still has no rating from this person; none when nothing is owed, or the request opened again since. */
export async function ratingOwed(db: Db, itemId: string, userId: string): Promise<string | undefined> {
  const row = await maybe<{ id: string }>(
    db,
    `select a.data ->> 'asked' as id
       from item_events a join item_events q on q.item_id = a.item_id and q.type = 'asked' and q.data ->> 'id' = a.data ->> 'asked'
      where a.item_id = $1 and a.type = 'answered' and a.actor_id = $2 and a.data ->> 'answer' = $3 and (q.data ->> 'rate')::boolean
        and not exists (select 1 from item_events r where r.item_id = a.item_id and r.position > a.position
                         and (r.type = 'rated' and r.data ->> 'asked' = a.data ->> 'asked' or r.type = 'moved' and r.data ->> 'class' <> 'done'))
      order by a.position desc limit 1`,
    [itemId, userId, SOLVED],
  );
  return row?.id;
}

/** Writes how it went, once for each time the person was asked. */
export async function rateIt(ctx: AppContext, p: Principal, ref: string, input: { readonly stars: number; readonly text?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  if (isAgent(p) || p.module) throw forbidden('only the person who asked says how it went');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  if (!Number.isInteger(input.stars) || input.stars < 1 || input.stars > STARS.length) throw badRequest(`a rating is a whole number from 1 to ${STARS.length}`);
  const text = input.text?.trim().slice(0, COMMENT_MAX);
  const f = await findReadable(ctx, p, ref);
  requireNotManaged(f);
  if (!isAsker(f.item, p.userId)) throw forbidden(`only someone who asked for ${f.item.key} says how it went${f.caller.stakes ? `; ${stakeholderText(f.caller.stakes)}` : ''}`);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key, ...(f.publicly ? { plain: true as const } : {}) }, f.item.id, async (tx, before) => {
    const s = before!;
    const asked = await ratingOwed(tx, s.id, p.userId);
    if (!asked) throw new HttpError(409, `${s.key} asks you for no rating`, { say: 'You rated this already, or it opened again.', moved: true });
    return { events: [{ id: s.id, data: { type: 'rated', asked, stars: input.stars, ...(text ? { text } : {}) } }], line: `${s.key} rated ${input.stars} of ${STARS.length}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}
