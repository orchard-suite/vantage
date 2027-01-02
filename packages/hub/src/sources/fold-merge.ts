/**
 * A kind of a folding mirror that its sister cannot take beside its own
 * (VAN-3209): a space keeps one kind for each front door and inbox
 * (VAN-3103), so a mirrored service desk joins the desk its team has. The
 * team's kind keeps its stages, its rules, and its labels, and gains what
 * the tracker's items need: each label, each choice, and each type of
 * request it lacks. A label the two kinds hold as different things is
 * added under the mirror's name, so no value is lost. An item takes the
 * state of the same name, else the first of the same class.
 */
import { isMap, isSeq, parseDocument, visit, type Document as YamlDocument, type YAMLMap } from 'yaml';
import { parseDocumentText, type KindLabel, type RequestTypeBlock } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { kindOf, type KindRow } from '../tracking/kinds.ts';
import { severalOf } from '../tracking/label-check.ts';
import type { RequestType } from '../tracking/request-types.ts';
import { LIST_SEPARATOR, type LabelValue } from '../tracking/state.ts';
import { stateIn } from '../tracking/rekind.ts';

/** Where the values of one label go. */
export interface LabelTo {
  readonly label: string;
  /** A value the target spells another way, to its spelling there. */
  readonly values: Readonly<Record<string, string>>;
  /** An item holds any of its values, not one. */
  readonly several?: true;
}

/** One kind joining another, worked out and not written. */
export interface Merge {
  readonly from: KindRow;
  readonly into: KindRow;
  /** Each state items stand in, the state they take, and how many. */
  readonly states: readonly { readonly from: string; readonly to: string; readonly items: number }[];
  /** Each label of the leaving kind, to where its values go. */
  readonly labels: Readonly<Record<string, LabelTo>>;
  /** What the target gains, as people read it: `till`, `area: checkout`, `type get-a-shop-login`. */
  readonly gains: readonly string[];
  /** The rules of the leaving kind that end with it. */
  readonly rules: readonly string[];
  /** The target's document with what it gains; absent when it lacks nothing. */
  readonly yaml?: string;
  /** Why the two cannot join. */
  readonly problem?: string;
}

const NAME = (slug: string, label: string): string => `${/^[a-z]/.test(slug) ? '' : 'from_'}${slug.replace(/-/g, '_')}_${label}`;
const lower = (values: readonly string[] | undefined): Map<string, string> => new Map((values ?? []).map((v) => [v.toLowerCase(), v]));

/** A label as a document writes it, required by nobody: the items that were there before have none. */
function optional(l: KindLabel, over: Partial<KindLabel> = {}): KindLabel {
  const { required: _, ...rest } = { ...l, ...over };
  return rest;
}

const typeBlock = (t: RequestType, asks: readonly string[]): RequestTypeBlock => ({ name: t.name, ...(t.title ? { title: t.title } : {}), ...(t.hint ? { hint: t.hint } : {}), nature: t.nature, asks: [...asks], ...(t.owner ? { owner: t.owner } : {}), ...(t.approvers ? { approvers: [...t.approvers] } : {}), ...(t.replyApprovers ? { reply_approvers: [...t.replyApprovers] } : {}), ...(t.followUp ? { follow_up: { ...t.followUp } } : {}), ...(t.open ? { open: true } : {}), ...(t.answers ? { answers: true } : {}), ...(t.fulfilledBy ? { fulfilled_by: t.fulfilledBy } : {}) });

/** The labels a document names itself, by name. */
const labelNodes = (block: YAMLMap): Map<string, YAMLMap> => {
  const have = block.get('labels');
  return new Map(isSeq(have) ? have.items.flatMap((x) => (isMap(x) && typeof x.get('name') === 'string' ? [[x.get('name') as string, x] as const] : [])) : []);
};

/** The values the leaving kind's items hold of a label. */
async function heldValues(db: Db, kindId: string, l: KindLabel): Promise<string[]> {
  const rows = await db.query<{ v: string }>('select distinct labels ->> $2 as v from item_rows where kind_id = $1 and labels ? $2 and labels ->> $2 is not null', [kindId, l.name]);
  return [...new Set(rows.flatMap((r) => (l.several ? severalOf(r.v) : [r.v])))];
}

