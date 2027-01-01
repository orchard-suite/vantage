/**
 * The move report (VAN-3052, VAN-3175): everything a mirrored team uses in
 * its tracker, each with what Vantage does in its place, the people the hub
 * cannot name, and what the mirror's sign-in could not read. The connector
 * reads the team's use about once a day; the report is worked out from it
 * on every run that reads the setup, so a mapping that changes shows on the
 * next run. A page reads what was kept and works nothing out (VAN-3123).
 *
 * `ANSWERS` holds the parts Vantage has no answer for yet. A part that gets
 * one leaves that list for a function of its own, as fields and filters have.
 */
import type { TrackerSetup, TrackerUses, UsePart, UsePartName, UseSign, UseThing, Unread } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Mapping } from '../tracking/import-map.ts';
import { jqlQuery, type JqlPlace } from './jql.ts';
import type { BoardOutcome } from './mirror-boards.ts';
import type { DashboardsOutcome } from './mirror-dashboards.ts';
import type { FieldNames } from './mirror-contacts.ts';
import type { TargetOutcome } from './mirror-desk.ts';
import type { LeftField } from './mirror-asks.ts';
import type { FlowRead } from './mirror-moves.ts';
import type { RuleOutcome } from './mirror-rules.ts';
import { MOVES_REACH } from './mirror-setup.ts';
import { liveMirrorBySource, type MirrorRow } from './mirror.ts';
import type { SourceRow } from './repo.ts';

/** What Vantage does in one thing's place. */
export type MoveAnswer = 'comes across' | 'comes across in part' | 'no answer yet' | 'the estate rebuilds it' | 'Vantage takes it on' | 'dropped' | 'not used';

export interface MoveLine {
  readonly name: string;
  readonly answer: MoveAnswer;
  readonly says: string;
  /** What became of each part of it, when it has parts of its own to say: a workflow's moves. */
  readonly notes?: readonly string[];
}

export interface MovePart {
  readonly part: UsePartName | 'boards' | 'versions' | 'dashboards';
  readonly lines: readonly MoveLine[];
  /** How many more the tracker holds than are listed; none of them is counted. */
  readonly more?: number;
}

export interface MoveReport {
  /** When the team's use was read. */
  readonly read: string;
  /** Of the things the team uses, how many come across whole. */
  readonly across: number;
  readonly total: number;
  readonly parts: readonly MovePart[];
  /** The people the hub cannot name, and the open items they hold. */
  readonly people: { readonly count: number; readonly open: number; readonly names: readonly { readonly name: string; readonly open: number }[] };
  readonly unread: readonly ({ readonly part: MovePart['part'] } & Unread)[];
}

/** What a service desk came to here: each request type's name to the type it is, each queue and each promised time, and whether its requests name who approves them. */
export interface DeskOutcome {
  readonly requests: Readonly<Record<string, string>>;
  readonly queues: readonly BoardOutcome[];
  readonly targets: readonly TargetOutcome[];
  readonly approvals: boolean;
}

/** What a mirror's setup came to, for the report to read. */
export interface SetupOutcome {
  readonly mapping: Mapping;
  readonly place: JqlPlace | undefined;
  readonly boards: readonly BoardOutcome[];
  /** The types whose workflow the hub did not draw, and why. */
  readonly undrawn: readonly string[];
  /** Each workflow whose moves a kind took, once for each kind that did. */
  readonly moves: readonly FlowRead[];
  /** Why the moves of a kind were not read. */
  readonly movesUnread: readonly string[];
  /** Each field the tracker asks of a new ticket that no new item here must name, and why. */
  readonly unasked: readonly LeftField[];
  /** Why the fields it asks of a new ticket were not read. */
  readonly asksUnread: readonly string[];
  /** What became of each of the tracker's rules; undefined when they were not read. */
  readonly rules?: readonly RuleOutcome[] | undefined;
  /** What the tracker's dashboards came to; undefined when they were not drawn. */
  readonly drew?: DashboardsOutcome;
  /** What a service desk came to; absent for a project that is none, or one whose desk was not read. */
  readonly desk?: DeskOutcome;
  /** The fields that hold a customer's contact details, by the mapping's name for each, whether the space holds them, and the site's names. */
  readonly contacts: { readonly fields: readonly string[]; readonly held: boolean; readonly names: FieldNames };
  /** The setup's lines, which name a version that was not written. */
  readonly lines: readonly string[];
}

