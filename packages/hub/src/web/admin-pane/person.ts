/**
 * One person's page of the Control room, past what the page holds of them
 * already (VAN-5048): how their agent is set up, what it is signed in to,
 * what acts in their name, and where they can go, each with what an
 * administrator may do about it, as far as the roles table lets the reader
 * act (VAN-2034). It shows what is connected and what is set, and never
 * what they asked or what an agent answered (VAN-3094). No word of their
 * own instructions is here, only how many they keep (VAN-2038).
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { memberWorkspaces } from '../../authz.ts';
import { dayOf } from '../../day.ts';
import { maybe } from '../../db/db.ts';
import { notFound } from '../../http.ts';
import { signInLink } from '../../live/gate.ts';
import { switches } from '../../live/switches.ts';
import { personPrincipal } from '../../models/desk.ts';
import { readPrefs } from '../../prefs/repo.ts';
import { allowance, refusal, resetsAt } from '../../revise/limits.ts';
import { can } from '../../roles.ts';
import { listScopes } from '../../scopes/repo.ts';
import { scopeSetting } from '../../scopes/setting.ts';
import { people } from '../../shared/facts.ts';
import { computerReads, type ComputerRead } from '../../sprout/computer-reads.ts';
import { pickModel } from '../../sprout/model-pick.ts';
import { readModels } from '../../sprout/models.ts';
import { declaredBuilders } from '../../sprout/named-builders.ts';
import { ownTotal, ownWords, type OwnWords } from '../../sprout/own-words.ts';
import { openPersonas } from '../../sprout/persona-follow.ts';
import { waveOf } from '../../sprout/rollout.ts';
import type { SproutConfig } from '../../sprout/settings.ts';
import { clockText } from '../changes-data.ts';
import { readsPeople } from '../friction-room-data.ts';
import { dayName } from '../money-days.ts';
import { appTitles, dayFrom, FAIL_WORDS, modelWord } from '../sprout-console/facts.ts';
import { link, type Act } from '../sprout-console/blocks.ts';
import { API, at } from '../sprout-console/page-kit.ts';
import { OWN_TOOLS, wantSignIn } from '../sprout-console/ready.ts';
import { sproutHref } from '../sprout-paths.ts';
import { adminRoom } from '../settings-model.ts';
import { pl } from './facts.ts';
import { paneHref } from './paths.ts';
import type { PersonFixes, PersonLine, PersonPage } from './person-shape.ts';
import { wheresFor } from './person-reads.ts';
import { titled } from './facts.ts';
import { calledBy } from './reads.ts';
import type { SheetAct } from './shape.ts';
import { personSheet } from './sheets.ts';

/** Where a person's page acts on them. */
export const personUrl = (id: string): string => `/api/v1/admin/pane/people/${encodeURIComponent(id)}`;
/** The most agents of theirs the page names; the rest are a press away. */
const AGENTS = 6;

const dayAt = (d: Date): string => {
  const [day, today] = [dayOf(d), dayOf()];
  return day === today ? 'today' : dayName(day);
};
const readAt = (d: Date): string => (dayOf(d) === dayOf() ? `today, ${clockText(d)}` : dayName(dayOf(d)));
const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Asks every open session on their computers to read again. */
export const rereadAct = (id: string, first: string): Act => ({ kind: 'call', label: 'Ask it now', method: 'POST', url: `${personUrl(id)}/reread`, done: `Asked. ${first}'s open sessions read them again in a moment, and the next one starts with them.` });

/** What their own words are, in a phrase. */
export function ownSaid(o: OwnWords): string {
  const all = [o.keptFacts ? pl(o.keptFacts, 'fact') : '', o.keptCards ? pl(o.keptCards, 'card') : '', o.standing ? '1 note' : ''].filter(Boolean);
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : (all[0] ?? (ownTotal(o) ? 'They wrote nothing. Vantage adds this' : 'Nothing yet'));
}

interface Of {
  readonly id: string;
  readonly name: string;
  readonly first: string;
  readonly email: string | null;
  readonly signed: boolean;
  readonly left: boolean;
}

