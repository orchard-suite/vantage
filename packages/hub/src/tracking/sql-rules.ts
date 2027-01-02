/**
 * The SQL rules other rules are built from: whether a ticket an item
 * waits on is closed, and whether what an approval rests on moved
 * (VAN-3111). The facts, the queue, the frontier, and the program reads
 * compose these into their own SQL when their module loads, so they live
 * where nothing of the hub's is imported but SQL that imports nothing
 * itself: composing them never meets an import loop half loaded.
 */
import { MOVED } from '../graph/moved-sql.ts';
import { DEFAULT_LANES, OWN_LANES } from '@vantage/model';
import { CLOSED_TICKET_FACT, DROPPED_TICKET_FACT, UNREADABLE_TICKET_FACT } from '@vantage/connectors';

/**
 * SQL for whether the ticket an `item_links` row (aliased `l`) names is
 * not known to be closed: the connector still reports it, open or
 * unreadable, or has not read since the item named it. A ticket is closed
 * only when a run that finished after the link no longer reports it,
 * reports it closed, or reports it dropped, which holds a wait no more than a dropped item does.
 */
export const TICKET_NOT_CLOSED = `(exists (select 1 from observed_items o where o.source_id = split_part(l.target, ':', 2) and strpos(o.key, ':' || substr(l.target, length(split_part(l.target, ':', 2)) + 9) || '@') > 0 and strpos(o.key, '@${DROPPED_TICKET_FACT}=') = 0 and strpos(o.key, '@${CLOSED_TICKET_FACT}=') = 0)
  or not exists (select 1 from source_runs r where r.source_id = split_part(l.target, ':', 2) and r.status = 'ok' and r.finished_at > coalesce((select max(e.at) from item_events e where e.item_id = l.item_id and e.type = 'linked' and e.data ->> 'rel' = l.rel and e.data ->> 'target' = l.target), now())))`;

/**
 * SQL for a part (aliased `c`) that is a step under the item whose id is
 * `parentSql` (VAN-3139): a task whose kind the parent's kind does not list
 * as its parts. The parent waits on it, and it is never proof of the parent.
 */
export const stepPartSql = (parentSql: string): string =>
  `(exists (select 1 from item_kinds ck where ck.id = c.kind_id and ck.root = 'task') and not exists (select 1 from item_rows pi join item_kinds pk on pk.id = pi.kind_id join item_kinds ck on ck.id = c.kind_id where pi.id = ${parentSql} and coalesce(pk.definition -> 'partIds', '[]'::jsonb) ? ck.id))`;

/** SQL for whether the catalog run an `item_links` row (aliased `l`) names has not ended, as the hub last read it (ORC-1019). */
export const RUN_NOT_ENDED = `(l.target like 'run:%' and not exists (select 1 from catalog_runs cr where cr.run_id = split_part(l.target, '#', 2) and cr.ended_at is not null and cr.org_id = (select ri.org_id from item_rows ri where ri.id = l.item_id)))`;

/** SQL for whether the record an `item_links` row (aliased `l`) names is still unruled: proposed, or accepted with a revision waiting (VAN-3156, VAN-0025). */
export const RECORD_UNRULED = `(l.target like 'record:%' and exists (select 1 from decisions d where d.id = substr(l.target, 8) and (d.status = 'proposed' or (d.status = 'accepted' and d.revision is not null))))`;

/**
 * SQL for whether a wait row (aliased `l`) stands for a person's yes that has not come: a run not ended, or a record not ruled.
 * Such a wait is part of the item's work, so the hub never finishes the item while one is open.
 */
export const YES_OPEN = `(l.rel = 'waits-on' and (${RUN_NOT_ENDED} or ${RECORD_UNRULED}))`;

/** SQL for whether a wait row (aliased `l`) is an epic's wait on other work that is still open: the epic is not finished before it (VAN-3211). */
export const EPIC_WAITS = `(l.rel = 'waits-on' and exists (select 1 from items c where c.parent_id = l.item_id) and exists (select 1 from items w where w.id = l.target and w.class not in ('done', 'parked')))`;