/** The answers of a thing the team uses; the rest are not counted. */
const IN_USE: ReadonlySet<MoveAnswer> = new Set(['comes across', 'comes across in part', 'no answer yet', 'the estate rebuilds it', 'Vantage takes it on']);
/** The days after which a filter nobody opened is not in use. */
const USED_DAYS = 365;
/** The most people the report names. */
const NAMES_MAX = 100;

const tickets = (n: number): string => `${n} ticket${n === 1 ? '' : 's'}`;
const sentence = (s: string | undefined): string => (s ? `${s}${/[.?!]$/.test(s) ? '' : '.'}` : '');
const said = (...parts: readonly (string | undefined)[]): string => parts.map(sentence).filter(Boolean).join(' ');

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

type Answerer = (t: UseThing) => Omit<MoveLine, 'name'>;

const noAnswer = (says: string): Answerer => (t) => (t.off ? { answer: 'not used', says: 'Turned off in the tracker.' } : { answer: 'no answer yet', says: said(t.about, says) });

/** The parts nothing in Vantage stands in for yet. */
const ANSWERS = {
  sprints: noAnswer('Its sprints are not carried here yet'),
} as const satisfies Partial<Record<UsePartName, Answerer>>;

/** A part of a service desk: what it came to by its name, or why it has not come yet. */
const ofDesk = (o: SetupOutcome, found: (d: DeskOutcome, t: UseThing) => Omit<MoveLine, 'name'> | undefined): Answerer => (t) => {
  if (t.off) return { answer: 'not used', says: 'Turned off in the tracker.' };
  const line = o.desk && found(o.desk, t);
  return line ? { answer: line.answer, says: said(t.about, line.says) } : { answer: 'no answer yet', says: said(t.about, 'The last run did not bring it here') };
};
const named = <T extends { readonly name: string }>(list: readonly T[], t: UseThing): T | undefined => list.find((x) => x.name.toLowerCase() === t.name.toLowerCase());

const requestTypes = (o: SetupOutcome): Answerer => ofDesk(o, (d, t) => (d.approvals && d.requests[t.name.toLowerCase()] !== undefined ? { answer: 'comes across in part', says: 'Is a type of request here. Its form asks what every new request must name, not every question the tracker asks' } : undefined));
const approvals = (o: SetupOutcome): Answerer => ofDesk(o, (d) => (d.approvals ? { answer: 'comes across in part', says: "Each request names who approves it. A request here waits for an approval once its type names its approvers, which the space's owner sets" } : undefined));

/** A workflow: its steps, its moves, and who makes each, with a note for each who and rule its moves carry or do not. */
const workflows = (o: SetupOutcome): Answerer => (t) => {
  if (o.undrawn.length) return { answer: 'no answer yet', says: said(t.about, `Its steps are not drawn here: ${o.undrawn.join('; ')}`) };
  const reads = o.moves.filter((m) => m.name === t.name);
  if (!reads.length) return { answer: 'comes across in part', says: said(t.about, 'Its steps are the stages here. Who may make each move was not read') };
  const notes = [...new Set(reads.flatMap((m) => m.lines))].map((l) => said(cap(l)));
  const whole = reads.every((m) => m.whole);
  return { answer: whole ? 'comes across' : 'comes across in part', says: said(t.about, `Its steps and moves are the ones here${whole ? ', with who makes each' : ', but not every rule on them'}`), ...(notes.length ? { notes } : {}) };
};

/** An automation rule: what the mapping says of it, else a rule of the kinds here, with a note for each part of it that is not. One it has several starts for is several here. */
const automations = (o: SetupOutcome): Answerer => (t) => {
  if (t.off) return { answer: 'not used', says: 'Turned off in the tracker.' };
  const word = o.mapping.automations[t.name] ?? o.mapping.automations[t.id];
  if (word) return { answer: OWNER_SAYS[word], says: said(t.about, 'The mapping says so') };
  const mine = (o.rules ?? []).filter((r) => r.id === t.id || (r.id.startsWith(`${t.id}-`) && /^\d+$/.test(r.id.slice(t.id.length + 1))));
  if (!mine.length) return { answer: 'no answer yet', says: said(t.about, 'Its steps were not read') };
  const notes = [...new Set(mine.flatMap((r) => r.notes))].map((n) => said(cap(n.replace(' (guide#events-on-the-broker)', ''))));
  if (mine.every((r) => r.on.size && !r.notes.length)) return { answer: 'comes across', says: said(t.about, 'Is a rule here, which runs once the tracker no longer does') };
  if (mine.some((r) => r.on.size)) return { answer: 'comes across in part', says: said(t.about, 'Is a rule here, but not all of it'), notes };
  if (mine.some((r) => r.lost)) return { answer: 'no answer yet', says: said(t.about, 'It is not a rule here yet'), notes };
  if (mine.some((r) => r.outside)) return { answer: 'the estate rebuilds it', says: said(t.about, 'All it does is outside the tracker, so the estate builds a listener of its own on the changes Vantage sends out'), notes };
  return { answer: 'not used', says: said(t.about, "It never acts on this space's work") };
};

