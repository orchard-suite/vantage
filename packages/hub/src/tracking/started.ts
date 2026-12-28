/**
 * Who started a piece of work and whose move it is now, read from its go
 * (VAN-3211): what every list of work says of a started item, by the one
 * rule its own page leads with (go.ts `goesHolding`: its own go, else the
 * nearest one above it). An organization has few open gos, so the read
 * goes down from them and never up from every item asked about.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { whoseTurn, type Started } from '../web/go-words.ts';
import { atWork, GO_DEPTH, GO_OPEN, type Go } from './go.ts';
import { labelOf, people } from '../shared/facts.ts';
import { asks } from './questions.ts';
import type { ItemState } from './state.ts';

interface Row {
  readonly key: string;
  readonly go: Go;
  readonly questions: ItemState['questions'];
  /** A builder is at it now, by the rule the builders limit counts by. */
  readonly busy: boolean;
}

/** What each person who may have started work goes by, by id: their name, else their address. */
export async function starterNames(ctx: AppContext, orgId: string): Promise<ReadonlyMap<string, string>> {
  const { byId } = await people(ctx.dbRead, orgId);
  return new Map([...byId].map(([id, u]) => [id, u.displayName?.trim() || labelOf(u)]));
}

/** Every open item of the organization someone started: the read is one, whichever items are asked about. */
const started = (ctx: AppContext, orgId: string): Promise<Row[]> =>
  ctx.dbRead.query<Row>(
    `with gos as materialized (select g.id, g.go from items g where g.org_id = $1 and ${GO_OPEN}),
          holds as (select id as item_id, go, 0 as depth from gos union all select a.item_id, gos.go, a.depth from gos join item_above a on a.above_id = gos.id where a.depth between 1 and ${GO_DEPTH})
     select distinct on (i.id) i.key, h.go, i.questions, ${atWork('i')} as busy from holds h join items i on i.id = h.item_id where i.class in ('not-started', 'in-progress') order by i.id, h.depth`,
    [orgId],
  );

/** Each of these items someone started, by key, as this reader is told of it. An item nobody started, or a closed one, has none. */
export async function startedOn(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Map<string, Started>> {
  if (!keys.length) return new Map();
  return (await startedAny(ctx, p))(keys);
}

/** The same for a page that learns its items beside this read: it is sent at once, and asked by key when they are known. An item the reader may not see is never asked about. */
export async function startedAny(ctx: AppContext, p: Principal): Promise<(keys: readonly string[]) => Map<string, Started>> {
  const [rows, names] = await Promise.all([started(ctx, p.orgId), starterNames(ctx, p.orgId)]);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return (keys) => new Map(keys.flatMap((k) => (byKey.has(k) ? [[k, startedBy(p, byKey.get(k)!, names)] as const] : [])));
}

/** One go as this reader is told of it. An open question is the move of whoever it asks, and a builder at it is the builder's, whatever the check last kept. */
function startedBy(p: Pick<Principal, 'userId' | 'teamIds'>, { go, questions, busy }: Row, names: ReadonlyMap<string, string>): Started {
  const you = go.by === p.userId;
  const by = you ? 'you' : (names.get(go.by) ?? 'someone');
  const answer = !questions.length ? undefined : questions.some((q) => asks(q, { userId: p.userId, teamIds: p.teamIds ?? [] })) ? 'yours' : 'theirs';
  return whoseTurn(by, busy ? { move: 'run' } : go, answer);
}
