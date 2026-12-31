/**
 * What a tracker asks people for and sets by itself, in the words of the
 * mirror kind's own lifecycle (VAN-3175 point 5): the fields a move needs,
 * the ones its form shows, what it sets, who it hands the item to, and the
 * fields a new item needs. A field of the tracker is the label, the owner,
 * or the scope the mapping makes of it. What the mapping, the kind, or the
 * hub has no place for is said, each with why, and never guessed.
 */
import type { SetupDoes, SetupField, SetupRule, SetupWorkflow, TrackerSetup } from '@vantage/connectors';
import type { LifecycleMove } from '@vantage/model';
import type { KindDef } from '../tracking/kinds.ts';
import { fitLabels } from '../tracking/labels.ts';
import type { Mapping } from '../tracking/import-map.ts';

/** What a move asks for and sets. */
export type Asks = Pick<LifecycleMove, 'needs' | 'form' | 'set' | 'owner'>;

/** What the mirror wrote of these on a kind, so what an owner added stays and what the tracker drops goes. */
export interface KeptAsks {
  /** By move, as `from>to`. */
  readonly moves: Readonly<Record<string, Asks>>;
  /** The labels it made every new item name. */
  readonly required: readonly string[];
}

export const NO_ASKS: KeptAsks = { moves: {}, required: [] };

/** What a tracker's fields are read against: the mapping, and the kind the items are of. */
export interface AskTerms {
  readonly mapping: Mapping;
  readonly def: KindDef;
}

/** The fields every ticket holds, so nothing has to ask for them. */
const HELD: ReadonlySet<string> = new Set(['summary', 'reporter', 'project', 'issuetype', 'status']);

type Place = { readonly to: string } | { readonly why: string };

/** Where one field of the tracker lands, in the words a move's needs and form use, or why it lands nowhere. */
function placeOf(field: SetupField, { mapping, def }: AskTerms): Place {
  const names = [field.id.toLowerCase(), field.name.toLowerCase()];
  const is = (name: string | undefined): boolean => name !== undefined && names.includes(name.toLowerCase());
  if (field.id === 'comment') return { to: 'note' };
  if (is(mapping.owner)) return { to: 'owner' };
  const at = Object.entries(mapping.labels).find(([name]) => is(name));
  if (!at) return { why: Object.entries(mapping.contacts).some(([name, kept]) => kept && is(name)) ? "it holds a customer's contact details, which are no label" : is(mapping.holder) ? 'it says who holds the item, which no move asks for' : 'the mapping does not place it' };
  const map = at[1];
  if (map === null) return { why: 'the mapping leaves it out' };
  if ('scope' in map) return { to: 'scope' };
  if ('section' in map) return { why: `it is the section ${map.section} of the item's body` };
  if (!def.labels.some((l) => l.name === map.label)) return { why: `no ticket has shown what label ${map.label} holds yet` };
  return { to: `label:${map.label}` };
}

/** The value a rule gives a field, as the label's own; or why the label does not take it. */
function valueOf(field: SetupField, label: string, value: string | null, { mapping, def }: AskTerms): { readonly value: string | number | null } | { readonly why: string } {
  const l = def.labels.find((x) => x.name === label)!;
  if (value === null) return l.required ? { why: `label ${label} is never cleared` } : { value: null };
  const names = [field.id.toLowerCase(), field.name.toLowerCase()];
  const map = Object.entries(mapping.labels).find(([name]) => names.includes(name.toLowerCase()))?.[1];
  if (map && 'label' in map && (map.sizes || map.unit)) return { why: 'the hub does not read a time a rule sets' };
  const mapped = map && 'label' in map && map.values ? map.values[value] : value;
  if (mapped === undefined) return { why: `the mapping has no value for ${value}` };
  const kept = fitLabels(def, { [label]: mapped }).labels[label];
  return kept === undefined ? { why: `label ${label} does not take ${value}` } : { value: kept };
}

/** Each of these once; undefined for none, so a move that asks nothing says nothing. */
const once = (all: readonly string[]): string[] | undefined => (all.length ? [...new Set(all)] : undefined);