/** What a mapping does with a field, by its name or id; undefined when it does not name it. */
function mappedTo(m: Mapping, names: readonly string[]): Omit<MoveLine, 'name'> | undefined {
  const mine = new Set(names.map((n) => n.toLowerCase()));
  const is = (x: string | undefined): boolean => x !== undefined && mine.has(x.toLowerCase());
  if (is(m.type)) return { answer: 'comes across', says: 'Picks the type of each item.' };
  if (is(m.state)) return { answer: 'comes across', says: "Is each item's stage." };
  if (is(m.owner)) return { answer: 'comes across', says: 'Names the owner.' };
  if (is(m.holder)) return { answer: 'comes across', says: 'Names who works on it.' };
  if (is(m.asker ?? undefined)) return { answer: 'comes across', says: 'Names whom it was filed for, its asker.' };
  const key = Object.keys(m.labels).find(is);
  if (key === undefined) return undefined;
  const to = m.labels[key]!;
  if (to === null) return { answer: 'dropped', says: 'The mapping leaves it out.' };
  if ('label' in to) return { answer: 'comes across', says: `Is the label ${to.label}.` };
  return { answer: 'comes across', says: 'scope' in to ? 'Says which part of the organization the work is for.' : `Is the section ${to.section} of each item.` };
}

/** A field of a customer's contact details: kept beside the item in a restricted space, and left in the tracker by any other. */
function contactLine(o: SetupOutcome, names: readonly string[]): Omit<MoveLine, 'name'> | undefined {
  const mine = names.map((n) => n.toLowerCase());
  if (!o.contacts.fields.some((x) => mine.includes(x.toLowerCase()))) return undefined;
  return o.contacts.held
    ? { answer: 'comes across', says: "Is one of each item's contact details, which only the people of this space read" }
    : { answer: 'comes across in part', says: "Holds a customer's contact details, which only a restricted space keeps. They stay in the tracker until this space's owner makes it restricted" };
}

function fieldLines(part: UsePart | undefined, o: SetupOutcome, unmapped: MirrorRow['unmapped']): MoveLine[] {
  const { mapping } = o;
  const custom = part?.things ?? [];
  const known = new Set(custom.flatMap((f) => [f.id.toLowerCase(), f.name.toLowerCase()]));
  const lines = custom.map((f): MoveLine => {
    if (f.count === 0) return { name: f.name, answer: 'not used', says: 'No ticket holds it.' };
    const held = f.count === undefined ? 'The tracker cannot count the tickets that hold it' : `${tickets(f.count)} hold${f.count === 1 ? 's' : ''} it`;
    const to = contactLine(o, [f.id, f.name]) ?? mappedTo(mapping, [f.id, f.name]);
    return to ? { name: f.name, answer: to.answer, says: said(to.says, held) } : { name: f.name, answer: 'no answer yet', says: said(held, 'The mapping gives it no place') };
  });
  // The tracker's own fields: the ones the mapping names, then the ones its tickets hold and the mapping does not.
  const own = [mapping.type, mapping.state, mapping.owner, mapping.holder, mapping.asker ?? undefined, ...Object.keys(mapping.labels), ...o.contacts.fields].filter((x): x is string => x !== undefined && !/^customfield_\d+$/.test(x) && !known.has(x.toLowerCase()));
  const loose = Object.keys(unmapped['fields with no mapping'] ?? {}).filter((x) => !known.has(x.toLowerCase()) && !contactLine(o, [x]) && !mappedTo(mapping, [x]));
  return [...[...new Set(own)].map((name) => ({ name, ...(contactLine(o, [name]) ?? mappedTo(mapping, [name]))! })), ...loose.map((name): MoveLine => ({ name, answer: 'no answer yet', says: 'Tickets hold it. The mapping gives it no place.' })), ...lines];
}