/** SQL for whether the clash a held row (aliased `l`) names still waits (VAN-0025). */
const CLASH_OPEN = `(l.target like 'conflict:%' and exists (select 1 from standard_conflicts c where c.number = substr(l.target, 10)::int and c.state = 'open' and c.org_id = (select ri.org_id from item_rows ri where ri.id = l.item_id)))`;

/** SQL for whether an `item_links` row (aliased `l`) names a release or a pipeline by its commit, and whether that wait has not ended (ship-waits.ts). */
const SHIP = "(l.target like 'release:%' or l.target like 'pipeline:%')";
const SHIP_NOT_ENDED = `(${SHIP} and not exists (select 1 from ship_waits sw where sw.item_id = l.item_id and sw.target = l.target and sw.ended_at is not null))`;

/**
 * SQL for whether what a wait row (aliased `l`) names is still open: an item not done or parked, a ticket not closed, a
 * catalog run not ended, a release or a pipeline not ended, a record not ruled, or a clash not settled. Every reader of an open wait composes this one rule (VAN-3156).
 */
export const OPEN_WAIT = `((l.target like 'ticket:%' and ${TICKET_NOT_CLOSED}) or ${RUN_NOT_ENDED} or ${SHIP_NOT_ENDED} or ${RECORD_UNRULED} or ${CLASH_OPEN} or exists (select 1 from items w where w.id = l.target and w.class not in ('done', 'parked')))`;

/** SQL for when an item (aliased `i`) last changed, in whole milliseconds: a wide lineup holds tens of thousands, and a number is read far faster than a date. */
export const CHANGED = 'floor(extract(epoch from i.updated_at) * 1000)::float8';

/** SQL for what a wait row (aliased `l`) waits on, in the words people use: an item's key, a record's citation, a clash's address, or the ticket or run as linked. */
export const WAIT_NAME = `coalesce((select w.key from items w where w.id = l.target), (select g.prefix || '-' || lpad(d.number::text, 4, '0') from decisions d join decision_registries g on g.id = d.registry_id where l.target like 'record:%' and d.id = substr(l.target, 8)), case when l.target like 'conflict:%' then 'conflicts/' || substr(l.target, 10) end, case when ${SHIP} then 'the ' || split_part(l.target, ':', 1) || ' of ' || regexp_replace(l.target, '^.*/([^/@]+)@(.{1,8}).*$', '\\1@\\2') end, l.target)`;

/** SQL for a wait link's target (aliased `l`) as a person reads it: a name as it stands, and for what is no item plain words, never an id. */
export const WAIT_WORDS = `case when l.target like 'run:%' then 'a run in ' || initcap(split_part(substr(l.target, 5), '#', 1)) when l.target like 'conflict:%' then 'a clash of records' when l.target like 'ticket:%' then coalesce(nullif(regexp_replace(l.target, '^ticket:[^:]*:?', ''), ''), 'a ticket') else ${WAIT_NAME} end`;

/** SQL for whether an item event (aliased `e`) is a wait anyone but the hub took away (VAN-3006): the hub, and a run working by itself, never write that wait again. */
export const TAKEN = "e.type = 'unlinked' and e.data ->> 'rel' = 'waits-on' and e.actor_kind <> 'system'";

/**
 * SQL rows (item_id, record_id): the records an open item rests on (VAN-0025). The records it or its parent
 * links as their decision, and the records its own body cites, as the citation index keeps them. Read, never stored.
 * An item the hub filed itself (a check, an insight, a checkpoint's ask) is about a record, never built on one, so it rests on none.
 */
export const ITEM_GROUND = `(select g.item_id, g.record_id from (select l.item_id, l.target as record_id from item_links l where l.rel = 'decision'
  union select c.id, l.target from item_rows c join item_links l on l.item_id = c.parent_id and l.rel = 'decision'
  union select k.source_id, k.target_id from links k where k.source_kind = 'item' and k.rel = 'cites' and k.target_id is not null) g
  where not exists (select 1 from item_events ce where ce.item_id = g.item_id and ce.type = 'created' and ce.actor_kind = 'system'))`;