async function whoIs(ctx: AppContext, orgId: string, id: string): Promise<Of> {
  const u = await maybe<{ name: string; email: string | null; signed: boolean; left: boolean }>(ctx.dbRead, 'select coalesce(display_name, email, subject) as name, lower(email) as email, pending_since is null as signed, disabled_at is not null as left from users where org_id = $1 and id = $2 and merged_into is null', [orgId, id]);
  if (!u) throw notFound('that person');
  return { id, ...u, first: u.name.split(' ')[0] ?? u.name };
}

/** The persona, the model, how hard it thinks, the limit, and the wave. */
async function setupOf(ctx: AppContext, p: Principal, who: Of, s: SproutConfig, limitForm: Act | undefined): Promise<PersonLine[]> {
  const db = ctx.dbRead;
  const as = await personPrincipal(db, who.id);
  if (!as) return [];
  const acts = can(p, 'sprout', 'act');
  const [prefs, open, model, offered, spent, raised, wave] = await Promise.all([
    readPrefs(db, who.id),
    openPersonas(ctx, as),
    pickModel(ctx, as),
    acts ? readModels(ctx)() : undefined,
    allowance(db, ctx.config, p.orgId, who.id),
    maybe<{ by: string | null; at: Date }>(db, 'select coalesce(u.display_name, u.email) as by, l.updated_at as at from ai_user_limits l left join users u on u.id = l.updated_by where l.org_id = $1 and l.user_id = $2 and (l.daily_usd is not null or l.monthly_usd is not null)', [p.orgId, who.id]),
    waveOf(db, s, who.id),
  ]);
  const picked = prefs['sprout.persona'];
  const models = (offered?.models ?? []).filter((m) => m.value !== 'default' && (m.value === s.model || !s.modelsOff.has(m.value)));
  const named = (value: string): string => models.find((m) => m.value === value)?.name ?? modelWord(value);
  const set = who.email ? s.people.get(who.email) : undefined;
  const persona: Act = { kind: 'form', label: 'Change', form: { says: `${who.first} can pick another at any time, and is told that you set this one.`, method: 'PUT', url: `${personUrl(who.id)}/persona`, fields: [{ kind: 'choice', id: 'persona', label: `${who.first}'s agent speaks as`, value: picked, options: [['', 'As everyone starts'], ...open.names.map((n) => [n, titled(n)] as const)] }], save: 'Save', done: 'Saved. It holds from the next chat.' } };
  const starts: Act = {
    kind: 'form',
    label: 'Change',
    form: {
      method: 'PUT',
      url: `${API}/models/for`,
      base: { was: set ? [who.email] : [], who: [who.email] },
      fields: [
        { kind: 'choice', id: 'model', label: `${who.first}'s chats start on`, value: set?.model ?? model.model, options: models.map((m) => [m.value, m.name] as const) },
        { kind: 'switch', id: 'lock', label: 'Hold them to it', value: set?.lock ?? false, says: 'They cannot pick another.' },
      ],
      save: 'Save',
      ...(set ? { remove: { label: 'Take it away', method: 'PUT' as const, url: `${API}/models/for`, body: { was: [who.email], who: null } } } : {}),
    },
  };
  const move: Act = { kind: 'form', label: 'Move', form: { method: 'PUT', url: `${API}/people/${encodeURIComponent(who.id)}/wave`, fields: [{ kind: 'choice', id: 'wave', label: 'Which wave', value: wave?.name ?? '', options: [...s.waves.map((w) => [w.name, w.name] as const), ['', 'No wave: with everyone else'] as const] }], save: 'Move', done: 'Moved.' } };
  const cap = [spent.monthly === null ? '' : `$${spent.monthly.toLocaleString('en-US')} a month`, spent.daily === null ? '' : `$${spent.daily.toLocaleString('en-US')} a day`].filter(Boolean).join(', ') || 'No limit';
  const hit = refusal(spent);
  const back = hit ? resetsAt(spent) : undefined;
  const used = readsPeople(p) ? `${spent.month < 0.5 ? 'None' : `$${Math.round(spent.month).toLocaleString('en-US')}`} used. ` : '';
  const today = dayOf();
  return [
    { k: 'Persona', v: open.follows ? titled(open.follows) : 'Default', sub: picked && picked === open.follows ? `${who.first} picked it` : open.follows && open.follows !== s.persona ? 'It comes with what they are handed' : 'Nobody picked another', ...(acts && open.names.length ? { act: persona } : {}) },
    { k: 'Model', v: named(model.model || s.model), sub: model.locked ? 'An admin holds them to it' : prefs['sprout.model'] === model.model && prefs['sprout.model'] ? `${who.first} picked it` : set ? 'An admin set it' : model.model !== s.model ? 'Set for their team or the pilot' : 'Where everyone starts', ...(acts && who.email && models.length ? { act: starts } : {}) },
    { k: 'Thinks', v: 'Default', sub: 'Picked in each chat', act: link('Levels', sproutHref('models')) },
    { k: 'Limit', v: cap, sub: `${hit ? `Reached${back ? `, and it resets ${dayName(dayOf(back))}` : ''}. ` : used}${raised ? `${raised.by ?? 'An admin'} set it, ${dayName(dayOf(raised.at))}` : "Everyone's limit"}`, ...(hit ? { bad: true as const } : {}), ...(limitForm?.kind === 'form' ? { act: { ...limitForm, label: 'Change' } } : {}) },
    ...(s.waves.length || wave
      ? [{ k: 'Wave', v: wave?.name ?? 'Everyone else', sub: wave ? (wave.pilot ? 'Gets new versions first' : !wave.starts ? 'No date yet' : wave.starts <= today ? `Live since ${dayName(wave.starts)}` : `Starts ${dayName(wave.starts)}`) : s.rest === 'now' ? 'Live now' : s.rest === 'never' ? 'No date yet' : s.rest <= today ? `Live since ${dayName(s.rest)}` : `Starts ${dayName(s.rest)}`, ...(acts && who.email && s.waves.length ? { act: move } : {}) }]
      : []),
  ];
}