/** The fields' lines with what a new ticket must name and a new item here need not: a field that comes across does so in part, and one with no line of its own takes one. */
function withUnasked(lines: readonly MoveLine[], unasked: readonly LeftField[]): MoveLine[] {
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  const notes = (name: string): string[] => [...new Set(unasked.filter((u) => same(u.name, name)).map((u) => said(`The tracker asks for it on every new ticket. A new item here goes without it: ${u.why}`)))];
  const alone = [...new Set(unasked.map((u) => u.name))].filter((name) => !lines.some((l) => same(l.name, name)));
  return [
    ...lines.map((l): MoveLine => {
      const more = notes(l.name);
      return more.length ? { ...l, ...(l.answer === 'comes across' ? { answer: 'comes across in part' as const } : {}), notes: more } : l;
    }),
    ...alone.map((name): MoveLine => ({ name, answer: 'no answer yet', says: notes(name).join(' ') })),
  ];
}

/** A filter: what it reads as here, which a person may save. */
function filterAnswer({ place, drew }: SetupOutcome, now: Date): Answerer {
  const since = new Date(now.getTime() - USED_DAYS * 86_400_000).toISOString().slice(0, 10);
  return (t) => {
    if (drew?.saved.has(t.id)) {
      const lacks = drew.saved.get(t.id);
      return { answer: lacks ? 'comes across in part' : 'comes across', says: said('Is a saved query here, as a dashboard shows it', lacks && `Here ${lacks}`) };
    }
    if (t.used && t.used < since) return { answer: 'not used', says: `Last used ${t.used}.` };
    const last = t.used ? `Last used ${t.used}` : undefined;
    const q = place && t.query ? jqlQuery(t.query, place) : undefined;
    if (!q) return { answer: 'no answer yet', says: said(last, 'It is not read here yet') };
    if ('problem' in q && q.never) return { answer: 'not used', says: "It shows none of this space's work." };
    if ('problem' in q) return { answer: 'no answer yet', says: said(last, `It cannot be read here, as ${q.problem}`) };
    const more = [...q.others, ...(q.partly ?? [])];
    const others = more.length ? `It also shows ${more.join('; ')}` : undefined;
    return { answer: 'comes across in part', says: said(last, q.query ? `Here it reads: ${q.query}` : "Here it is all of this space's work", others, 'Nobody has saved it here yet') };
  };
}

const SIGN: Readonly<Record<UseSign['where'], (n: number) => string>> = {
  field: (n) => `${n} field${n === 1 ? '' : 's'} of its own hold${n === 1 ? 's' : ''} something`,
  tile: (n) => `${n} dashboard tile${n === 1 ? '' : 's'}`,
  step: (n) => `${n} workflow move${n === 1 ? '' : 's'} use${n === 1 ? 's' : ''} it`,
  ticket: (n) => `it changed ${tickets(n)} in the last year`,
  words: (n) => `${tickets(n)} of the last year name${n === 1 ? 's' : ''} it`,
};

const OWNER_SAYS: Readonly<Record<'estate' | 'vantage' | 'dropped', MoveAnswer>> = { estate: 'the estate rebuilds it', vantage: 'Vantage takes it on', dropped: 'dropped' };
const DOES: Partial<Record<MoveAnswer, string>> = {
  'the estate rebuilds it': 'It ties work to another system, so the estate builds a listener of its own on the changes Vantage sends out',
  'Vantage takes it on': 'It does a job inside the tracker, so Vantage does that job itself',
};

/** Where an add-on's use shows inside the tracker, and the part that has to be read to see it. */
const PLACES = [['field', 'fields'], ['dashboard tile', 'dashboards'], ['workflow move', 'workflows']] as const;
type Place = (typeof PLACES)[number][1];

/**
 * One answer for each add-on (VAN-3175 point 6). The mapping's own word
 * wins. One that changes tickets from outside, or that only tickets speak
 * of, ties the tracker to another system; one that shows only inside the
 * tracker does a job Vantage should do; one with no sign is dropped, and
 * the line says what was looked at.
 */
function addonAnswer(mapping: Mapping, blind: readonly Place[]): Answerer {
  return (t) => {
    const signs = t.signs ?? [];
    const looked = [...PLACES.filter(([, part]) => !blind.includes(part)).map(([what]) => `no ${what}`), 'no ticket of the last year'];
    const found = signs.length ? `Found: ${signs.map((s) => SIGN[s.where](s.count)).join(', ')}` : t.off ? 'Turned off in the tracker' : `No sign of use here: ${looked.join(', ')}${blind.length ? `. The sign-in could not read the ${blind.join(' or the ')}, so look there first` : ''}`;
    const word = mapping.addons[t.id];
    if (word) return { answer: OWNER_SAYS[word], says: said(t.about, found, 'The mapping says so') };
    const has = (w: UseSign['where']): boolean => signs.some((s) => s.where === w);
    const answer: MoveAnswer = !signs.length ? 'dropped' : !has('ticket') && (has('field') || has('tile') || has('step')) ? 'Vantage takes it on' : 'the estate rebuilds it';
    return { answer, says: said(t.about, found, DOES[answer]) };
  };
}