/**
 * SQL rows (org_id, target, record_id): each decision that waits on a person, and the records its ruling would
 * change (VAN-0025). A proposed record changes what it supersedes; a revision waiting on an
 * accepted record changes that record; an open clash changes the record its pick amends, or every record it names.
 */
export const WAITING_GROUND = `(select d.org_id, 'record:' || d.id as target, d.supersedes_id as record_id from decisions d
    where d.status = 'proposed' and d.supersedes_id is not null
  union all select d.org_id, 'record:' || d.id, d.id from decisions d where d.status = 'accepted' and d.revision is not null
  union all select c.org_id, 'conflict:' || c.number, x.id from standard_conflicts c
    cross join lateral jsonb_array_elements_text(case when c.pick ->> 'way' = 'amend' and c.pick ? 'amend' then jsonb_build_array(c.pick ->> 'amend') else c.lines end) x(id)
    where c.state = 'open' and c.kind = 'records')`;

/**
 * SQL rows (item_id, target): the open items a waiting decision holds (VAN-0025). It holds the work that rests on
 * a record its ruling would change, and nothing else, until it is ruled or someone says the work stands either way:
 * on the item, or as a `holds` mark in the revision that waits.
 */
export const HELD = `(select distinct g.item_id, w.target from ${WAITING_GROUND} w join ${ITEM_GROUND} g on g.record_id = w.record_id
  join item_rows hi on hi.id = g.item_id and hi.org_id = w.org_id and hi.class not in ('done', 'parked') and hi.discarded is null
  where not exists (select 1 from item_events se where se.item_id = g.item_id and se.type = 'stood' and se.data ->> 'on' = w.target)
    and not exists (select 1 from decisions rd where rd.id = w.record_id and w.target = 'record:' || rd.id and rd.revision #>> array['patch', 'touches', hi.key] = 'holds'))`;

/**
 * SQL rows (item_id, rel, target) of every wait an item has: the `waits-on` links it holds, and each hold a
 * waiting decision puts on it as `held`. Every reader of an item's waits reads them from here, as `l`.
 */
export const WAIT_LINKS = `(select item_id, rel, target from item_links where rel = 'waits-on' union all select item_id, 'held', target from ${HELD} h)`;

/** SQL for whether a person (`user`) writes the space aliased `lw`: its owner, or an author under a grant of their own, of a team of theirs, or of the whole organization. */
const writesSql = (user: string): string =>
  `(lw.owner_user_id = ${user} or exists (select 1 from grants mg where mg.workspace_id = lw.id and mg.role = 'author' and ${subjectSql('mg', user)}))`;

/** SQL for whether a person (`user`) writes a space (`ws`). */
export const writerSql = (ws: string, user: string): string => `exists (select 1 from workspaces lw where lw.id = ${ws} and ${writesSql(user)})`;

/** SQL for whether a row of grants or filers (aliased `a`) on the space aliased `lw` names a person: them, a team of theirs, or the organization. */
const subjectSql = (a: string, user: string): string =>
  `((${a}.subject_kind = 'org' and ${a}.subject_id = lw.org_id) or (${a}.subject_kind = 'user' and ${a}.subject_id = ${user}) or (${a}.subject_kind = 'team' and ${a}.subject_id in (select tm.team_id from team_members tm where tm.user_id = ${user})))`;

/** SQL for whether a person (`user`) works or runs the service desk of the space aliased `lw` (VAN-5108). */
const desksSql = (user: string): string =>
  `exists (select 1 from desk_people dp where dp.workspace_id = lw.id and dp.standing <> 'reader' and ((dp.subject_kind = 'user' and dp.subject_id = ${user}) or (dp.subject_kind = 'team' and dp.subject_id in (select tm.team_id from team_members tm where tm.user_id = ${user}))))`;

