/**
 * What applies to a person (VAN-5066): the facts a widget kind's need and a
 * rail place are judged by (`needs.ts`), read from what the hub already
 * holds in one statement, once a request. A person has an agent once one
 * is registered for them; work once they own, hold, or held an item; a
 * program once they steward one; a goal once one is set this year that
 * they may see. Today leaves out a kind whose need is not met, and the
 * rail a place whose need is not met, unless the person shows it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { addressesIn } from '../auth/people.ts';
import { once } from '../load/loader.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { GOAL_ROOT } from '../tracking/my-goals.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { liveWorkspace } from '../in-service.ts';
import { filesSql, writerSql } from '../tracking/sql-rules.ts';
import { desksOf } from '../service-desk/roster.ts';
import type { Facts } from './needs.ts';

/** The reader's facts, read once a request. */
export async function factsOf(ctx: AppContext, p: Principal, year = new Date().getUTCFullYear()): Promise<Facts> {
  return once(`facts\n${p.userId}\n${year}`, ['agents', 'items', 'item_rows', 'scopes', 'person_addresses', 'grants', 'filers', 'team_members', 'person_managers', 'item_kinds', 'workspaces', 'desk_people'], async () => {
    const scopes = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
    const stewards = addressesIn(scopes.filter((s) => s.kind === 'program' && s.steward).flatMap((s) => [s.steward!, ...(s.stewardAddresses ?? [])]));
    const reach = await reachOf(ctx, p);
    const vis = visibleWhere(reach, 7);
    // The tickets of a desk someone works are on its page, so they are no reason for a place that shows planned work.
    const desks = reach.desks ?? [];
    const [stood, [row]] = await Promise.all([
      desks.length ? undefined : desksOf(ctx.dbRead, p),
      ctx.dbRead.query<Omit<Facts, 'asker' | 'catalog'> & { readonly asker: boolean }>(
        `select exists (select 1 from agents where org_id = $1 and user_id = $2) as agents,
           exists (select 1 from item_rows r where r.org_id = $1 and ((r.owner_kind = 'user' and r.owner_id = $2) or r.claim_user = $2)
             and not (r.workspace_id = any($${7 + vis.params.length}::text[]) and exists (select 1 from item_kinds rk where rk.id = r.kind_id and rk.root = 'request'))) as work,
           exists (select 1 from person_addresses where org_id = $1 and user_id = $2 and address = any($3::text[])) as programs,
           exists (select 1 from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
             where i.org_id = $1 and ${GOAL_ROOT} and ${liveWorkspace('w')} and i.state <> 'dropped'
               and (i.labels ->> 'year' = $4 or (i.labels ->> 'start' <= $6 and i.labels ->> 'end' >= $5)) and ${vis.sql}) as goals,
           not exists (select 1 from workspaces aw where aw.org_id = $1 and aw.kind <> 'personal' and ${liveWorkspace('aw')} and ${writerSql('aw.id', '$2::text')})
             and (exists (select 1 from items ai join item_kinds ak on ak.id = ai.kind_id where ai.org_id = $1 and ak.root = 'request' and (ai.asker_id = $2 or ai.askers ? $2))
               or exists (select 1 from item_kinds dk join workspaces dw on dw.id = dk.workspace_id where dw.org_id = $1 and dk.root = 'request' and dw.kind <> 'personal' and ${liveWorkspace('dw')} and ${filesSql('dw.id', '$2::text')})
               or exists (select 1 from workspaces pw where pw.org_id = $1 and pw.kind = 'personal' and ${liveWorkspace('pw')} and ${filesSql('pw.id', '$2::text')})) as asker`,
        [p.orgId, p.userId, stewards, String(year), `${year}-01-01`, `${year}-12-31`, ...vis.params, desks],
      ),
    ]);
    return { agents: row?.agents === true, work: row?.work === true, programs: row?.programs === true, goals: row?.goals === true, ...(desks.length || stood?.length ? { desk: desks.length ? ('works' as const) : ('reads' as const) } : {}), ...(!desks.length && row?.asker ? { asker: true as const } : {}), ...(catalogAsk(ctx.config) ? { catalog: true as const } : {}) };
  });
}