function versionLines(setup: TrackerSetup, o: SetupOutcome): MoveLine[] {
  const none = o.lines.find((l) => l.startsWith('versions: not written'));
  return (setup.versions?.list ?? []).filter((v) => !v.archived).map((v) => {
    const failed = none ?? o.lines.find((l) => l.startsWith(`version ${v.name}: not written`));
    return failed ? { name: v.name, answer: 'no answer yet', says: said(`It is not written here: ${failed.split('not written: ')[1] ?? 'the hub refused it'}`) } : { name: v.name, answer: 'comes across', says: 'Is a milestone.' };
  });
}

function dashboardLines(setup: TrackerSetup, o: SetupOutcome): MoveLine[] {
  if (!o.drew) return (setup.dashboards?.list ?? []).map((d) => ({ name: d.name, answer: 'no answer yet', says: 'It could not be drawn here. The next run tries again.' }));
  return o.drew.dashboards.map((d) => ({
    name: d.name,
    answer: d.answer,
    says: d.answer === 'no answer yet' ? 'None of its tiles has a form here yet.' : d.answer === 'comes across' ? 'Is a dashboard of this space.' : 'Is a dashboard of this space, but not all of it.',
    ...(d.lines.length ? { notes: d.lines.map((l) => said(cap(l))) } : {}),
  }));
}

/** The report of one mirror, from what was read and what its setup came to. */
export function moveReport(uses: TrackerUses, setup: TrackerSetup, o: SetupOutcome, unmapped: MirrorRow['unmapped'], people: MoveReport['people'], now = new Date()): MoveReport {
  const at = new Map(uses.parts.map((p) => [p.part, p]));
  const lines = (part: UsePartName, f: Answerer): MoveLine[] => (at.get(part)?.things ?? []).map((t) => ({ name: t.name, ...f(t) }));
  const blind = PLACES.map(([, part]) => part).filter((x) => (x === 'dashboards' ? !setup.dashboards || (setup.dashboards.unread && !setup.dashboards.list.length) : at.get(x)?.unread && !at.get(x)?.things.length));
  const made: Readonly<Record<MovePart['part'], MoveLine[]>> = {
    workflows: lines('workflows', workflows(o)),
    fields: withUnasked(fieldLines(at.get('fields'), o, unmapped), o.unasked),
    boards: o.boards.map(({ name, answer, says }) => ({ name, answer, says })),
    versions: versionLines(setup, o),
    filters: lines('filters', filterAnswer(o, now)),
    sprints: lines('sprints', ANSWERS.sprints),
    dashboards: dashboardLines(setup, o),
    automations: lines('automations', automations(o)),
    'add-ons': lines('add-ons', addonAnswer(o.mapping, blind)),
    'request types': lines('request types', requestTypes(o)),
    queues: lines('queues', ofDesk(o, (d, t) => named(d.queues, t))),
    targets: lines('targets', ofDesk(o, (d, t) => named(d.targets, t))),
    approvals: lines('approvals', approvals(o)),
  };
  const parts = (Object.entries(made) as [MovePart['part'], MoveLine[]][]).flatMap(([part, list]): MovePart[] => {
    const more = part === 'boards' || part === 'versions' || part === 'dashboards' ? undefined : at.get(part)?.more;
    return list.length || more ? [{ part, lines: list, ...(more ? { more } : {}) }] : [];
  });
  const used = parts.flatMap((p) => p.lines).filter((l) => IN_USE.has(l.answer));
  const boards = setup.boards.filter((b) => b.unread);
  const unread: MoveReport['unread'] = [
    ...uses.parts.flatMap((p) => (p.unread ? [{ part: p.part, ...p.unread }] : [])),
    ...(setup.desk?.unread ?? []).filter((x) => !at.get(x.part)?.unread).map((x) => ({ part: x.part, why: `${cap(x.part)} were not read: ${sentence(x.why)}`, reach: x.reach })),
    ...(o.movesUnread.length && !at.get('workflows')?.unread ? [{ part: 'workflows' as const, why: `Who may make each move was not read: ${sentence(o.movesUnread.join('; '))}`, reach: MOVES_REACH }] : []),
    ...(o.asksUnread.length && !at.get('fields')?.unread ? [{ part: 'fields' as const, why: `Which fields a new ticket must have was not read: ${sentence(o.asksUnread.join('; '))}`, reach: 'Create issues, on this project' }] : []),
    ...(boards.length ? [{ part: 'boards' as const, why: `The filter of ${boards.map((b) => b.name).join(', ')} was not read.`, reach: 'The owner of each filter shares it with this project' }] : []),
    ...(setup.dashboards ? [{ part: 'dashboards' as const, why: said("Dashboards their owners keep private are not in the tracker's list for any account", setup.dashboards.unread && cap(setup.dashboards.unread)), reach: 'Each owner shares theirs' }] : []),
    ...(setup.components?.unread ? [{ part: 'fields' as const, why: `Components: ${sentence(setup.components.unread)}`, reach: 'Browse projects, on this project' }] : []),
    ...(setup.versions?.unread ? [{ part: 'versions' as const, why: sentence(setup.versions.unread), reach: 'Browse projects, on this project' }] : []),
  ];
  return { read: uses.read, across: used.filter((l) => l.answer === 'comes across').length, total: used.length, parts, people, unread };
}