/** Works out how one kind joins another, from the items it holds now, and writes nothing. */
export async function mergeOf(db: Db, from: KindRow, into: KindRow): Promise<Merge> {
  const slug = from.address.slice(0, from.address.indexOf('/'));
  const mine = new Map(into.definition.labels.map((l) => [l.name, l]));
  const types = into.definition.types;
  const labels: Record<string, LabelTo> = {};
  const add: KindLabel[] = [];
  const offers = new Map<string, string[]>();
  for (const l of from.definition.labels) {
    if (l.name === 'type' && types) {
      labels['type'] = { label: 'type', values: {} };
      continue;
    }
    const has = mine.get(l.name);
    if (!has) {
      add.push(optional(l));
      labels[l.name] = { label: l.name, values: {} };
      continue;
    }
    // Text takes any value, and a list takes one of its own; a choice takes the values it offers, however they are written.
    if (has.type === 'text' || (has.type === l.type && has.type !== 'choice')) {
      labels[l.name] = { label: l.name, values: {} };
      continue;
    }
    const held = has.type === 'choice' && (l.type === 'choice' || l.type === 'text') && (has.several || !l.several) ? (l.type === 'choice' ? [...new Set([...(l.choices ?? []), ...(await heldValues(db, from.id, l))])] : await heldValues(db, from.id, l)) : undefined;
    const offered = lower(has.choices);
    const lacks = held?.filter((v) => !offered.has(v.toLowerCase())) ?? [];
    if (held && (l.type === 'choice' || !lacks.length)) {
      labels[l.name] = { label: l.name, values: Object.fromEntries(held.flatMap((v) => (offered.has(v.toLowerCase()) && offered.get(v.toLowerCase()) !== v ? [[v, offered.get(v.toLowerCase())!]] : []))), ...(l.several ? { several: true } : {}) };
      if (lacks.length) offers.set(l.name, lacks);
      continue;
    }
    // The two mean different things by one name, so the tracker's keeps its own.
    if (!(await heldValues(db, from.id, l)).length) continue;
    const name = NAME(slug, l.name);
    labels[l.name] = { label: name, values: {} };
    if (!mine.has(name)) add.push(optional(l, { name, title: `${l.title ?? l.name} (${from.name})` }));
  }
  const gone = new Set((from.definition.types ?? []).map((t) => t.name));
  const missing = types ? (from.definition.types ?? []).filter((t) => !types.some((x) => x.name === t.name)) : [];
  // A type its items hold that neither list names keeps its word as a change.
  const typeLabel = from.definition.labels.find((l) => l.name === 'type');
  const stray = types && typeLabel ? (await heldValues(db, from.id, typeLabel)).filter((v) => !gone.has(v) && !types.some((t) => t.name === v)) : [];
  const counted = await db.query<{ state: string; class: string; n: number }>('select state, class, count(*)::int as n from item_rows where kind_id = $1 group by state, class order by state', [from.id]);
  const base = {
    from,
    into,
    states: counted.map((c) => ({ from: c.state, to: stateIn(into, c.state, c.class).id, items: Number(c.n) })),
    labels,
    gains: [...add.map((l) => l.name), ...[...offers].map(([n, v]) => `${n}: ${v.join(', ')}`), ...missing.map((t) => `type ${t.name}`), ...stray.map((t) => `type ${t}`)],
    rules: (from.definition.rules ?? []).map((r) => r.name),
  };
  if (!base.gains.length) return base;
  const doc = into.document_id ? await maybe<{ yaml: string }>(db, 'select v.yaml from documents d join versions v on v.id = d.head_version_id where d.id = $1', [into.document_id]) : undefined;
  if (!doc) return { ...base, problem: `${into.address} is a list the hub ships, with no file to gain ${base.gains.join(', ')}; give the space a type of its own for it first` };
  const owed = into.definition.labels.filter((l) => l.required && l.name !== 'type').map((l) => l.name);
  const asksOf = (t: RequestType): string[] => [...new Set([...t.asks.map((a) => labels[a]?.label ?? a), ...owed])];
  const there = (a: string): string => (a.startsWith('label:') ? `label:${labels[a.slice(6)]?.label ?? a.slice(6)}` : a);
  const renamed = (t: RequestType): RequestType => ({ ...t, ...(t.approvers ? { approvers: t.approvers.map(there) } : {}), ...(t.replyApprovers ? { replyApprovers: t.replyApprovers.map(there) } : {}) });
  const listed: RequestTypeBlock[] = missing.length + stray.length ? [...types!.map((t) => typeBlock(t, t.asks)), ...missing.map((t) => typeBlock(renamed(t), asksOf(t))), ...stray.map((name) => typeBlock({ name, nature: 'change', asks: [] }, owed))] : [];
  try {
    const text = parseDocument(doc.yaml);
    grow(text, into, add, offers, listed);
    const yaml = text.toString();
    const parsed = parseDocumentText(yaml, 'kind.vantage.yaml').document;
    const over = into.definition.baseId ? await maybe<KindRow>(db, 'select * from item_kinds where id = $1', [into.definition.baseId]) : undefined;
    if (!parsed || !kindOf(parsed, over?.definition)) return { ...base, problem: `${into.address}'s file would no longer read as a type` };
    return { ...base, yaml };
  } catch (err) {
    return { ...base, problem: `${into.address} cannot take what ${from.address} brings: ${(err as Error).message}` };
  }
}

