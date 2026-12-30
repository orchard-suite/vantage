/**
 * People whose groups in the estate's directory changed, and whose tools
 * moved with them (VAN-5048): nobody pressed anything here, so the hub
 * reads each move from the Toolshed, keeps it among the changes of the
 * Control room, and tells the Platform admins, once.
 */
import { auditRow } from '../audit.ts';
import type { AppContext } from '../context.ts';
import { channelName, maybe } from '../db/db.ts';
import { notifyPerson } from '../notify/notify.ts';
import { HOMES } from '../proving/org.ts';
import { labelOf, people } from '../shared/facts.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { HUB, personSheetHref } from '../web/admin-pane/paths.ts';
import { DIRECTORY } from '../web/change-words.ts';
import { appTitles } from '../web/sprout-console/facts.ts';
import { movesAfter, nameOf, turned } from './holdings.ts';

/** The organizations whose moves are read: every one, where the hub reads a Toolshed. */
export async function moveOrgs(ctx: AppContext): Promise<string[]> {
  return ctx.config.TOOLSHED_URL && ctx.config.TOOLSHED_TOKEN ? (await ctx.db.query<{ id: string }>(HOMES)).map((o) => o.id) : [];
}

const listed = (names: readonly string[]): string => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

export async function readMoves(ctx: AppContext, orgId: string): Promise<{ readonly moves: number }> {
  const after = Number((await maybe<{ moves: string }>(ctx.db, 'select moves from toolshed_reads where org_id = $1', [orgId]))?.moves ?? 0);
  const moves = await movesAfter(ctx, after);
  if (!moves.length) return { moves: 0 };
  const [folk, title] = await Promise.all([people(ctx.db, orgId), appTitles(ctx.db, orgId)]);
  const byAddress = new Map([...folk.byId.values()].flatMap((u) => (u.email ? [[u.email.toLowerCase(), u] as const] : [])));
  const idsOf = (tools: readonly string[] | null | undefined): string[] => [...new Set((tools ?? []).map((t) => nameOf(t)))];
  const seen = moves.map((m) => {
    const u = byAddress.get(m.person.toLowerCase());
    return { serial: m.serial, id: u?.id, name: u ? (u.displayName ?? labelOf(u)) : m.person, got: idsOf(m.gained), lost: idsOf(m.lost) };
  });
  const last = seen.at(-1)!.serial;
  const mine = await ctx.db.transaction(async (tx) => {
    // Another worker that read the same moves kept them first.
    const took = await tx.query('insert into toolshed_reads (org_id, moves) values ($1, $2) on conflict (org_id) do update set moves = excluded.moves where toolshed_reads.moves = $3 returning moves', [orgId, last, after]);
    if (!took.length) return false;
    await turned(tx, orgId);
    for (const m of seen)
      for (const [what, tools] of [['tool.gain', m.got], ['tool.lose', m.lost]] as const)
        if (tools.length) await auditRow(tx, { orgId, who: DIRECTORY, what, surface: 'system', target: m.id ? `user:${m.id}` : 'address', details: { name: m.name, tools, names: tools.map(title) } });
    return true;
  });
  if (!mine) return { moves: 0 };
  const [one] = seen as [(typeof seen)[number], ...typeof seen];
  const alone = new Set(seen.map((m) => m.name)).size === 1;
  const said = [one.got.length ? `They got ${listed(one.got.map(title))}.` : '', one.lost.length ? `They lost ${listed(one.lost.map(title))}.` : ''].filter(Boolean).join(' ');
  const note = alone && seen.length === 1 ? { title: `${one.name} changed teams, and their tools changed too`, body: said, link: one.id ? personSheetHref(one.id) : HUB } : { title: `${new Set(seen.map((m) => m.name)).size} people changed teams, and their tools changed too`, body: 'The Control room lists what each of them got and lost.', link: HUB };
  for (const a of await ctx.db.query<{ id: string }>("select id from users where org_id = $1 and disabled_at is null and pending_since is null and system_role = 'platform' order by id", [orgId])) {
    const n = await notifyPerson(ctx, { orgId, workspaceId: null, userId: a.id, kind: 'insight', title: note.title, body: note.body, link: `${ctx.config.PUBLIC_URL}${note.link}`, once: `tool-moves:${last}` });
    if (n.row) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, a.id), '{"delivered":true}');
  }
  ctx.log.info('toolshed.moves.read', { orgId, moves: seen.length, last });
  return { moves: seen.length };
}
