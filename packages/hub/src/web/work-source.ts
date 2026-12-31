/**
 * Tracked items as a list engine source (VAN-5017): the properties a kind
 * can show (its state, owner, holder, every label it reads, due, forecast,
 * parent, parts, what it waits on, when it changed), the groupings it can
 * make (its states, which a drop moves an item to; its owner and holder;
 * each choice label, which a drop sets), and the orders the item query
 * reads. With no kind picked, the source spans the space's kinds and
 * groups by state class, since states are each kind's own. Every row says
 * who filed it and on what day, so the list groups by the day filed
 * (work-day.ts) and narrows by its filer (VAN-5073).
 */
import { jobOf, roleWords, shippedDef, type KindDef, type KindRow } from '../tracking/kinds.ts';
import { typeSaid } from '../tracking/kind-words.ts';
import { lookOf } from '../tracking/look.ts';
import { shownStates } from '../tracking/steps.ts';
import type { StepLevel } from '@vantage/model';
import type { Row } from '../tracking/read.ts';
import { nameOf } from './people.ts';
import { agentLine } from '../auth/agent-shown.ts';
import { itemUrl } from './work-views.ts';
import type { Choice, DisplayOptions, ViewId } from './list/display.ts';
import { hueOf, moveDrop, type Cell, type Group, type Grouping, type ListRow, type Mark, type Prop, type RowSub } from './list/model.ts';
import { tookText } from '../tracking/runs-text.ts';
import { dayOf } from '../day.ts';
import { peopleWords } from '../tracking/asker-shape.ts';
import { kindWords } from './work-day.ts';
import { STAGE_WORDS, type WorkBehind } from '../tracking/work-behind.ts';
import { waitsOnWork } from '../tracking/request-work.ts';
import { NO_FACTS, type Facts } from '../catalog/features.ts';
import { featureCell, featureGroupOf, featureGrouping } from './work-features.ts';
import type { Readiness } from '../tracking/facts.ts';
import type { StartRow } from '../tracking/start-rows.ts';

/** A row as the page read it: the item, the columns it asked for, and its forecast. */
export interface ItemRow extends Row {
  readonly columns?: Readonly<Record<string, string>>;
  readonly forecast?: { readonly p50: string; readonly p85: string; readonly held?: string };
  /** The agent run that works it now, as the Floor reads it: its last step, how long it has run, and what it has cost. */
  readonly working?: { readonly step?: string; readonly ms: number; readonly spend?: string; /** Its conversation's page. */ readonly href?: string };
  /** What it says about starting it, where the page read that (VAN-5084). */
  readonly start?: StartRow;
  /** The work behind it, where the page read it. */
  readonly work?: WorkBehind;
}

/** Past this many days in one state an open item reads as late. */
export const LATE_DAYS = 7;