/** Writes into a kind's document the labels, the choices, and the types it gains, keeping the rest of its text. */
function grow(text: YamlDocument, into: KindRow, add: readonly KindLabel[], offers: ReadonlyMap<string, readonly string[]>, types: readonly RequestTypeBlock[]): void {
  const block = text.get('kind');
  if (!isMap(block)) throw new Error('its file has no kind block');
  const own = labelNodes(block);
  if (!isSeq(block.get('labels')) && (add.length || offers.size)) block.set('labels', text.createNode([]));
  for (const l of add) text.addIn(['kind', 'labels'], text.createNode(l, { flow: true }));
  for (const [name, values] of offers) {
    const choices = own.get(name)?.get('choices');
    if (isSeq(choices)) for (const v of values) choices.add(text.createNode(v));
    else {
      // A choice only its base names is named again, with what the base offers and what it gains.
      const l = into.definition.labels.find((x) => x.name === name)!;
      text.addIn(['kind', 'labels'], text.createNode({ ...l, choices: [...(l.choices ?? []), ...values] }, { flow: true }));
    }
  }
  if (!types.length) return;
  const list = block.get('labels');
  // The type label takes its values from the list of types, so a file that lists them names no label for it.
  if (isSeq(list)) list.items = list.items.filter((x) => !(isMap(x) && x.get('name') === 'type'));
  block.set('types', text.createNode(types));
}

/** An item's labels as the kind it joins holds them. */
export function labelsAcross(m: Pick<Merge, 'labels'>, held: Readonly<Record<string, LabelValue>>): { readonly off: string[]; readonly on: Record<string, LabelValue> } {
  const off: string[] = [];
  const on: Record<string, LabelValue> = {};
  for (const [name, value] of Object.entries(held)) {
    const to = m.labels[name];
    if (!to) continue;
    const one = (v: string): string => to.values[v] ?? v;
    const now = typeof value !== 'string' ? value : to.several ? severalOf(value).map(one).join(LIST_SEPARATOR) : one(value);
    if (to.label === name && now === value) continue;
    if (to.label !== name) off.push(name);
    on[to.label] = now;
  }
  return { off, on };
}

/** Rewrites, in a kind's document, the kinds it names: its base, its parts, and what its rules file into. Undefined when it names none that moved. */
export function renameKindRefs(yaml: string, to: (name: string) => string | undefined): string | undefined {
  const text = parseDocument(yaml);
  const block = text.get('kind');
  if (!isMap(block)) return undefined;
  let changed = false;
  const swap = (node: YAMLMap, key: string): void => {
    const was = node.get(key);
    const now = typeof was === 'string' ? to(was) : undefined;
    if (now === undefined || now === was) return;
    node.set(key, now);
    changed = true;
  };
  swap(block, 'base');
  const parts = block.get('parts');
  if (isSeq(parts)) {
    const names = (parts.toJSON() as unknown[]).map(String);
    const next = [...new Set(names.map((n) => to(n) ?? n))];
    if (next.join() !== names.join()) {
      block.set('parts', text.createNode(next, { flow: true }));
      changed = true;
    }
  }
  const rules = block.get('rules', true);
  if (rules)
    visit(rules as never, {
      Pair(_, pair) {
        if ((pair.key as { value?: unknown } | null)?.value === 'file' && isMap(pair.value)) swap(pair.value, 'kind');
      },
    });
  return changed ? text.toString() : undefined;
}
