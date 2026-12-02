/**
 * Tracked items as a list engine source (VAN-5017): the properties a kind
 * can show (its state, owner, holder, every label it reads, due, forecast,
 * parent, parts, what it waits on, when it changed), the groupings it can
 * make (its states, which a drop moves an item to; its owner and holder;
 * each choice label, which a drop sets), and the orders the item query
 * reads. With no kind picked, the source spans the space's kinds and
 * groups by state class, since states are each kind's own.
 */
import type { KindDef, KindRow } from '../tracking/kinds.ts';
import type { Row } from '../tracking/read.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { ring } from './marks.ts';
import { agentFace, keyChip, nobody, nobodyFace, personFace } from './grammar.ts';
import { nameOf } from './people.ts';
import { duePill, itemUrl } from './work-views.ts';
import type { Choice, DisplayOptions, ViewId } from './list/display.ts';
import type { Group, Grouping, ListRow, Prop } from './list/model.ts';
import { readsDue } from '../tracking/due.ts';
import { tookText } from '../tracking/runs-text.ts';

/** A row as the page read it: the item, the columns it asked for, and its forecast. */
export interface ItemRow extends Row {
  readonly columns?: Readonly<Record<string, string>>;
  readonly forecast?: { readonly p50: string; readonly p85: string };
  /** The agent run that works it now, as the Floor reads it: its last step, how long it has run, and what it has cost. */
  readonly working?: { readonly step?: string; readonly ms: number; readonly spend?: string };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A day as a dense cell says it: Dec 3. */
export const shortDay = (day: string): string => (/^\d{4}-\d{2}-\d{2}/.test(day) ? `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}` : day);

const first = (name: string): string => nameOf(name).split(/\s+/)[0] ?? name;
const cell = (cls: string, html: string, title?: string): string => `<span class="cell ${cls}"${title ? ` title="${escapeHtml(title)}"` : ''}>${html}</span>`;
const face = (raw: string | undefined): string => (raw ? `<span class="who-line">${personFace(raw, 'sm')}<span>${escapeHtml(first(raw))}</span></span>` : nobody());

const CLASSES: readonly { readonly id: Row['class']; readonly text: string }[] = [
  { id: 'not-started', text: 'Not started' },
  { id: 'in-progress', text: 'In progress' },
  { id: 'done', text: 'Done' },
  { id: 'parked', text: 'Set aside' },
];

/** Whether a kind's items carry a label of this name. */
const labelsOf = (k: KindDef | undefined) => k?.labels ?? [];

/** The properties a kind's list can show. */
export function itemProps(k: KindDef | undefined): Prop[] {
  const labels = labelsOf(k).filter((l) => l.name !== 'due').map((l) => ({ id: `l-${l.name}`, text: l.title ?? l.name.charAt(0).toUpperCase() + l.name.slice(1), track: 'minmax(72px,auto)' }));
  return [
    { id: 'state', text: 'State', track: 'minmax(110px,auto)' },
    { id: 'owner', text: 'Owner', track: 'minmax(110px,auto)' },
    { id: 'holder', text: 'Holder', track: 'minmax(120px,auto)' },
    ...(k ? [] : [{ id: 'kind', text: 'Kind', track: 'minmax(72px,auto)' }]),
    ...labels,
    ...(!k || readsDue(k) ? [{ id: 'due', text: 'Due', track: 'minmax(90px,auto)' }] : []),
    { id: 'forecast', text: 'Forecast', track: 'minmax(96px,auto)' },
    { id: 'parent', text: 'Parent', track: 'minmax(90px,auto)' },
    { id: 'parts', text: 'Parts', track: 'minmax(80px,auto)' },
    { id: 'waits', text: 'Blocked', track: 'minmax(110px,auto)' },
    { id: 'updated', text: 'Updated', track: 'minmax(80px,auto)' },
  ];
}

/** The orders the item query reads (VAN-3042), the kind's hand order first. */
export function itemOrders(k: KindDef | undefined): Choice[] {
  return [...(k ? [{ id: 'rank', text: 'By hand' }] : []), { id: 'updated', text: 'Updated' }, { id: 'created', text: 'Created' }, { id: 'age', text: 'Longest in its state' }, { id: 'forecast', text: 'Forecast' }, { id: 'key', text: 'Key' }];
}

/** Every choice label a drop can set. */
const choiceLabels = (k: KindDef | undefined) => labelsOf(k).filter((l) => l.type === 'choice' && l.choices?.length);

/** The groupings a list of a kind can make, with the groups of each; counts by state come from the page's own count. */
export function itemGroupings(k: KindDef | undefined, rows: readonly ItemRow[], opts: { readonly stateCounts?: Readonly<Record<string, number>>; readonly stateTotals?: Readonly<Record<string, number>>; readonly stateMore?: (state: string) => string; readonly weekNote?: string }): Grouping[] {
  const seen = (f: (r: ItemRow) => string): Group[] => [...new Set(rows.map(f))].filter(Boolean).sort().map((v) => ({ id: v, text: v }));
  const owners = seen((r) => r.owner ?? '').map((g) => ({ ...g, mark: personFace(g.id, 'sm'), text: nameOf(g.id) }));
  const holders = seen((r) => r.agent ?? r.holders[0] ?? '').map((g) => ({ ...g, mark: rows.some((r) => r.agent === g.id) ? agentFace(g.id, false, 'sm') : personFace(g.id, 'sm'), text: rows.some((r) => r.agent === g.id) ? g.id : nameOf(g.id) }));
  const nobodyGroup: Group = { id: '', text: 'Nobody' };
  const states: Grouping | undefined = k && {
    id: 'state',
    text: 'State',
    groups: k.states.map((s) => {
      const count = opts.stateCounts?.[s.id];
      const done = s.class === 'done';
      // A limit counts every item of the kind in the state, whatever the list narrows to (VAN-3043).
      const limit = s.limit !== undefined && opts.stateTotals ? { most: s.limit, now: opts.stateTotals[s.id] ?? 0 } : undefined;
      return { id: s.id, text: s.text, mark: ring(s.class), drop: { move: s.id }, ...(count !== undefined ? { count } : {}), ...(limit ? { limit } : {}), ...(s.class === 'parked' ? { folded: true } : {}), ...(done && opts.weekNote ? { note: opts.weekNote } : {}), ...(opts.stateMore ? { more: { text: done ? `All ${s.text.toLowerCase()}` : `All ${count ?? ''} ${s.text.toLowerCase()}`.replace(/\s+/g, ' '), href: opts.stateMore(s.id) } } : {}) };
    }),
  };
  const classes: Grouping = { id: 'class', text: 'State', groups: CLASSES.map((c) => ({ id: c.id, text: c.text, mark: ring(c.id), ...(c.id === 'parked' ? { folded: true } : {}) })) };
  const labels: Grouping[] = choiceLabels(k).map((l) => ({ id: `l-${l.name}`, text: l.title ?? l.name.charAt(0).toUpperCase() + l.name.slice(1), groups: [...l.choices!.map((v) => ({ id: v, text: v.charAt(0).toUpperCase() + v.slice(1), drop: { label: l.name, value: v } })), { id: '', text: `No ${(l.title ?? l.name).toLowerCase()}`, drop: { label: l.name, value: '' } }] }));
  const kinds = seen((r) => r.key.slice(0, r.key.lastIndexOf('-')));
  return [states ?? classes, { id: 'owner', text: 'Owner', groups: [...owners, nobodyGroup] }, { id: 'holder', text: 'Holder', groups: [...holders, nobodyGroup] }, ...labels, ...(k ? [] : [{ id: 'kind', text: 'Kind', groups: kinds }]), { id: 'none', text: 'None', groups: [] }];
}

/** What the list shows of an item: its mark, key, title, the line under it, and a cell per property. */
export function itemRowOf(k: KindDef | undefined, r: ItemRow, kinds: readonly KindRow[] = []): ListRow {
  const href = itemUrl(r.workspace, r.key);
  // Across kinds, each row reads its state in its own kind's words.
  const own = k ?? kinds.find((x) => x.prefix === r.key.slice(0, r.key.lastIndexOf('-')))?.definition;
  const stateText = own?.states.find((s) => s.id === r.state)?.text ?? r.state;
  const cols = r.columns ?? {};
  const parent = cols['parent'] && cols['parent'] !== 'none' ? cols['parent'] : undefined;
  const waits = cols['waits-on'] && cols['waits-on'] !== 'none' ? cols['waits-on'].split(', ') : [];
  const holder = r.agent ? `<span class="who-line">${agentFace(r.agent, r.beats === true, 'sm')}<span>${escapeHtml(r.agent)}</span></span>` : face(r.holders[0]);
  const cells: Record<string, string> = {
    state: cell('', escapeHtml(stateText)),
    owner: face(r.owner),
    holder,
    updated: cell('', escapeHtml(shortDay(r.updated)), `Changed ${r.updated}`),
    ...(r.due ? { due: duePill(r) || cell('', escapeHtml(shortDay(r.due.date))) } : {}),
    ...(r.forecast ? { forecast: cell('', `${ico('clock', 12)}${escapeHtml(shortDay(r.forecast.p50))}`, `50% by ${r.forecast.p50}, 85% by ${r.forecast.p85}`) } : {}),
    ...(parent ? { parent: keyChip(parent) } : {}),
    ...(cols['parts'] && cols['parts'] !== 'none' ? { parts: cell('', escapeHtml(cols['parts'])) } : {}),
    ...(waits.length ? { waits: cell('bad tag', `${ico('flag', 12)}waits on ${waits.map((w) => keyChip(w)).join(', ')}`) } : {}),
    kind: keyChip(r.key.slice(0, r.key.lastIndexOf('-'))),
  };
  const brief = { holder: r.agent ? agentFace(r.agent, r.beats === true, 'sm') : r.holders[0] ? personFace(r.holders[0], 'sm') : nobodyFace('sm'), owner: r.owner ? personFace(r.owner, 'sm') : nobodyFace('sm') };
  for (const l of labelsOf(k)) {
    const v = r.labels[l.name];
    if (v === undefined || v === null || l.name === 'due') continue;
    cells[`l-${l.name}`] = cell(l.name === 'size' ? 'size' : 'tag', escapeHtml(String(v)), `${l.title ?? l.name}: ${String(v)}`);
  }
  const groups: Record<string, string> = { state: r.state, class: r.class, owner: r.owner ?? '', holder: r.agent ?? r.holders[0] ?? '', kind: r.key.slice(0, r.key.lastIndexOf('-')) };
  for (const l of choiceLabels(k)) groups[`l-${l.name}`] = r.labels[l.name] === undefined || r.labels[l.name] === null ? '' : String(r.labels[l.name]);
  // An agent at work shows its step, its time, and its spend, as its Floor card does (VAN-5017).
  const w = r.working;
  const sub = w ? `<span class="run-line"><span class="live-line">${escapeHtml(w.step ?? 'Working')}</span><span>${escapeHtml(tookText(w.ms))}</span>${w.spend ? `<span>${escapeHtml(w.spend)} spent</span>` : ''}</span>` : r.run ? `<span class="live-line">${escapeHtml(r.run)}</span>` : r.resume ? escapeHtml(r.resume) : undefined;
  return {
    key: r.key,
    title: r.title,
    href,
    mark: ring(r.class),
    chip: keyChip(r.key, href, { title: r.title, mark: { ring: r.class }, line: stateText }),
    ...(sub ? { sub } : {}),
    cells,
    brief,
    groups,
    ...(parent ? { parent } : {}),
    ...(r.class === 'done' || r.class === 'parked' ? { quiet: true } : {}),
    ...(r.class === 'not-started' || r.class === 'in-progress' ? { movable: true } : {}),
  };
}

/** What a list of items can show and what it opens on: a kind with horizons on its board by horizon, any other kind on its board by state (VAN-3060); all of a space's work on its tree of outcomes and parts. */
export function itemOptions(k: KindRow | undefined, views: readonly ViewId[], props: readonly Prop[], groupings: readonly Grouping[]): DisplayOptions {
  const def = k?.definition;
  const horizon = def?.labels.some((l) => l.name === 'horizon' && l.type === 'choice');
  const has = (id: string): boolean => props.some((p) => p.id === id);
  const base = (keep: readonly string[]): string[] => keep.filter(has);
  return {
    views,
    groups: groupings.map((g) => ({ id: g.id, text: g.text })),
    orders: itemOrders(def),
    props: props.map((p) => ({ id: p.id, text: p.text })),
    columns: def ? 'state' : 'class',
    fallback: {
      view: def ? 'board' : 'tree',
      base: { group: def ? 'state' : 'class', order: def ? 'rank' : 'updated', props: base(['l-size', 'l-priority', 'due', 'forecast', 'waits', 'holder']), density: 'comfortable' },
      views: {
        // A roadmap's horizons ride across its lifecycle as swimlanes (VAN-3101).
        board: { group: def ? 'state' : 'class', ...(horizon ? { lanes: 'l-horizon' } : {}) },
        backlog: { group: horizon ? 'l-horizon' : 'none', order: 'rank', props: base(['l-size', 'l-priority', 'waits']) },
        table: { order: def ? 'rank' : 'updated', props: base(['state', 'owner', 'holder', 'l-size', 'l-priority', 'l-horizon', 'kind', 'due', 'forecast', 'waits', 'updated']) },
        tree: { props: base(['kind', 'state', 'parts', 'holder', 'forecast']) },
      },
    },
  };
}