/** A move's asks with nothing empty in them. */
function asksOf(a: { needs?: readonly string[] | undefined; form?: readonly string[] | undefined; set?: Asks['set']; owner?: Asks['owner'] }): Asks {
  const needs = once(a.needs ?? []);
  const form = once(a.form ?? []);
  return { ...(needs ? { needs } : {}), ...(form ? { form } : {}), ...(a.set && Object.keys(a.set).length ? { set: a.set } : {}), ...(a.owner ? { owner: a.owner } : {}) };
}

/** Whether a move asks for or sets anything, so it is more than an open one. */
export const asksAny = (m: Asks): boolean => !!(m.needs?.length || m.form?.length || m.owner || Object.keys(m.set ?? {}).length);

/** What one rule comes to: what the hub does of it, and each part it cannot, with why. */
function carry(does: SetupDoes, terms: AskTerms): { readonly asks: Asks; readonly left: readonly string[] } {
  if (does.is === 'needs' || does.is === 'form') {
    const to: string[] = [];
    const left: string[] = [];
    for (const f of does.fields) {
      if (does.is === 'needs' && HELD.has(f.id)) continue;
      const p = placeOf(f, terms);
      if ('to' in p) to.push(p.to);
      else left.push(`${f.name}: ${p.why}`);
    }
    return { asks: asksOf({ [does.is]: to }), left };
  }
  const p = placeOf(does.field, terms);
  if ('why' in p) return { asks: {}, left: [`${does.field.name}: ${p.why}`] };
  if (does.is === 'owner') return p.to === 'owner' ? { asks: { owner: does.to }, left: [] } : { asks: {}, left: [`${does.field.name}: the mapping does not make it the owner`] };
  if (p.to === 'owner' && does.value === null) return { asks: { owner: 'none' }, left: [] };
  if (!p.to.startsWith('label:')) return { asks: {}, left: [`${does.field.name}: a move sets no ${p.to} by name`] };
  const label = p.to.slice(6);
  const v = valueOf(does.field, label, does.value, terms);
  return 'why' in v ? { asks: {}, left: [`${does.field.name}: ${v.why}`] } : { asks: { set: { [label]: v.value } }, left: [] };
}

/** Everything a transition's rules ask for and set that the hub does, a later rule over an earlier, and each rule it does not do whole, in a few words. */
export function carried(rules: readonly SetupRule[] | undefined, terms: AskTerms): { readonly asks: Asks; readonly left: readonly { readonly part: SetupRule['part']; readonly says: string; readonly some: boolean }[] } {
  let asks: Asks = {};
  const left: { part: SetupRule['part']; says: string; some: boolean }[] = [];
  for (const r of rules ?? []) {
    const c = r.does ? carry(r.does, terms) : undefined;
    if (!c) left.push({ part: r.part, says: r.says, some: false });
    else {
      asks = asksOf({ needs: [...(asks.needs ?? []), ...(c.asks.needs ?? [])], form: [...(asks.form ?? []), ...(c.asks.form ?? [])], set: { ...asks.set, ...c.asks.set }, owner: c.asks.owner ?? asks.owner });
      if (c.left.length) left.push({ part: r.part, says: `${r.says} (${c.left.join('; ')})`, some: asksAny(c.asks) });
    }
  }
  return { asks, left };
}

/**
 * One move for several ways between the same two states: it needs, and sets,
 * only what every one of them does, so it never refuses what one way let
 * through, and its form shows the fields of each. `less` says whether
 * something one way did is left out.
 */
export function joined(ways: readonly Asks[]): { readonly asks: Asks; readonly less: boolean } {
  const [first, ...rest] = ways;
  if (!first || !rest.length) return { asks: first ?? {}, less: false };
  const needs = (first.needs ?? []).filter((n) => rest.every((w) => w.needs?.includes(n)));
  const set = Object.fromEntries(Object.entries(first.set ?? {}).filter(([k, v]) => rest.every((w) => w.set !== undefined && k in w.set && w.set[k] === v)));
  const owner = rest.every((w) => w.owner === first.owner) ? first.owner : undefined;
  const less = ways.some((w) => (w.needs ?? []).some((n) => !needs.includes(n)) || Object.keys(w.set ?? {}).some((k) => !(k in set)) || w.owner !== owner);
  return { asks: asksOf({ needs, form: ways.flatMap((w) => w.form ?? []).sort(), set, owner }), less };
}