/** Each app their agent signs in to for them, and what fails there. */
async function signedOf(ctx: AppContext, p: Principal, who: Of, send: Act | undefined): Promise<{ readonly rows: PersonLine[]; readonly why: Record<string, string>; readonly out: boolean }> {
  const db = ctx.dbRead;
  const today = dayOf();
  const [want, sw, title, outs, fails, dead] = await Promise.all([
    wantSignIn(db, p.orgId, today).then((m) => m.get(who.id) ?? new Set<string>()),
    switches(db, p.orgId),
    appTitles(db, p.orgId),
    db.query<{ app: string; at: Date }>("select app, min(at) as at from sprout_tool_fails where org_id = $1 and user_id = $2 and kind = 'signin' and at >= $3::date group by app", [p.orgId, who.id, dayFrom(today, -14)]),
    db.query<{ app: string; kind: keyof typeof FAIL_WORDS; n: number }>("select app, mode() within group (order by kind) as kind, count(*)::int as n from sprout_tool_fails where org_id = $1 and user_id = $2 and kind <> 'signin' and at >= $3::date group by app having count(*) >= 3 order by count(*) desc limit 4", [p.orgId, who.id, today]),
    maybe<{ at: Date }>(db, "select t.created_at as at from sprout_turns t where t.org_id = $1 and t.user_id = $2 and t.outcome = 'failed' and t.why = 'machine' and t.created_at >= $3::date and not exists (select 1 from sprout_turns n where n.user_id = t.user_id and n.created_at > t.created_at and n.outcome <> 'failed') order by t.created_at desc limit 1", [p.orgId, who.id, dayFrom(today, -7)]),
  ]);
  // People's own tools share one sign-in, so a day that could not be read for the want of it is a want of each.
  const own = sw.filter((x) => x.on).map((x) => x.template);
  const apps = [...new Set([...own, ...[...want].filter((x) => x !== OWN_TOOLS)])];
  const act = send ? { act: send } : {};
  if (!who.signed) return { rows: [{ k: apps.length ? apps.map(title).join(', ') : 'Vantage', v: 'Not signed in', sub: `${who.first} does this on day one`, ...act }], why: {}, out: true };
  const lacks = (app: string): boolean => want.has(app) || (own.includes(app) && want.has(OWN_TOOLS));
  const ran = (app: string): string => {
    const f = outs.find((x) => x.app === app);
    return f ? `Ran out ${dayName(dayOf(f.at))}` : 'Ran out';
  };
  const sub = `${who.first} signs in again`;
  // An app takes one line: what fails most there stands in place of that they are signed in to it.
  const trouble = (f: (typeof fails)[number]): PersonLine => ({ k: title(f.app), v: 'In trouble', sub: `Failed ${f.n.toLocaleString('en-US')} times today. Most often: ${FAIL_WORDS[f.kind].toLowerCase()}`, bad: true });
  const lineOf = (app: string): PersonLine => {
    if (lacks(app)) return { k: title(app), v: ran(app), sub, bad: true, ...act };
    const f = fails.find((x) => x.app === app);
    return f ? trouble(f) : { k: title(app), v: 'Signed in' };
  };
  return {
    rows: [
      ...apps.map(lineOf),
      ...(want.has(OWN_TOOLS) && !own.length ? [{ k: 'Mail and files', v: 'Ran out', sub, bad: true as const, ...act }] : []),
      ...fails.filter((f) => !apps.includes(f.app)).map(trouble),
      ...(dead ? [{ k: 'Chat machine', v: `Stopped ${dayAt(dead.at)}`, sub: 'No answer finished since', bad: true as const }] : []),
    ],
    why: Object.fromEntries(apps.filter(lacks).map((app) => [app.toLowerCase(), 'The sign-in ran out.'])),
    out: apps.some(lacks) || want.size > 0,
  };
}