/** SQL for whether a person (`user`) works or runs the service desk of a space (`ws`), so what they write on its requests is their team's word. */
export const deskSql = (ws: string, user: string): string => `exists (select 1 from workspaces lw where lw.id = ${ws} and ${desksSql(user)})`;

/** SQL for whether a person (`user`) manages the owner of the space aliased `lw`, however far above. The walk up keeps each once, so a loop in the org tree ends it. */
const managesSql = (user: string): string =>
  `${user} in (with recursive up (id) as (select pm.manager_id from person_managers pm where pm.org_id = lw.org_id and pm.user_id = lw.owner_user_id union select pm.manager_id from up join person_managers pm on pm.org_id = lw.org_id and pm.user_id = up.id) select up.id from up)`;

/** SQL for whether a person (`user`) is the manager the organization's tree names for the owner of the space aliased `lw`: the next one up, and nobody above them. */
const directSql = (user: string): string => `exists (select 1 from person_managers dm where dm.org_id = lw.org_id and dm.user_id = lw.owner_user_id and dm.manager_id = ${user})`;

/** SQL for whether a space (`ws`) is a person's own and `user` is that person's manager, its one asker (VAN-3155 point 19). */
export const ownManagerSql = (ws: string, user: string): string => `exists (select 1 from workspaces lw where lw.id = ${ws} and lw.kind = 'personal' and ${directSql(user)})`;

/** SQL for a space (by its alias) whose owner's managers are its stakeholders though nobody named them: a team's. A person's own space is a desk of one, an area opens to whom it clears, and a restricted space to whom it names (VAN-3155 points 13 and 19). */
export const managersHold = (a: string): string => `(${a}.kind = 'team' and ${a}.level is distinct from 'restricted')`;

/** SQL for whether a person (`user`) is a stakeholder of the space aliased `lw` by managing its owner (VAN-3155 point 13). */
const impliedSql = (user: string): string => `(${managersHold('lw')} and ${managesSql(user)})`;

/** SQL for whether a person (`user`) is a stakeholder of a space (`ws`) by managing its owner, whatever more the space gives them. */
export const managerStakeSql = (ws: string, user: string): string => `exists (select 1 from workspaces lw where lw.id = ${ws} and ${impliedSql(user)})`;

/** SQL for whether a person (`user`) is a stakeholder of the space aliased `lw`: named one or managing its owner, and given nothing more there. */
const stakesSql = (user: string): string =>
  `((exists (select 1 from filers sf where sf.workspace_id = lw.id and sf.role = 'stakeholder' and ${subjectSql('sf', user)}) or ${impliedSql(user)})
    and lw.owner_user_id is distinct from ${user} and not exists (select 1 from grants sg where sg.workspace_id = lw.id and ${subjectSql('sg', user)}))`;

/** SQL for whether a person (`user`) is a stakeholder of a space (`ws`), and nothing more there. */
export const stakeholderSql = (ws: string, user: string): string => `exists (select 1 from workspaces lw where lw.id = ${ws} and ${stakesSql(user)})`;

/**
 * SQL for the ids of every space a person is a stakeholder of, as an array, whatever more a space gives them. It
 * names no row of the query around it, so a list works it out once. `user` and `teams` name the parameters that hold them.
 */
export const stakedSpacesSql = (user: string, teams: string): string => {
  const org = `(select su.org_id from users su where su.id = ${user})`;
  return `array(select sf.workspace_id from filers sf where sf.role = 'stakeholder' and ((sf.subject_kind = 'org' and sf.subject_id = ${org}) or (sf.subject_kind = 'user' and sf.subject_id = ${user}) or (sf.subject_kind = 'team' and sf.subject_id = any(${teams}::text[])))
    union select sw.id from workspaces sw where sw.org_id = ${org} and ${managersHold('sw')} and sw.owner_user_id in (
      with recursive below (id) as (select pm.user_id from person_managers pm where pm.org_id = ${org} and pm.manager_id = ${user} union select pm.user_id from below join person_managers pm on pm.org_id = ${org} and pm.manager_id = below.id) select below.id from below))`;
};