/** What is on a drawn move and the mirror did not write there: an owner's own. */
function ownersOwn(had: Asks, wrote: Asks | undefined): Asks {
  const not = (all: readonly string[] | undefined, mine: readonly string[] | undefined): string[] => (all ?? []).filter((x) => !mine?.includes(x));
  const set = Object.fromEntries(Object.entries(had.set ?? {}).filter(([k, v]) => !(wrote?.set && k in wrote.set && wrote.set[k] === v)));
  return asksOf({ needs: not(had.needs, wrote?.needs), form: not(had.form, wrote?.form), set, owner: had.owner === wrote?.owner ? undefined : had.owner });
}

/** A move the tracker allows laid over the one the kind drew: what the tracker asks now, what an owner added, and not what the mirror wrote and the tracker dropped. `wrote` answers what of it is the mirror's. */
export function laidOver(now: LifecycleMove, had: LifecycleMove | undefined, wrote: Asks | undefined): { readonly move: LifecycleMove; readonly wrote: Asks } {
  const own = had ? ownersOwn(had, wrote) : {};
  const { needs: _n, form: _f, set: _s, owner: _o, ...rest } = had ?? now;
  const { needs, form, set, owner, ...base } = now;
  const asks = asksOf({ needs: [...(needs ?? []), ...(own.needs ?? [])], form: [...(form ?? []), ...(own.form ?? [])], set: { ...own.set, ...set }, owner: owner ?? own.owner });
  const mine = asksOf({ needs: (needs ?? []).filter((n) => !own.needs?.includes(n)), form: (form ?? []).filter((f) => !own.form?.includes(f)), set, owner });
  return { move: { ...rest, ...base, ...asks }, wrote: mine };
}

/** The labels every new item of a kind must name, as the tracker asks of every ticket type in it; undefined while the tracker did not say. */
export interface NewNeeds {
  readonly labels?: readonly string[];
  readonly lines: readonly string[];
  /** Each field asked for that no new item here must name, by its name in the tracker, and why. */
  readonly left: readonly LeftField[];
  /** Why the tracker's asks were not read. */
  readonly unread?: string;
}

export interface LeftField {
  readonly name: string;
  readonly why: string;
}

export function newNeeds(setup: TrackerSetup, kind: string, types: readonly string[], flows: readonly SetupWorkflow[], terms: AskTerms): NewNeeds {
  if (!setup.creates) return { left: [], ...(setup.creates_unread ? { lines: [`new items of ${kind}: the fields its tracker asks of a new ticket were not read: ${setup.creates_unread}`], unread: setup.creates_unread } : { lines: [] }) };
  const asked = types.map((type) => {
    const rules = flows.filter((w) => w.types.includes(type)).flatMap((w) => w.creates ?? []);
    const all = [...(setup.creates!.find((c) => c.type === type)?.needs ?? []), ...rules.flatMap((r) => (r.does?.is === 'needs' ? r.does.fields : []))];
    return { type, fields: new Map(all.filter((f) => !HELD.has(f.id)).map((f) => [f.id, f])) };
  });
  const labels: string[] = [];
  const left: LeftField[] = [];
  for (const [id, f] of new Map(asked.flatMap((a) => [...a.fields]))) {
    const of = asked.filter((a) => a.fields.has(id)).map((a) => a.type);
    const p = placeOf(f, terms);
    const no = 'why' in p ? p.why : p.to === 'note' ? 'a new item takes no note' : of.length < types.length ? `only ${of.join(', ')} asks for it, and the kind holds ${types.filter((t) => !of.includes(t)).join(', ')} as well` : undefined;
    if (no) left.push({ name: f.name, why: no });
    // Every item has an owner and a scope: the ones it is given, or its space's own.
    else if ('to' in p && p.to.startsWith('label:')) labels.push(p.to.slice(6));
  }
  return { labels: [...new Set(labels)], left, lines: left.map((f) => `new items of ${kind}: a field its tracker asks for does not come across: ${f.name} (${f.why})`) };
}