/** What acts in their name: their chief of staff, their agents, the keys they hold, and who stands in for them. */
async function namesOf(ctx: AppContext, p: Principal, who: Of): Promise<PersonLine[]> {
  const db = ctx.dbRead;
  const [chief, agents, tokens, held] = await Promise.all([
    maybe<{ at: Date | null }>(db, 'select max(created_at) as at from sprout_turns where org_id = $1 and user_id = $2 and chief', [p.orgId, who.id]),
    db.query<{ name: string; host: string | null; at: Date | null }>('select a.name, a.host, max(t.last_used_at) as at from agents a left join tokens t on t.agent_id = a.id where a.org_id = $1 and a.user_id = $2 and a.revoked_at is null group by a.id order by max(t.last_used_at) desc nulls last, a.created_at desc', [p.orgId, who.id]),
    db.query<{ name: string; ends: Date | null }>('select name, expires_at as ends from tokens where org_id = $1 and user_id = $2 and agent_id is null and revoked_at is null and (expires_at is null or expires_at > now()) order by expires_at nulls first, created_at', [p.orgId, who.id]),
    personSheet(ctx, p, who.id).then((x) => x.groups.flatMap((g) => g.rows)),
  ]);
  const keys = adminRoom('keys')!.href;
  const seen = readsPeople(p);
  const open = link('Open', paneHref({ sheet: 'part:agents' }));
  const more = agents.length - AGENTS;
  return [
    ...(chief?.at ? [{ k: 'Chief of staff', v: 'On', ...(seen ? { sub: `Ran ${dayAt(chief.at)}` } : {}) }] : []),
    ...agents.slice(0, AGENTS).map((a): PersonLine => ({ k: a.name, v: a.at ? `Last ran ${dayAt(a.at)}` : 'Never ran', ...(a.host ? { sub: `On ${a.host}` } : {}), act: open })),
    ...(more > 0 ? [{ k: `${more} more`, v: pl(agents.length, 'agent'), act: open }] : []),
    ...tokens.map((t): PersonLine => ({ k: `Key: ${t.name}`, v: t.ends ? `Ends ${dayName(dayOf(t.ends))}` : 'Never expires', act: link(t.ends ? 'Open' : 'Set an end', keys) })),
    ...held.filter((r) => /^(Acts alone for|Stands in for)/.test(r.line)).map((r): PersonLine => ({ k: r.name, v: r.line })),
  ];
}

