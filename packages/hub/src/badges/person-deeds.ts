/**
 * What a person did, read from the pages, records, comments, and settings
 * they hold (VAN-5102). Each group is worked out whole for one person, so a
 * thing taken back leaves the count, and a rule that changes corrects the
 * past. `hears` names the acts, as the audit log writes them, that can
 * change a group: a pass reads only the groups its people touched.
 *
 * In every statement `$1` is the organization, `$2` the person, and `$3`
 * their address in lower case, as a record names the people who decide it.
 */
export interface Group {
  readonly name: string;
  readonly hears: RegExp;
  /** Each deed and the statement that answers thing and at, in this person's name. */
  readonly rules: readonly (readonly [deed: string, sql: string])[];
}

const MIRRORED = 'exists (select 1 from workspace_mirror_pages m where m.document_id = d.id)';
/** The act was a job's: a routine wrote in the person's name within the same moment. */
const byJob = (at: string): string =>
  `exists (select 1 from audit a where a.org_id = $1 and a.at between ${at} - interval '3 seconds' and ${at} + interval '3 seconds' and split_part(a.who, ' ', 1) = $2 and a.surface not in ('worker', 'system') and a.run_kind like 'routine%')`;
/** Pages cut out of another page come in a burst, one act for each. */
const CUT = "exists (select 1 from audit a where a.org_id = $1 and a.at between d.created_at - interval '2 minutes' and d.created_at + interval '2 minutes' and split_part(a.who, ' ', 1) = $2 and a.what in ('document.split', 'import.run', 'bundle.apply'))";
const FIRST = 'join lateral (select v.surface, v.author_user_id from versions v where v.document_id = d.id order by v.created_at limit 1) f on true';
/** A document this person made: never a mirror's, a job's, or a piece cut out of another page. */
const doc = (where: string): string => `select d.id as thing, d.created_at as at from documents d ${FIRST} where d.org_id = $1 and d.created_by = $2 and ${where} and not ${MIRRORED} and f.surface in ('api', 'mcp', 'browser') and not ${byJob('d.created_at')} and not ${CUT}`;
const NAMED = "exists (select 1 from jsonb_array_elements_text(d.deciders) w where lower(w) = $3)";
/** A record that names this person and quotes them: only then is it their decision. */
const DECIDED = `d.org_id = $1 and d.status = 'accepted' and ${NAMED} and jsonb_array_length(coalesce(d.said, '[]')) > 0`;
const DECIDED_AT = 'coalesce(d.accepted_at, d.decided_on::timestamptz)';
/** An act in the audit log: their own or their agent's, or, by hand, theirs on the hub's own pages. */
const did = (what: string, o: { readonly hand?: true; readonly thing?: string; readonly and?: string } = {}): string =>
  `select ${o.thing ?? "coalesce(nullif(a.target, ''), a.id)"} as thing, a.at from audit a where a.org_id = $1 and split_part(a.who, ' ', 1) = $2 and a.what ${what.includes('%') ? 'like' : '='} '${what}' and a.run_kind is null and ${o.hand ? "a.surface = 'browser' and a.agent is null" : "a.surface not in ('worker', 'system')"}${o.and ? ` and ${o.and}` : ''}`;
const pref = (where: string): string => `select 'once' as thing, updated_at as at from person_prefs where user_id = $2 and ${where}`;
const card = (...ids: readonly string[]): string => pref(`name = 'sprout.cards' and (${ids.map((c) => `coalesce(value->'${c}', '{}') <> '{}'::jsonb`).join(' or ')})`);
const OTHERS = 'u.id <> $2 and exists (select 1 from badge_people b where b.user_id = u.id and b.arrived_at is not null)';