/** The people the hub cannot name who own, hold, or asked for an item of the space, and the open items they hold. */
async function strangers(db: Db, orgId: string, workspaceId: string): Promise<MoveReport['people']> {
  const rows = await db.query<{ id: string; name: string | null; open: string[] }>(
    `with named as (
       select owner_id as person, id, true as holds, class from items where workspace_id = $2 and owner_kind = 'user'
       union select h, i.id, true, i.class from items i cross join lateral jsonb_array_elements_text(i.holders) h where i.workspace_id = $2
       union select asker_id, id, false, class from items where workspace_id = $2 and asker_id is not null
     )
     select u.id, coalesce(u.display_name, u.email) as name, coalesce(array_agg(distinct n.id) filter (where n.holds and n.class not in ('done', 'parked')), '{}') as open
       from named n join users u on u.id = n.person
      where u.org_id = $1 and u.pending_since is not null and u.disabled_at is null
      group by u.id`,
    [orgId, workspaceId],
  );
  const names = rows.map((r) => ({ name: r.name ?? 'No name in the tracker', open: r.open.length })).sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
  return { count: rows.length, open: new Set(rows.flatMap((r) => r.open)).size, names: names.slice(0, NAMES_MAX) };
}

/** Works the mirror's report out again and keeps it, with its two counts on the mirror; a mirror whose team's use was never read has none yet. */
export async function keepMoveReport(ctx: AppContext, source: Pick<SourceRow, 'id'>, setup: TrackerSetup, o: SetupOutcome): Promise<MoveReport | undefined> {
  const m = await liveMirrorBySource(ctx.db, source.id);
  if (!m) return undefined;
  const uses = setup.uses ?? (await maybe<{ uses: TrackerUses }>(ctx.db, 'select uses from workspace_mirror_reports where workspace_id = $1', [m.workspace_id]))?.uses;
  if (!uses) return undefined;
  const report = moveReport(uses, setup, o, m.unmapped, await strangers(ctx.db, m.org_id, m.workspace_id));
  await ctx.db.transaction(async (tx) => {
    await tx.query(
      `insert into workspace_mirror_reports as r (workspace_id, uses, report) values ($1, $2, $3)
       on conflict (workspace_id) do update set uses = excluded.uses, report = excluded.report, kept_at = now() where r.uses is distinct from excluded.uses or r.report is distinct from excluded.report`,
      [m.workspace_id, JSON.stringify(uses), JSON.stringify(report)],
    );
    await tx.query('update workspace_mirrors set uses_across = $2, uses_total = $3 where workspace_id = $1 and (uses_across, uses_total) is distinct from ($2::int, $3::int)', [m.workspace_id, report.across, report.total]);
  });
  ctx.log.info('mirror.report.kept', { workspaceId: m.workspace_id, across: report.across, total: report.total, people: report.people.count, open: report.people.open, unread: report.unread.map((u) => u.part) });
  return report;
}

/** A space's move report as it was last kept. */
export const moveReportOf = async (db: Db, workspaceId: string): Promise<MoveReport | undefined> => (await maybe<{ report: MoveReport }>(db, 'select report from workspace_mirror_reports where workspace_id = $1', [workspaceId]))?.report;