const ROLE = { owner: 'Owner', author: 'Writer', viewer: 'Reader' } as const;

/** The department choices, each under the ones over it, as people say them. */
async function departmentForm(ctx: AppContext, orgId: string, who: Of): Promise<Act | undefined> {
  const scopes = await listScopes(ctx.dbRead, orgId, (await scopeSetting(ctx.dbRead, orgId)).source);
  const by = new Map(scopes.map((s) => [s.id, s]));
  const parents = new Set(scopes.flatMap((s) => (s.kind === 'program' ? [] : [s.id])));
  const path = (id: string): string => {
    const out: string[] = [];
    for (let s = by.get(id), n = 0; s && n < 12; s = s.parent ? by.get(s.parent) : undefined, n++) if (s.kind !== 'organization') out.unshift(s.name);
    return out.join(' › ');
  };
  const options = scopes.filter((s) => parents.has(s.id) && s.kind !== 'organization').map((s) => [s.id, path(s.id)] as const).sort((a, b) => a[1].localeCompare(b[1]));
  if (!options.length) return undefined;
  return { kind: 'form', label: 'Pick a department', form: { says: `It holds until the directory names one for ${who.first}. What a department hands out comes from the Toolshed, by its own groups and lists.`, method: 'PUT', url: `${personUrl(who.id)}/department`, fields: [{ kind: 'choice', id: 'scope', label: `${who.name} works in`, value: options[0]![0], options }], save: 'Save', done: 'Saved.' } };
}

const copySaid = (c: ComputerRead): PersonPage['copies'][number] => ({ machine: c.machine, says: `Read ${readAt(c.at)}`, ...(c.asked ? { asked: true as const } : {}) });