/** How long since an item last moved, as a dense cell says it: today, 1d, 12d; late past a week while it is open. */
export function ageCell(moved: string | undefined, cls: Row['class'], today: string): Cell | undefined {
  if (!moved || !/^\d{4}-\d{2}-\d{2}$/.test(moved)) return undefined;
  const days = Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${moved}T00:00:00Z`)) / 86_400_000));
  const late = days > LATE_DAYS && (cls === 'in-progress' || cls === 'not-started');
  return text(days ? `${days}d` : 'today', { title: `In this state since ${moved}${late ? ', over a week' : ''}`, ...(late ? { tone: 'late' as const } : {}) });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A day as a dense cell says it: Dec 3. */
export const shortDay = (day: string): string => (/^\d{4}-\d{2}-\d{2}/.test(day) ? `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}` : day);

const text = (t: string, more: Omit<Extract<Cell, { kind: 'text' }>, 'kind' | 'text'> = {}): Cell => ({ kind: 'text', text: t, ...more });
const face = (raw: string | undefined): Cell => (raw ? { kind: 'person', who: raw } : { kind: 'nobody' });
const ring = (cls: Row['class']): Mark => ({ kind: 'ring', cls });

const CLASSES: readonly { readonly id: Row['class']; readonly text: string }[] = [
  { id: 'not-started', text: 'Not started' },
  { id: 'in-progress', text: 'In progress' },
  { id: 'done', text: 'Done' },
  { id: 'parked', text: 'Set aside' },
];

/** The labels that say where work sits in the product, shown and grouped together as Domain › Feature (VAN-3211). */
const SITED = new Set(['feature', 'domain']);

/** The places every piece of work stands in (VAN-3211): the choice fields of the one base all work is built on, and where it sits in the product. A list across kinds shows them, where a list of one kind shows that kind's own fields. */
const PLACES = shippedDef('work-item').labels.filter((l) => l.type === 'choice' || SITED.has(l.name));

/** The fields a list shows: a kind's own, or across kinds the places all work shares. */
const labelsOf = (k: KindDef | undefined) => k?.labels ?? PLACES;

/** The properties a kind's list can show. */
export function itemProps(k: KindDef | undefined): Prop[] {
  const labels = labelsOf(k)
    .filter((l) => l.name !== 'due' && l.name !== 'domain')
    .map((l) => ({ id: `l-${l.name}`, text: l.name === 'feature' ? 'Domain › Feature' : (l.title ?? l.name.charAt(0).toUpperCase() + l.name.slice(1)), track: 'minmax(72px,auto)' }));
  return [
    ...(k ? [] : [{ id: 'kind', text: 'Work type', track: 'minmax(72px,auto)' }]),
    { id: 'asker', text: 'Filed by', track: 'minmax(110px,auto)' },
    { id: 'asked', text: 'Asked by', track: 'minmax(80px,auto)' },
    { id: 'state', text: 'State', track: 'minmax(110px,auto)' },
    { id: 'owner', text: roleWords(k).owner, track: 'minmax(110px,auto)' },
    { id: 'holder', text: 'Working on it', track: 'minmax(120px,auto)' },
    ...labels,
    { id: 'due', text: 'Due', track: 'minmax(90px,auto)' },
    { id: 'forecast', text: 'Forecast', track: 'minmax(96px,auto)' },
    { id: 'epic', text: 'Epic', track: 'minmax(90px,auto)' },
    { id: 'plan', text: 'Plan', track: 'minmax(90px,auto)' },
    { id: 'parent', text: 'Parent', track: 'minmax(90px,auto)' },
    { id: 'parts', text: 'Parts', track: 'minmax(80px,auto)' },
    { id: 'waits', text: 'Blocked', track: 'minmax(110px,auto)' },
    { id: 'next', text: 'Next step', track: 'minmax(120px,auto)' },
    { id: 'failed', text: 'Failed', track: 'minmax(72px,auto)' },
    { id: 'created', text: 'Filed', track: 'minmax(80px,auto)' },
    { id: 'updated', text: 'Updated', track: 'minmax(80px,auto)' },
    { id: 'age', text: 'Since it moved', track: 'minmax(56px,auto)' },
  ];
}

/** The orders the item query reads (VAN-3042), the kind's hand order first. */
export function itemOrders(k: KindDef | undefined): Choice[] {
  return [...(k ? [{ id: 'rank', text: 'By hand' }] : []), { id: 'updated', text: 'Updated' }, { id: 'created', text: 'Created' }, { id: 'age', text: 'Longest in its state' }, { id: 'forecast', text: 'Forecast' }, { id: 'asked', text: 'Most asked for' }, { id: 'key', text: 'Key' }];
}

/** The groups of a list read by what can start (VAN-5084), in the order a person works them: start, unblock, watch, answer, and what is set aside. */
const STANDS: readonly (Pick<Group, 'text' | 'pill' | 'note' | 'folded' | 'kept'> & { readonly id: Readiness; /** What its head says while it holds nothing. */ readonly none?: string })[] = [
  { id: 'ready', text: 'Can start now', pill: 'ready', kept: true },
  { id: 'blocked', text: 'Blocked', pill: 'blocked', note: 'Start what is in the way first.', kept: true, none: '' },
  { id: 'moving', text: 'In progress', pill: 'work', kept: true, none: 'Each row here says who is on it, with Open the conversation.' },
  { id: 'incoming', text: 'New requests', pill: 'ask', note: 'Accept, decline, or mark a duplicate.' },
  { id: 'aside', text: 'Set aside', pill: 'plain', folded: true },
  { id: 'done', text: 'Done', pill: 'done', folded: true },
];

/** The grouping by what can start: every group with how many it holds in all, and where the rest of each is. */
function startGrouping(counts: Readonly<Record<string, number>> | undefined, more: ((stands: string) => string) | undefined): Grouping {
  return {
    id: 'start',
    text: 'What can start',
    groups: STANDS.map(({ none, note: said, ...g }): Group => {
      const count = counts ? (counts[g.id] ?? 0) : undefined;
      const note = count === 0 && none !== undefined ? none : said;
      return { ...g, ...(note ? { note } : {}), ...(count !== undefined ? { count } : {}), ...(more && count ? { more: { text: `All ${count} ${g.text.toLowerCase()}`, href: more(g.id) } } : {}) };
    }),
  };
}

/** What a person does next about a row: start it, what it comes after, or who is on it. None where the row says nothing. */
function nextCell(r: ItemRow): Cell | undefined {
  const s = r.start;
  if (s?.stands === 'ready') return s.builds || s.frees ? { kind: 'next', ...(s.builds ? { start: { key: r.key, api: `/api/v1/items/${encodeURIComponent(r.key)}`, ...(s.asks ? { asks: true as const } : {}) } } : {}), ...(s.frees ? { frees: s.frees } : {}) } : undefined;
  if (s?.stands === 'blocked') return { kind: 'next', after: s.after.map((a) => ({ text: a.text, ...(a.key && a.workspace ? { href: itemUrl(a.workspace, a.key) } : {}), ...(a.title ? { title: a.title } : {}) })), ...(s.day ? { day: shortDay(s.day) } : {}) };
  if (s?.stands !== 'moving') return undefined;
  const on: Mark | undefined = r.agentShown ? { kind: 'agent', shown: r.agentShown, live: r.beats === true } : r.holders[0] ? { kind: 'person', who: r.holders[0] } : undefined;
  if (on || r.working?.href) return { kind: 'next', ...(on ? { on } : {}), ...(r.working?.href ? { talk: r.working.href } : {}) };
  return s.line ? { kind: 'next', line: { href: itemUrl(s.line.workspace, s.line.key), key: s.line.key, title: s.line.title } } : undefined;
}

/** A label's title as a heading says it. */
const titleOf = (l: { readonly name: string; readonly title?: string | undefined }): string => l.title ?? l.name.charAt(0).toUpperCase() + l.name.slice(1);
/** A label's value as a group's id: empty when it has none. */
/** A label's value as a person reads it: a type in words, any other as it is. */
const labelSaid = (name: string, v: string): string => (name === 'type' ? typeSaid(v) : v);
const labelText = (v: unknown): string => (v === undefined || v === null ? '' : String(v));
/** The item a row is part of, from the column the page read; none when it is not part of one. */
const parentOf = (r: ItemRow): string | undefined => (r.columns?.['parent'] && r.columns['parent'] !== 'none' ? r.columns['parent'] : undefined);
/** The epic a row sits in, from the column the page read. A top item with parts is an epic itself, and groups with its own work. */
const epicOf = (r: ItemRow): string | undefined => (r.columns?.['epic'] && r.columns['epic'] !== 'none' ? r.columns['epic'] : undefined);
/** Keys in the order they were given, so sprints stand in turn: SW-9 before SW-10. */
const byKey = new Intl.Collator('en', { numeric: true });
/** The plan a row is in (VAN-3211), from the column the page read. */
const planOf = (r: ItemRow): string => (r.columns?.['plan'] && r.columns['plan'] !== 'none' ? r.columns['plan'] : '');
const epicGroup = (r: ItemRow): string => epicOf(r) ?? (!parentOf(r) && r.columns?.['parts'] && r.columns['parts'] !== 'none' ? r.key : '');

/** Every choice label a drop can set; one that holds several groups by the values the rows hold, as a drop would take the others off. */
const choiceLabels = (k: KindDef | undefined) => labelsOf(k).filter((l) => l.type === 'choice' && !l.several && l.choices?.length);

/** The groupings a list of a kind can make, with the groups of each; counts by state come from the page's own count. */
export function itemGroupings(k: KindDef | undefined, rows: readonly ItemRow[], opts: { readonly stateCounts?: Readonly<Record<string, number>>; readonly stateTotals?: Readonly<Record<string, number>>; readonly stateMore?: (state: string) => string; readonly weekNote?: string; /** The day grouping, which reads every row it holds (work-day.ts). */ readonly days?: Grouping; /** Each epic's and each plan's title by its key, for the groups of the Epic and Plan groupings. */ readonly titles?: ReadonlyMap<string, string>; /** The space's check level: a free lifecycle shows its review only where a check asks for one (VAN-3154). */ readonly check?: StepLevel<'check'>; /** The features and domains the rows name, read live from the catalog, where the list groups by them. */ readonly facts?: Facts; /** How many stand in each place for a person who wants to start work, and where the rest of each is, where the page counted them. */ readonly startCounts?: Readonly<Record<string, number>>; readonly startMore?: (stands: string) => string }): Grouping[] {
  const seen = (f: (r: ItemRow) => string): Group[] => [...new Set(rows.map(f))].filter(Boolean).sort().map((v) => ({ id: v, text: v }));
  const owners = seen((r) => r.owner ?? '').map((g): Group => ({ ...g, mark: { kind: 'person', who: g.id }, text: nameOf(g.id) }));
  const holders = seen((r) => r.agent ?? r.holders[0] ?? '').map((g): Group => {
    const agent = rows.find((r) => r.agent === g.id)?.agentShown;
    return agent ? { ...g, mark: { kind: 'agent', shown: agent, live: false }, text: agentLine(agent, undefined, (w) => nameOf(w.name)) } : { ...g, mark: { kind: 'person', who: g.id }, text: nameOf(g.id) };
  });
  const nobodyGroup: Group = { id: '', text: 'Nobody' };
  const askers = seen((r) => r.asker ?? '').map((g): Group => ({ ...g, mark: { kind: 'person', who: g.id }, text: nameOf(g.id) }));
  const states: Grouping | undefined = k && {
    id: 'state',
    text: 'State',
    groups: shownStates(k, opts.check ?? 'proof').map((s) => {
      const count = opts.stateCounts?.[s.id];
      const done = s.class === 'done';
      // A limit counts every item of the kind in the state, whatever the list narrows to (VAN-3043).
      const limit = s.limit !== undefined && opts.stateTotals ? { most: s.limit, now: opts.stateTotals[s.id] ?? 0 } : undefined;
      return { id: s.id, text: s.text, mark: ring(s.class), drop: moveDrop(k, s.id), ...(count !== undefined ? { count } : {}), ...(limit ? { limit } : {}), ...(s.class === 'parked' ? { folded: true } : {}), ...(done && opts.weekNote ? { note: opts.weekNote } : {}), ...(opts.stateMore ? { more: { text: done ? `All ${s.text.toLowerCase()}` : `All ${count ?? ''} ${s.text.toLowerCase()}`.replace(/\s+/g, ' '), href: opts.stateMore(s.id) } } : {}) };
    }),
  };
  const classes: Grouping = { id: 'class', text: 'State', groups: CLASSES.map((c) => ({ id: c.id, text: c.text, mark: ring(c.id), ...(c.id === 'parked' ? { folded: true } : {}) })) };
  const cap = (v: string): string => v.charAt(0).toUpperCase() + v.slice(1);
  // Across kinds a row may hold a value its own kind names and the shared list does not: it groups under that value, and no drop sets it.
  const labels: Grouping[] = choiceLabels(k).map((l) => ({ id: `l-${l.name}`, text: l.title ?? cap(l.name), groups: [...l.choices!.map((v) => ({ id: v, text: cap(labelSaid(l.name, v)), drop: { label: l.name, value: v } })), ...seen((r) => labelText(r.labels[l.name])).filter((g) => !l.choices!.includes(g.id)).map((g) => ({ ...g, text: cap(labelSaid(l.name, g.text)) })), { id: '', text: `No ${(l.title ?? l.name).toLowerCase()}`, drop: { label: l.name, value: '' } }] }));
  // An epic's group says its title where the page read it.
  const titled = (g: Group): Group => ({ ...g, text: opts.titles?.get(g.id) ? `${g.id} ${opts.titles.get(g.id)}` : g.id });
  const epics: Grouping = { id: 'epic', text: 'Epic', groups: [...seen(epicGroup).map(titled), { id: '', text: 'No epic' }] };
  const plans: Grouping = { id: 'plan', text: 'Plan', groups: [...seen(planOf).sort((a, b) => byKey.compare(a.id, b.id)).map(titled), { id: '', text: 'No plan' }] };
  // Every other label groups by the values the rows hold, and the parent by its key (VAN-5044): any field the list reads groups it. Feature and domain group as one, Domain › Feature (VAN-3211).
  const placed = labelsOf(k).some((l) => l.name === 'feature');
  const open: Grouping[] = labelsOf(k)
    .filter((l) => !(l.type === 'choice' && !l.several && l.choices?.length) && l.name !== 'due' && !(placed && SITED.has(l.name)))
    .map((l) => ({ id: `l-${l.name}`, text: titleOf(l), groups: [...seen((r) => labelText(r.labels[l.name])), { id: '', text: `No ${titleOf(l).toLowerCase()}` }] }));
  const parents: Grouping = { id: 'parent', text: 'Parent', groups: [...seen((r) => parentOf(r) ?? ''), { id: '', text: 'No parent' }] };
  const kinds = seen((r) => r.kind).map((g): Group => ({ ...g, text: rows.find((r) => r.kind === g.id)?.kindName ?? g.text }));
  return [startGrouping(opts.startCounts, opts.startMore), ...(opts.days ? [opts.days] : []), states ?? classes, { id: 'asker', text: 'Filed by', groups: [...askers, { id: '', text: 'The hub' }] }, { id: 'owner', text: roleWords(k).owner, groups: [...owners, nobodyGroup] }, { id: 'holder', text: 'Working on it', groups: [...holders, nobodyGroup] }, ...(placed ? [featureGrouping(rows, opts.facts ?? NO_FACTS, opts.titles)] : []), ...labels, ...open, epics, plans, parents, ...(k ? [] : [{ id: 'kind', text: 'Work type', groups: kinds }]), { id: 'none', text: 'None', groups: [] }];
}

/** A pill for an item overdue or due soon; none for one that is neither. */
export const duePillOf = (r: Pick<Row, 'due'>): Cell | undefined => (r.due?.overdue ? { kind: 'pill', tone: 'bad', text: 'Overdue', title: `Due ${r.due.date}` } : r.due?.soon ? { kind: 'pill', tone: 'warn', text: 'Due soon', title: `Due ${r.due.date}` } : undefined);

/** What the list shows of an item: its mark, key, title, the line under it, and a cell per property. */
export function itemRowOf(k: KindDef | undefined, r: ItemRow, kinds: readonly KindRow[] = [], today: string = dayOf(), facts: Facts = NO_FACTS): ListRow {
  const href = itemUrl(r.workspace, r.key);
  // Across kinds, each row reads its state in its own kind's words.
  const own = k ?? kinds.find((x) => x.address === r.kind)?.definition;
  // A request that waits on its work reads that work's stage (VAN-3211).
  const stateText = r.work?.stage && own && waitsOnWork(own, r.state) && r.work.stage !== 'dropped' ? STAGE_WORDS[r.work.stage] : (own?.states.find((s) => s.id === r.state)?.text ?? r.state);
  const cols = r.columns ?? {};
  const parent = parentOf(r);
  const waits = cols['waits-on'] && cols['waits-on'] !== 'none' ? cols['waits-on'].split(', ') : [];
  // No one holding it leaves the cell empty: an empty ring on most rows says nothing. A finished item is no one's to work on.
  const closed = r.class === 'done' || r.class === 'parked';
  const holder: Cell | undefined = closed ? undefined : r.agentShown ? { kind: 'agent', shown: r.agentShown, live: r.beats === true } : r.holders[0] ? face(r.holders[0]) : undefined;
  // At S the state carries what stops it: a failed delivery, or the items it waits on (the item page's blocked line, in a word).
  const state: Cell = r.failed ? { kind: 'pill', tone: 'bad', text: `${stateText}, failed`, title: `${r.failed.what}, at ${r.failed.stage}` } : waits.length ? text(`${stateText}, blocked`, { tone: 'late', title: `Waits on ${waits.join(', ')}` }) : text(stateText);
  const cells: Record<string, Cell> = {
    state,
    owner: face(r.owner),
    ...(holder ? { holder } : {}),
    updated: text(shortDay(r.updated), { title: `Changed ${r.updated}` }),
    ...(r.due ? { due: duePillOf(r) ?? text(shortDay(r.due.date)) } : {}),
    ...(r.forecast ? { forecast: text(shortDay(r.forecast.p50), { icon: 'clock', title: `50% by ${r.forecast.p50}, 85% by ${r.forecast.p85}${r.forecast.held ? `; ${r.forecast.held}` : ''}` }) } : {}),
    ...(epicOf(r) ? { epic: { kind: 'key', key: epicOf(r)! } } : {}),
    ...(planOf(r) ? { plan: { kind: 'key', key: planOf(r) } } : {}),
    ...(parent ? { parent: { kind: 'key', key: parent } } : {}),
    ...(cols['parts'] && cols['parts'] !== 'none' ? { parts: text(cols['parts']) } : {}),
    ...(waits.length ? { waits: { kind: 'waits', keys: waits } } : {}),
    // Failed delivery marks the card until newer evidence for its stage succeeds (VAN-3064).
    ...(r.failed ? { failed: { kind: 'pill', tone: 'bad', text: 'Failed', title: `${r.failed.what}, at ${r.failed.stage}` } } : {}),
    kind: text(kindWords(r.kindName, own ? jobOf(own) : undefined).one, { hue: hueOf(r.kind) }),
    asker: r.asker ? face(r.asker) : text('The hub', { title: 'The hub made it' }),
    ...(cols['asked'] && cols['asked'] !== 'none' ? { asked: text(peopleWords(Number(cols['asked']))) } : {}),
    created: text(shortDay(r.created), { title: `Filed ${r.created}` }),
    ...(r.work ? { work: { kind: 'work', ...r.work } } : {}),
  };
  const next = nextCell(r);
  if (next) cells['next'] = next;
  const age = ageCell(cols['moved'], r.class, today);
  if (age) cells['age'] = age;
  const faceOf = (who: string | undefined): Cell => ({ kind: 'face', mark: who ? { kind: 'person', who } : { kind: 'nobody' } });
  const brief: Record<string, Cell> = { ...(closed ? {} : r.agentShown ? { holder: { kind: 'face', mark: { kind: 'agent', shown: r.agentShown, live: r.beats === true } } } : r.holders[0] ? { holder: faceOf(r.holders[0]) } : {}), owner: faceOf(r.owner) };
  for (const l of labelsOf(own)) {
    const v = r.labels[l.name];
    if (v === undefined || v === null || l.name === 'due' || SITED.has(l.name)) continue;
    const said = labelSaid(l.name, String(v));
    cells[`l-${l.name}`] = text(said, { tone: l.name === 'size' ? 'size' : 'tag', title: `${l.title ?? l.name}: ${said}` });
  }
  // Where it sits in the product, by name: Domain › Feature (VAN-3211).
  const sited = featureCell(r.labels, facts);
  if (sited) cells['l-feature'] = sited;
  const groups: Record<string, string> = { state: r.state, class: r.class, owner: r.owner ?? '', holder: r.agent ?? r.holders[0] ?? '', kind: r.kind, asker: r.asker ?? '', created: r.created };
  for (const l of labelsOf(k)) if (l.name !== 'due') groups[`l-${l.name}`] = labelText(r.labels[l.name]);
  groups['parent'] = parent ?? '';
  groups['epic'] = epicGroup(r);
  groups['plan'] = planOf(r);
  groups['work'] = r.work?.stage ?? '';
  groups['start'] = r.start?.stands ?? '';
  groups['feature'] = featureGroupOf(r.labels);
  // An agent at work shows its step, its time, and its spend, as its Floor card does (VAN-5017). Who holds it is the holder's cell, so a claim alone adds no line.
  const w = r.working;
  const sub: RowSub | undefined = w ? { kind: 'working', step: w.step ?? 'Working', took: tookText(w.ms), ...(w.spend ? { spend: w.spend } : {}) } : r.resume ? { kind: 'text', text: r.resume } : undefined;
  return {
    key: r.key,
    title: r.title,
    href,
    cls: r.class,
    look: lookOf({ class: r.class, grade: r.grade, live: !!r.run || r.holders.length > 0 || (r.work?.cls === 'in-progress' && !!own && waitsOnWork(own, r.state)) }),
    line: stateText,
    ...(sub ? { sub } : {}),
    cells,
    brief,
    groups,
    ...(parent ? { parent } : {}),
    ...(r.class === 'done' || r.class === 'parked' ? { quiet: true } : {}),
    ...(r.class === 'not-started' || r.class === 'in-progress' ? { movable: true } : {}),
  };
}

/** The groupings of the places every piece of work stands in, in the order the Group menu offers them. */
export const PLACE_GROUPS: readonly string[] = ['feature', 'epic', 'plan', 'owner', 'l-type'];

/** What a row of work shows where the list is grouped by a place and nobody chose its fields: where the work stands (VAN-3211). */
const PLACE_PROPS: readonly string[] = ['l-type', 'plan', 'epic', 'owner', 'state'];

/** Whether a grouping reads the work itself, each piece a row, and never the epic above it (VAN-3211, VAN-5084). */
export const readsWork = (group: string): boolean => group === 'start' || PLACE_GROUPS.includes(group);

/** A list grouped by a place, with no fields chosen by its reader or its space, shows where each piece of work stands. */
export function placeShaped<D extends { readonly view: string; readonly group: string; readonly props: readonly string[] }>(d: D, chosen: boolean, offered: readonly { readonly id: string }[]): D {
  if (chosen || d.view !== 'list' || !PLACE_GROUPS.includes(d.group)) return d;
  return { ...d, props: PLACE_PROPS.filter((id) => offered.some((o) => o.id === id)) };
}

/** What a list of items can show and what it opens on: the list by the day filed, for a kind and for all of a space's work alike (VAN-5073); the board and the plan are a tab away. */
export function itemOptions(k: KindRow | undefined, views: readonly ViewId[], props: readonly Prop[], groupings: readonly Grouping[], copied = false): DisplayOptions {
  const def = k?.definition;
  const has = (id: string): boolean => props.some((p) => p.id === id);
  const base = (keep: readonly string[]): string[] => keep.filter(has);
  return {
    views,
    // The places every piece of work stands in lead the menu (VAN-3211): Domain › Feature, Epic, Plan, Owner, Type.
    groups: [...['start', ...PLACE_GROUPS].flatMap((id) => groupings.filter((g) => g.id === id)), ...groupings.filter((g) => g.id !== 'start' && !PLACE_GROUPS.includes(g.id))].map((g) => ({ id: g.id, text: g.text })),
    orders: itemOrders(def),
    props: props.map((p) => ({ id: p.id, text: p.text })),
    columns: def ? 'state' : 'class',
    fallback: {
      view: views[0] ?? 'list',
      // The list opens on what came in: by the day filed, newest first, each row with its kind, filer, state, and holder (VAN-5073).
      base: { group: 'created', order: 'created', props: base(['kind', 'asker', 'state', 'holder']), density: 'compact' },
      views: {
        // A copied tracker's cards say their type and parent, as the tracker's own board does.
        board: { group: def ? 'state' : 'class', order: def ? 'rank' : 'updated', props: base([...(copied ? ['l-type', 'parent'] : []), 'l-size', 'l-priority', 'due', 'forecast', 'waits', 'failed', 'asker', 'holder', 'age']), density: 'comfortable' },
      },
    },
  };
}