/** SQL for whether a person (`user`) may file a request into a space (`ws`): a member of it, one of its filers, one who works its desk, or a stakeholder of it, named or by managing its owner. Into a person's own space only their manager does. */
export const filesSql = (ws: string, user: string): string =>
  `exists (select 1 from workspaces lw where lw.id = ${ws} and case when lw.kind = 'personal' then ${directSql(user)} else (lw.owner_user_id = ${user} or exists (select 1 from grants fg where fg.workspace_id = lw.id and ${subjectSql('fg', user)}) or exists (select 1 from filers ff where ff.workspace_id = lw.id and ${subjectSql('ff', user)}) or ${desksSql(user)} or ${impliedSql(user)}) end)`;

/** SQL for whether a person is outside the organization: someone who only ever wrote to it. */
const outsideSql = (user: string): string => `exists (select 1 from users ou where ou.id = ${user} and ou.outside)`;

/** SQL for whether one holder of a lane (`h.who`) of the space aliased `lw` is the person `user`. */
const holdsSql = (user: string): string =>
  `case h.who when 'org' then not ${outsideSql(user)} when 'writers' then ${writesSql(user)}
    when 'filers' then exists (select 1 from filers mf where mf.workspace_id = lw.id and ${subjectSql('mf', user)})
    when 'stakeholders' then ${stakesSql(user)}
    when 'managers' then ${managesSql(user)}
    else h.who = 'user:' || ${user} or (h.who like 'team:%' and exists (select 1 from team_members tm where tm.team_id = substr(h.who, 6) and tm.user_id = ${user})) end`;

/**
 * SQL for whether the catalog list of a lane (`l.lane`) of the space aliased `lw` holds the person `user`, as the
 * catalog last said of them when they wrote (VAN-3163 point 1). A lane renamed since is the first a list still holds.
 */
const listedSql = (user: string): string =>
  `l.lane ? 'catalog' and exists (select 1 from lane_contacts lc where lc.workspace_id = lw.id and lc.user_id = ${user} and ${outsideSql(user)}
    and (lc.lane = l.lane ->> 'name' or not exists (select 1 from jsonb_array_elements(ls.lanes) o(lane) where o.lane ? 'catalog' and o.lane ->> 'name' = lc.lane)))`;

/**
 * SQL for the lane a person (`user`) enters in a space (`ws`), as its JSON (VAN-3155 points 1 and 2): the first of
 * the space's lanes that holds them, else its last. The one rule for a lane: a card, the gate, a list, and the answer
 * a product gets all read it, now, and nothing keeps it. A person's own space has the one lane its manager holds, and
 * puts nobody else in one.
 */
export const laneSql = (ws: string, user: string): string =>
  `(select case when lw.kind = 'personal' then case when ${directSql(user)} then '${JSON.stringify(OWN_LANES[0])}'::jsonb end else coalesce((select l.lane from jsonb_array_elements(ls.lanes) with ordinality l(lane, n) where exists (select 1 from jsonb_array_elements_text(l.lane -> 'holders') h(who) where ${holdsSql(user)}) or (${listedSql(user)}) order by l.n limit 1), ls.lanes -> -1) end
    from workspaces lw cross join lateral (select coalesce(lw.settings -> 'lanes', '${JSON.stringify(DEFAULT_LANES)}'::jsonb) as lanes) ls where lw.id = ${ws})`;

/** The tables a lane is read from, so a request that writes one reads the lane again. */
export const LANE_READS = ['workspaces', 'grants', 'filers', 'team_members', 'person_managers', 'desk_people', 'users', 'lane_contacts'] as const;

/** SQL for whether a change this person sends into this space is weighed before anyone accepts it: their lane's gate. */
const weighsSql = (ws: string, user: string): string => `coalesce((${laneSql(ws, user)} -> 'gate' ->> 'weigh')::boolean, false)`;

/**
 * SQL for an item (aliased `i`) that is weighed on arrival (VAN-3214, VAN-3155): its asker's lane says so, or it came
 * from an item whose asker's lane does. Read now, so a person who joins the team stops being outside it.
 */