export const GROUPS: readonly Group[] = [
  {
    name: 'documents',
    hears: /^(document|workspace\.import|style|things|link)/,
    rules: [
      ['page', doc("d.form = 'pages'")],
      ['diagram', doc("d.form = 'diagram' and coalesce((select v.errors from versions v where v.id = d.head_version_id), 0) = 0")],
      ['deck', doc("d.form = 'deck'")],
      ['style', doc("d.form = 'style' and exists (select 1 from document_editions e where e.document_id = d.id)")],
      ['style-used', "select d.id as thing, min(k.created_at) as at from documents d join workspaces w on w.id = d.workspace_id join documents k on k.org_id = $1 and k.form = 'deck' and k.created_by is distinct from $2 join versions v on v.id = k.head_version_id and v.yaml like '%style: ' || w.slug || '/' || d.slug || '%' where d.org_id = $1 and d.created_by = $2 and d.form = 'style' group by 1"],
      ['form', `select x.form as thing, min(x.at) as at from (select d.form, d.created_at as at from documents d where d.org_id = $1 and d.created_by = $2 and d.form in ('pages', 'diagram', 'deck') and not ${MIRRORED} union all select 'dashboard', b.created_at from dashboards b where b.org_id = $1 and b.created_by = $2) x group by 1`],
      ['guide-page', `select d.id || '/' || g.page as thing, t.created_at as at from guide_pages g join documents d on d.id = g.guide join things t on t.home_id = d.id and t.org_id = $1 and t.path = 'pages/' || g.page || '.md' join lateral (select v.author_user_id from versions v where v.document_id = d.id and v.created_at <= t.created_at + interval '5 seconds' order by v.created_at desc limit 1) w on w.author_user_id = $2 where g.org_id = $1`],
      ['help-page', `select d.id || '/' || t.path as thing, t.created_at as at from workspaces h join documents d on d.id = h.settings->>'help' and d.workspace_id = h.id join things t on t.home_id = d.id and t.org_id = $1 and t.path like 'pages/%.md' join lateral (select v.author_user_id from versions v where v.document_id = d.id and v.created_at <= t.created_at + interval '5 seconds' order by v.created_at desc limit 1) w on w.author_user_id = $2 where h.org_id = $1`],
      ['own-types', `select k.id as thing, min(v.created_at) as at from versions v join item_kinds k on k.document_id = v.document_id where v.org_id = $1 and v.author_user_id = $2 and v.surface in ('api', 'mcp', 'browser') and k.definition->>'base' = 'request' and v.yaml ~ '\\n\\s+types:' group by 1`],
      ['bound', `select d.id as thing, d.created_at as at from documents d where d.org_id = $1 and d.created_by = $2 and d.form = 'diagram' and jsonb_typeof(to_jsonb(d.bind_sources)) = 'array' and jsonb_array_length(to_jsonb(d.bind_sources)) > 0 and (select count(*) from versions v where v.document_id = d.id) > 1`],
      ['helped', `select v.document_id as thing, min(v.created_at) as at from versions v join documents d on d.id = v.document_id join workspaces w on w.id = d.workspace_id where v.org_id = $1 and v.author_user_id = $2 and v.surface in ('api', 'mcp', 'browser') and d.created_by <> $2 and w.kind <> 'personal' and w.owner_user_id is distinct from $2 and not ${MIRRORED}
        and not exists (select 1 from grants g where g.workspace_id = d.workspace_id and g.role = 'owner' and g.subject_id = $2) and not exists (select 1 from space_leads s where s.workspace_id = d.workspace_id and s.user_id = $2) and not ${byJob('v.created_at')} group by 1`],
      ['freshened', `select v.document_id || ':' || v.id as thing, v.created_at as at from versions v join documents d on d.id = v.document_id join lateral (select o.created_at from versions o where o.document_id = v.document_id and o.created_at < v.created_at order by o.created_at desc limit 1) b on b.created_at < v.created_at - interval '6 months' where v.org_id = $1 and v.author_user_id = $2 and v.surface in ('api', 'mcp', 'browser') and not ${MIRRORED}`],
      ['linked-to', `select l.source_id as thing, min(coalesce(sd.created_at, si.created_at, sr.created_at)) as at from (select t.id from documents d join things t on t.org_id = $1 and (t.id = d.id or t.home_id = d.id) where d.org_id = $1 and d.created_by = $2 union select r.id from decisions r where r.org_id = $1 and r.created_by = $2) o
        join links l on l.org_id = $1 and l.target_id = o.id left join documents sd on l.source_kind = 'document' and sd.id = l.source_id left join item_rows si on l.source_kind = 'item' and si.id = l.source_id left join decisions sr on l.source_kind = 'decision' and sr.id = l.source_id
        join users u on u.id = coalesce(sd.created_by, si.asker_id, sr.created_by) and ${OTHERS} group by 1`],
      ['brought', did('document.import', { thing: 'a.id' })],
      ['brought', did('workspace.import', { thing: 'a.id' })],
      ['restored', "select v.document_id as thing, v.created_at as at from versions v join documents d on d.id = v.document_id where v.org_id = $1 and v.author_user_id = $2 and v.message like 'restore: version %' and not exists (select 1 from versions n where n.document_id = v.document_id and n.created_at > v.created_at and n.message like 'restore: version %')"],
      ['exported', did('document.export')],
      ['foldered', did('folder.create')],
      ['foldered', did('document.move', { and: "a.details::text like '%folder%'" })],
      ['road-show', "select d.id as thing, d.created_at as at from documents d join versions v on v.id = d.head_version_id where d.org_id = $1 and d.created_by = $2 and d.form in ('pages', 'deck') and v.yaml like '%roadmap%' and v.yaml ~ 'kind: *roadmap|view:[a-z0-9-]*roadmap'"],
    ],
  },
  {
    name: 'decisions',
    hears: /^(decision|record|registry|standard)/,
    rules: [
      ['decided', `select d.id as thing, ${DECIDED_AT} as at from decisions d where ${DECIDED}`],
      ['rule', `with latest as materialized (select distinct on (scope) scope, version from standard_editions where org_id = $1 order by scope, version desc), named as (select x->>'record' as id from latest l join standard_editions s on s.org_id = $1 and s.scope = l.scope and s.version = l.version cross join lateral jsonb_array_elements(case when jsonb_typeof(s.body->'lines') = 'array' then s.body->'lines' else '[]' end) x group by 1 having count(distinct s.scope) > 1)
        select d.id as thing, ${DECIDED_AT} as at from decisions d join named n on n.id = d.id where ${DECIDED}`],
      ['took-a-note', "select a.id as thing, a.at from audit a join sprout_conversations c on c.user_id = $2 and c.day is not null and c.job_run is null and a.run like 'agent:%:' || c.id where a.org_id = $1 and split_part(a.who, ' ', 1) = $2 and a.what like 'decision.%' and a.run is not null"],
      ['changed-mind', `select d.id as thing, coalesce(n.accepted_at, d.updated_at) as at from decisions d join decisions n on n.id = d.superseded_by_id where d.org_id = $1 and ${NAMED} and exists (select 1 from jsonb_array_elements_text(n.deciders) w where lower(w) = $3)`],
      ['settled', did('record.conflict.settle', { hand: true, thing: 'a.id' })],
      ['settled', 'select number::text as thing, ruled_at as at from standard_conflicts where org_id = $1 and (ruled_by = $2 or lower(ruled_by) = $3) and ruled_at is not null'],
      ['registry', 'select id as thing, created_at as at from decision_registries where org_id = $1 and created_by = $2'],
      ['registry', did('registry.import')],
    ],
  },
  {
    name: 'talk',
    hears: /^(comment|reaction|page|journal|recording)/,
    rules: [
      ['point', "select id::text as thing, updated_at as at from page_comments where org_id = $1 and user_id = $2 and result = 'changed'"],
      ['point', 'select c.id as thing, coalesce(c.resolved_at, (select min(r.created_at) from comments r where r.reply_to = c.id and r.author_user_id <> $2)) as at from comments c where c.org_id = $1 and c.author_user_id = $2 and c.agent is null and (c.resolved_at is not null or exists (select 1 from comments r where r.reply_to = c.id and r.author_user_id <> $2))'],
      ['listened', 'select c.id as thing, c.resolved_at as at from comments c left join documents d on d.id = c.document_id left join decisions r on r.id = c.decision_id where c.org_id = $1 and coalesce(d.created_by, r.created_by) = $2 and c.resolved_at is not null and c.author_user_id <> $2'],
      ['guide-fixed', "select id::text as thing, updated_at as at from page_comments where org_id = $1 and user_id = $2 and result = 'changed' and (address like 'help%' or page like '%/guide%')"],
      ['mentioned', 'select c.id as thing, c.created_at as at from comment_mentions m join comments c on c.id = m.comment_id where m.org_id = $1 and c.author_user_id = $2 and c.agent is null and m.user_id <> $2'],
      ['asked-sprout-aloud', "select c.id as thing, c.created_at as at from comments c where c.org_id = $1 and c.author_user_id = $2 and c.agent is null and c.text ~* '(^|[^A-Za-z0-9_.<@])@sprout'"],
      ['reacted', "select coalesce(r.comment_id, r.document_id || ':' || coalesce(r.box_id, r.view_id, '')) as thing, r.created_at as at from reactions r left join comments c on c.id = r.comment_id left join documents d on d.id = r.document_id where r.org_id = $1 and r.user_id = $2 and coalesce(c.author_user_id, d.created_by) is distinct from $2"],
      ['journal', "select day::text as thing, min(created_at) as at from journal_versions where org_id = $1 and author_user_id = $2 and agent is null and surface = 'browser' group by 1"],
      ['voice-over', 'select id as thing, created_at as at from recordings where org_id = $1 and author_user_id = $2'],
      ['side-question', 'select id as thing, sent_at as at from sprout_conversations where org_id = $1 and user_id = $2 and side and forked_from is not null and sent_at is not null and job_run is null'],
      ['right-room', "select id as thing, sent_at as at from sprout_conversations where org_id = $1 and user_id = $2 and in_space is not null and day is null and sent_at is not null and job_run is null"],
      ['red-pen', 'select b.id as thing, b.sent_at as at from comment_batches b where b.org_id = $1 and b.user_id = $2 and b.conversation_id is not null and b.sent_at is not null'],
    ],
  },
  {
    name: 'spaces',
    hears: /^(workspace|invite|grant|user|team|guest_link|publication|connector|connection|scopes|status|friction|area|hub|sprout\.settings)/,
    rules: [
      ['space-used', "select w.id as thing, w.created_at as at from workspaces w where w.org_id = $1 and w.kind <> 'personal' and exists (select 1 from audit a where a.org_id = $1 and split_part(a.who, ' ', 1) = $2 and a.what = 'workspace.create' and a.surface not in ('worker', 'system') and (a.target = 'workspace:' || w.id or a.target = w.slug or a.target = 'workspace:' || w.slug)) and (select count(distinct v.author_user_id) from versions v join documents d on d.id = v.document_id where d.workspace_id = w.id and v.author_user_id <> $2 and v.surface in ('api', 'mcp', 'browser')) >= 3"],
      ['opened-outside', 'select id as thing, created_at as at from guest_links where org_id = $1 and created_by = $2 and opens > 0'],
      ['welcomed', "select i.id as thing, i.accepted_at as at from invites i join users u on u.org_id = $1 and lower(u.email) = lower(i.email) where i.org_id = $1 and i.invited_by = $2 and i.accepted_at is not null and exists (select 1 from audit a where a.org_id = $1 and split_part(a.who, ' ', 1) = u.id and a.surface not in ('worker', 'system') and a.what not like 'auth.%')"],
      ['connected', "select connector as thing, min(created_at) as at from sources where org_id = $1 and created_by = $2 and enabled and to_jsonb(last_run)->>'status' = 'ok' group by 1"],
      ['moved-in', did('workspace.mirror.cut')],
      ['view-saved', "select slug as thing, created_at as at from saved_queries where org_id = $1 and owner_id = $2 and origin is null"],
      ['view-saved', did('workspace.board-view')],
      ['dashboard', 'select id as thing, created_at as at from dashboards where org_id = $1 and created_by = $2'],
      ['panel', `select id as thing, created_at as at from dashboards where org_id = $1 and created_by = $2 and widgets::text like '%"panel"%'`],
      ['pinned', `select id as thing, created_at as at from dashboards where org_id = $1 and created_by = $2 and widgets::text ~ '"(item|goal)"'`],
      ['kind-used', "select k.id as thing, k.created_at as at from item_kinds k join documents d on d.id = k.document_id where k.org_id = $1 and d.created_by = $2 and (select coalesce(sum(n), 0) from event_tallies t where t.org_id = $1 and t.kind_id = k.id and t.type = 'created' and t.actor_kind in ('person', 'agent', 'token')) >= 10"],
      ['told-story', "select scope || ':' || number as thing, published_at as at from status_editions where org_id = $1 and published_at is not null and published_by = $2 and coalesce(words, '') <> ''"],
      ['smoothed', 'select slug as thing, updated_at as at from friction_points where org_id = $1 and created_by = $2 and fixed_by is not null'],
      ['house', did('sprout.settings.save', { thing: "'sprout'" })],
      ['house', did('hub.settings%', { thing: "'look'" })],
      ['house', did('invite.create', { thing: "'people'" })],
      ['house', did('user.update', { thing: "'people'" })],
      ['tool-on', did('tools.switch.on')],
      ['house-voice', "select workspace_id as thing, min(created_at) as at from sprout_layers where org_id = $1 and author_id = $2 and workspace_id is not null and coalesce(text, '') <> '' group by 1"],
      ['coached', `select coalesce(l.workspace_id, l.domain, 'everyone') as thing, min(l.created_at) as at from sprout_layers l where l.org_id = $1 and l.author_id = $2 and coalesce(l.text, '') <> '' and l.settled_at is not null and l.persona is null and (l.workspace_id is null or exists (select 1 from grants g where g.workspace_id = l.workspace_id and g.subject_id <> $2)) group by 1`],
      ['team', did('team.create')],
      ['desk-help', did('workspace.update', { and: "coalesce(a.details->'settings'->>'help', '') <> ''" })],
      ['desk-mail', did('workspace.update', { and: "coalesce(a.details->'settings'->>'mail', '') <> ''" })],
      ['desk-promise', did('workspace.update', { and: "jsonb_path_exists(a.details->'settings'->'lanes', '$[*].targets')" })],
    ],
  },
  {
    name: 'jobs',
    hears: /^(routine|job|source\.run|tools|token|agent|app|steering|delegation|connection)/,
    rules: [
      ['job-set-up', 'select id as thing, installed_at as at from job_installs where org_id = $1 and installed_by = $2'],
      ['job-set-up', "select id as thing, made_at as at from routines where org_id = $1 and made_by = $2"],
      ['job-ran', 'select f.id as thing, f.at from job_fires f join job_installs i on i.id = f.install_id where f.org_id = $1 and f.report is not null and f.refused is null and i.installed_by = $2'],
      ['test-drive', "select f.id as thing, f.at from job_fires f where f.org_id = $1 and f.person = $2 and f.cause->>'hand' = $2"],
      ['own-agent', "select g.id as thing, coalesce((select min(r.started_at) from runs r where r.org_id = $1 and r.agent_id = g.id and r.events > 0), g.created_at) as at from agents g where g.org_id = $1 and g.user_id = $2 and g.template is null and exists (select 1 from runs r where r.org_id = $1 and r.agent_id = g.id and r.events > 0)"],
      ['home-base', 'select machine as thing, min(at) as at from (select machine, coalesce(named_at, seen_at) as at from sprout_hosts where org_id = $1 and user_id = $2 union all select machine, started_at from listeners where org_id = $1 and user_id = $2) x group by 1'],
      ['long-leash', 'select id as thing, granted_at as at from act_grants where org_id = $1 and user_id = $2'],
      ['long-leash', 'select id as thing, granted_at as at from standing_delegations where org_id = $1 and granted_by = $2'],
    ],
  },
  {
    // What a person set, and the small acts a table already holds: read by the person's own key, so every pass may.
    name: 'own',
    hears: /./,
    rules: [
      ['about-me', card('about')],
      ['talk-card', card('talk')],
      ['mail-card', card('mail')],
      ['week-card', card('work', 'week')],
      ['own-words', pref("name = 'sprout.instructions' and value <> '\"\"'::jsonb")],
      ['filled-in', pref("name = 'person.facts' and value <> '[]'::jsonb")],
      ['filled-in', "select 'once' as thing, looked_at as at from badge_people where user_id = $2 and cardinality(picks) > 0"],
      ['voice', pref("name in ('sprout.persona', 'sprout.model') and value <> '\"\"'::jsonb")],
      ['front-page', pref("name in ('today.widgets', 'day.lanes')")],
      ['front-door', pref("name = 'start.page'")],
      ['paint', pref("name in ('look.density', 'look.read')")],
      ['paint', "select 'once' as thing, created_at as at from users where id = $2 and theme is not null"],
      ['volume', "select 'once' as thing, created_at as at from users where id = $2 and coalesce(notify, '{}') <> '{}'::jsonb"],
      ['deputy', "select deputy_id as thing, set_at as at from deputies where org_id = $1 and user_id = $2"],
      ['voice-kept', "select id as thing, settled_at as at from voice_suggestions where org_id = $1 and user_id = $2 and settled_at is not null and state in ('kept', 'accepted', 'saved')"],
      ['explained', 'select id as thing, asked_at as at from card_explains where org_id = $1 and user_id = $2'],
      ['short-version', "select item_id as thing, min(ended_at) as at from item_summaries where org_id = $1 and user_id = $2 and outcome = 'written' group by 1"],
      ['snoozed', 'select item_id as thing, at from item_snoozes where org_id = $1 and user_id = $2'],
      ['draft-sent', 'select id as thing, sent_at as at from request_drafts where org_id = $1 and user_id = $2 and sent_at is not null'],
      ['starred', 'select document_id as thing, created_at as at from stars where user_id = $2'],
      ['starred', "select f.workspace_id as thing, u.created_at as at from workspace_favorites f join users u on u.id = f.user_id where f.user_id = $2"],
      ['undid', 'select event_id::text as thing, at from undone_events where org_id = $1 and by_user = $2'],
      ['undid', 'select id as thing, undo_at as at from file_changes where org_id = $1 and user_id = $2 and undo_at is not null'],
      ['timesheet', "select week::text as thing, min(submitted_at) as at from time_submissions where org_id = $1 and submitted_by = $2 and agent_id is null group by 1"],
      ['answered', did('decision.update', { hand: true, thing: "'a:' || a.id" })],
      ['answered', did('connection.approve', { hand: true, thing: "'a:' || a.id" })],
      ['answered', did('connector.approve', { hand: true, thing: "'a:' || a.id" })],
      ['mail-sent', "select id as thing, settled_at as at from sprout_acts where org_id = $1 and user_id = $2 and state = 'sent' and tool like '%mail%'"],
      ['teams-sent', "select id as thing, settled_at as at from sprout_acts where org_id = $1 and user_id = $2 and state = 'sent' and tool = 'teams-send'"],
      ['signed-in', "select 'once' as thing, b.arrived_at as at from badge_people b where b.user_id = $2 and b.arrived_at is not null"],
      ['m365', "select 'once' as thing, coalesce(day_since, created_at) as at from users where id = $2 and 'microsoft' = any(day_reached)"],
    ],
  },
];

/** One group's deeds of one person: deed, thing, at. */
export const groupSql = (g: Group): string =>
  // Every group is asked with the same three values, whichever of them it reads.
  `with asked as (select $1::text, $2::text, $3::text) select deed, thing, min(at) as at from (${g.rules.map(([deed, sql]) => `select '${deed}' as deed, x.thing::text as thing, x.at from (${sql}) x`).join('\n union all ')}) d where thing is not null and at is not null group by deed, thing`;

export const groupDeeds = (g: Group): string[] => [...new Set(g.rules.map(([d]) => d))];