export async function personPage(ctx: AppContext, p: Principal, id: string): Promise<PersonPage> {
  const db = ctx.dbRead;
  const who = await whoIs(ctx, p.orgId, id);
  const [a, sheet, folk] = await Promise.all([at(ctx, p), personSheet(ctx, p, id), people(db, p.orgId)]);
  const mayPeople = can(p, 'people', 'act') && !who.left;
  const url = `${API}/people/${encodeURIComponent(id)}`;
  const send: Act | undefined = a.acts && !who.left ? { kind: 'call', label: 'Send the sign-in', method: 'POST', url: `${url}/signin`, done: `Sent to ${who.first}.`, ...((who.email && signInLink(ctx, who.email)) || !who.signed ? {} : { confirm: "This hub has no sign-in page for people's own tools, so the note links to Vantage. Send it?" }) } : undefined;
  const limit = sheet.acts.find((x): x is Act => x.kind === 'form' && x.label === 'Change limit');
  const [setup, signed, names, computers, own, builders, wheres, dept, hand] = await Promise.all([
    setupOf(ctx, p, who, a.s, limit),
    who.left ? { rows: [], why: {}, out: false } : signedOf(ctx, p, who, send),
    namesOf(ctx, p, who),
    computerReads(db, p.orgId, id),
    ownWords(db, p.orgId).then((m) => m.get(id)),
    declaredBuilders(ctx, p.orgId),
    wheresFor(ctx, p, id),
    mayPeople ? departmentForm(ctx, p.orgId, who) : undefined,
    maybe<{ scope: string; name: string | null }>(db, 'select x.scope, s.name from person_places x left join scopes s on s.org_id = x.org_id and s.id = x.scope where x.org_id = $1 and x.user_id = $2 and x.by_hand', [p.orgId, id]),
  ]);
  const u = folk.byId.get(id);
  const spaces = await db.query<{ id: string; name: string; mine: boolean }>("select id, name, owner_user_id = $2 as mine from workspaces where org_id = $1 and kind = 'team' and disabled_at is null order by name", [p.orgId, id]);
  const ways = sheet.ways ?? {};
  const builds = Object.entries(ways).filter(([, w]) => /starts builders/.test(w)).flatMap(([k]) => spaces.find((w) => w.id === k)?.name ?? []);
  const role = sheet.acts.find((x) => x.kind === 'menu' && x.label === 'Change role');
  const rows = await db.query<{ system: string | null; reader: boolean }>('select system_role as system, is_reader as reader from users where id = $1', [id]);
  const change = <T extends SheetAct>(x: T | undefined): { readonly act?: SheetAct } => (x && 'label' in x ? { act: { ...x, label: 'Change' } } : {});
  const member = await memberRoles(ctx, id);
  const rules = sheet.groups.find((g) => g.title === 'Records they rule')?.rows ?? [];
  const places: PersonLine[] = [
    { k: ROLE_SAID[rows[0]?.system ?? ''] ?? (rows[0]?.reader ? 'Org reader' : 'Member of Vantage'), v: builds.length ? `May start builders in ${builds.length > 2 ? `${builds.length} spaces` : builds.join(' and ')}` : 'May not start builders', ...(role ? { act: role } : {}) },
    ...(hand ? [{ k: 'Department', v: hand.name ?? hand.scope, sub: 'Picked by hand', ...change(dept) }] : []),
    ...spaces.flatMap((w): PersonLine[] => {
      const r = w.mine ? 'owner' : member.get(w.id);
      if (!r) return [];
      const ruled = rules.find((g) => g.name === w.name);
      const act = sheet.spaces?.[w.id] ?? ruled?.act;
      const via = (ways[w.id] ?? '').replace(/,? ?starts builders/, '');
      return [{ k: w.name, v: [ROLE[r], w.mine ? '' : via.replace(/^as everyone can$/, 'as everyone')].filter(Boolean).join(', '), ...(ruled ? { sub: `Rules its records: ${ruled.line}` } : {}), ...(act ? { act } : {}) }];
    }),
    ...rules.filter((g) => !spaces.some((w) => w.name === g.name && (w.mine || member.has(w.id)))).map((g): PersonLine => ({ k: g.name, v: 'Rules its records', sub: g.line, ...(g.act ? { act: g.act } : {}) })),
  ];
  const owned = spaces.filter((w) => w.mine).length;
  const ruled = rules.length;
  const fixes: PersonFixes = {
    ...(send && signed.out ? { signin: send } : {}),
    ...(mayPeople ? { trim: { kind: 'call', label: `Ask ${who.first} to trim`, method: 'POST', url: `${personUrl(id)}/trim`, done: `Asked. ${who.first} has a note that says how long theirs are.` }, reread: rereadAct(id, who.first), words: true as const } : {}),
    ...(dept ? { dept } : {}),
  };
  return {
    says: sheet.says ?? '',
    acts: sheet.acts,
    fixes,
    why: signed.why,
    setup,
    copies: computers.map(copySaid),
    signed: signed.rows,
    names,
    places,
    owns: `${u ? (calledBy(u).split(' ')[0] ?? who.first) : who.first} owns ${owned ? pl(owned, 'space') : 'no space'} and rules ${ruled ? `the records of ${pl(ruled, 'space')}` : 'no records'}.${sheet.holds ? ` ${sheet.holds}` : ''}`,
    ...(own ? { own: ownSaid(own) } : {}),
    builders: builders.map((b) => b.name),
    at: wheres.map(({ value, label }) => ({ value, label })),
    ...(sheet.roster ? { roster: sheet.roster } : {}),
  };
}

const ROLE_SAID: Readonly<Record<string, string>> = { platform: 'Platform admin', admin: 'System admin', reader: 'System reader' };

/** The role a grant gives them in each space. */
async function memberRoles(ctx: AppContext, id: string): Promise<ReadonlyMap<string, 'author' | 'viewer'>> {
  const as = await personPrincipal(ctx.dbRead, id);
  if (!as) return new Map();
  return new Map((await memberWorkspaces(ctx.dbRead, as)).filter((w) => w.kind === 'team').map((w) => [w.id, w.role]));
}