export const ASKED_OUTSIDE = `((i.asker_id is not null and ${weighsSql('i.workspace_id', 'i.asker_id')})
  or exists (select 1 from item_links cf join items src on src.id = cf.target where cf.item_id = i.id and cf.rel = 'came-from' and src.asker_id is not null and ${weighsSql('src.workspace_id', 'src.asker_id')}))`;

/** SQL for an item (aliased `i`) someone other than its space's writers asked for: their request is answered, never taken on by its filing. */
export const ASKED_BY_READER = `(i.asker_id is not null and not ${writerSql('i.workspace_id', 'i.asker_id')})`;

/** SQL for whether the ticket an `item_links` row (aliased `l`) names is one its connector last reported it cannot read. */
export const TICKET_UNREADABLE = `exists (select 1 from observed_items o where o.source_id = split_part(l.target, ':', 2) and strpos(o.key, ':' || substr(l.target, length(split_part(l.target, ':', 2)) + 9) || '@${UNREADABLE_TICKET_FACT}=') > 0)`;

/** Something the approval pinned is not as it was: a line of the one index of what every claim rests on (VAN-3221). */
const PIN_MOVED = `select 1 from supports s where s.holder_id = i.id and s.slot = 'pin' and ${MOVED}`;
/** A record accepted since the pin, on a seam of a pinned record, that the pin and the item do not name. */
const SEAM_MOVED = `select 1 from jsonb_to_recordset(i.footing -> 'records') f(id text, v text) join spine_seams a on a.decision_id = f.id join spine_seams b on b.workspace_id = a.workspace_id and b.n = a.n join decisions r on r.id = b.decision_id
  where r.status = 'accepted' and r.accepted_at > (i.footing ->> 'at')::timestamptz and not (i.footing -> 'records') @> jsonb_build_array(jsonb_build_object('id', r.id))
    and not exists (select 1 from item_links il where il.item_id = i.id and il.rel = 'decision' and il.target = r.id)`;

/** A release that shipped code under a pinned box since the pin, by a commit that does not name the item, that no verdict judged (VAN-0007). */
const CODE_MOVED = `select 1 from jsonb_to_recordset(i.footing -> 'boxes') f(id text, v text) join box_shipments s on s.thing_id = f.id
  where s.at > (i.footing ->> 'at')::timestamptz and not exists (select 1 from item_keys x where x.item_id = i.id and x.key = any(s.items)) and not coalesce(i.footing -> 'shipped', '[]'::jsonb) ? (s.repository || '@' || s.tag)`;

/** SQL for an item (aliased `i`, its kind `k`) that is open and past the approval that pinned its footing: no approval leaves the state it stands in. */
export const pinnedSql = (i: string, k: string): string => `(${i}.footing is not null and ${i}.class not in ('done', 'parked')
  and not exists (select 1 from jsonb_array_elements(${k}.definition -> 'moves') sm where sm ->> 'from' = ${i}.state and coalesce((sm ->> 'approval')::boolean, false)))`;

/** The item (aliased `i`, its kind `k`) is open and past the approval that pinned its footing. */
export const PINNED = pinnedSql('i', 'k');

/**
 * SQL for an item an `item_links` row (aliased `l`) waits on whose answer the plan still lacks (VAN-3204): open, and
 * its own plan not approved. A wait on an item whose plan is approved is build order, which holds the start and never the approval.
 */
export const UNANSWERED_WAIT = `exists (select 1 from items w join item_kinds wk on wk.id = w.kind_id where w.id = l.target and w.class not in ('done', 'parked') and not ${pinnedSql('w', 'wk')})`;

/**
 * The item (aliased `i`, its kind `k`) is stale (VAN-3111): open, past the
 * approval that pinned its footing (no approval leaves the state it stands
 * in), and something in that footing moved. The stale fact, the agent
 * queue, and a claim read this one rule.
 */
export const STALE = `(${PINNED}
  and (exists (${PIN_MOVED}) or exists (${SEAM_MOVED}) or exists (${CODE_MOVED})))`;
