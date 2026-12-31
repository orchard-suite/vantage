/**
 * Every place a document's YAML names a box, in one list: relations, what a
 * view shows and arranges, story steps, notes, highlights, sequence and
 * flow steps, timelines, walkthroughs, pins, and evidence. An edit that
 * renames or removes a box goes through this list, so no reference is left
 * behind. A new field that names a box is added here.
 */
import { isMap, isScalar, isSeq, YAMLSeq, type Document, type Pair, type YAMLMap } from 'yaml';
import { slug } from '@vantage/model';
import { badRequest } from '../http.ts';

/** What naming the box does there, for telling a person what removing it changes. */
export type RefRole = 'link' | 'via' | 'shown' | 'layout' | 'step' | 'note' | 'highlight' | 'message' | 'tie' | 'evidence';

export interface NodeRef {
  /** The reference as written: an id, or a name whose slug finds the box. */
  readonly text: string;
  readonly role: RefRole;
  /** The view it is in; none for the model's own relations and evidence. */
  readonly view?: string;
  set(to: string): void;
  /** Takes the reference out, with whatever means nothing without it: the relation, the step, the note. */
  drop(): void;
}

export function scalar(v: unknown): string | undefined {
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (v && typeof v === 'object' && 'value' in v) return scalar((v as { value: unknown }).value);
  return undefined;
}

export function findView(doc: Document, id: string): YAMLMap {
  const views = doc.get('views');
  if (!isSeq(views)) throw badRequest('document has no views');
  const hit = views.items.find((v) => isMap(v) && scalar(v.get('id', true)) === id);
  if (!hit || !isMap(hit)) throw badRequest(`view ${id} not found`);
  return hit;
}

/** The sequence under `key`, created when missing. */
export function sequence(doc: Document, map: YAMLMap, key: string): YAMLSeq {
  const existing = map.get(key);
  if (isSeq(existing)) return existing;
  const seq = doc.createNode([]) as YAMLSeq;
  map.set(key, seq);
  return seq;
}

export interface PlacedNode {
  readonly id: string;
  readonly map: YAMLMap;
  /** The list it sits in, and the box that holds the list; none for a top level box. */
  readonly list: YAMLSeq;
  readonly parent: YAMLMap | undefined;
}

/** Every box the document declares, a parent before its children, as the model reads them. */
export function nodesOf(doc: Document): PlacedNode[] {
  const out: PlacedNode[] = [];
  const walk = (list: unknown, parent: YAMLMap | undefined): void => {
    if (!isSeq(list)) return;
    for (const map of list.items) {
      if (!isMap(map)) continue;
      out.push({ id: scalar(map.get('id', true)) ?? slug(scalar(map.get('name', true)) ?? ''), map, list, parent });
      walk(map.get('children'), map);
    }
  };
  walk(doc.get('nodes'), undefined);
  return out;
}

export function findNode(doc: Document, id: string): PlacedNode {
  const hit = nodesOf(doc).find((n) => n.id === id);
  if (!hit) throw badRequest(`node ${id} not found in this document`);
  return hit;
}

/** Finds the box a reference names, as the model does: by its id, else by the slug of its name. `foreign` holds the ids imports bring. */
export function finder(doc: Document, foreign: ReadonlySet<string>): (text: string) => string | undefined {
  const ids = new Set<string>();
  const names = new Map<string, string>();
  for (const n of nodesOf(doc)) {
    ids.add(n.id);
    names.set(slug(scalar(n.map.get('name', true)) ?? ''), n.id);
  }
  return (text) => {
    if (ids.has(text) || foreign.has(text)) return text;
    const s = slug(text);
    return names.get(s) ?? (ids.has(s) ? s : undefined);
  };
}

type Where = Pick<NodeRef, 'role' | 'view'>;

const maps = (list: unknown): YAMLMap[] => (isSeq(list) ? list.items.filter((i): i is YAMLMap => isMap(i)) : []);

function takeOut(list: YAMLSeq, item: unknown, emptied: () => void): void {
  const i = list.items.indexOf(item);
  if (i >= 0) list.items.splice(i, 1);
  if (!list.items.length) emptied();
}

/** Drops an item of the list at `key`, and the key with its last item. */
const dropFrom = (map: YAMLMap, key: string, item: unknown, emptied: () => void = () => map.delete(key)): void => {
  const list = map.get(key);
  if (isSeq(list)) takeOut(list, item, emptied);
};

export function refsOf(doc: Document): NodeRef[] {
  const out: NodeRef[] = [];

  /** One reference held by a key; `drop` says what goes with it. */
  const one = (map: YAMLMap, key: string, at: Where, drop: () => void = () => map.delete(key)): void => {
    const node = map.get(key, true);
    const text = scalar(node);
    if (text === undefined) return;
    out.push({ ...at, text, set: (to) => (isScalar(node) ? void (node.value = to) : map.set(key, to)), drop });
  };
  /** Each reference of a list; `emptied` runs when the last one goes. */
  const many = (list: unknown, at: Where, emptied: () => void): void => {
    if (!isSeq(list)) return;
    for (const item of [...list.items]) {
      const text = scalar(item);
      if (text === undefined) continue;
      out.push({ ...at, text, set: (to) => (isScalar(item) ? void (item.value = to) : (list.items[list.items.indexOf(item)] = to)), drop: () => takeOut(list, item, emptied) });
    }
  };
  /** A field that takes one id or a list of them. */
  const ids = (map: YAMLMap, key: string, at: Where, emptied: () => void = () => map.delete(key)): void => {
    if (isSeq(map.get(key))) many(map.get(key), at, emptied);
    else one(map, key, at, emptied);
  };
  const relations = (host: YAMLMap, view?: string): void => {
    for (const r of maps(host.get('relations'))) {
      const gone = (): void => dropFrom(host, 'relations', r);
      const at = view === undefined ? {} : { view };
      ids(r, 'from', { ...at, role: 'link' }, gone);
      ids(r, 'to', { ...at, role: 'link' }, gone);
      ids(r, 'via', { ...at, role: 'via' });
    }
  };
  /** The key of a map that is a reference, such as a pin's box. */
  const keyed = (map: YAMLMap, at: Where, emptied: () => void, part?: 0 | 1): void => {
    for (const pair of [...map.items] as Pair[]) {
      const written = scalar(pair.key);
      const ends = written?.split('>');
      const text = part === undefined ? written : ends?.[part];
      if (text === undefined || (part !== undefined && ends?.length !== 2)) continue;
      out.push({
        ...at,
        text,
        set: (to) => {
          const now = scalar(pair.key)?.split('>') ?? [];
          if (part !== undefined) now[part] = to;
          pair.key = doc.createNode(part === undefined ? to : now.join('>'));
        },
        drop: () => {
          const i = map.items.indexOf(pair as (typeof map.items)[number]);
          if (i >= 0) map.items.splice(i, 1);
          if (!map.items.length) emptied();
        },
      });
    }
  };
  const messages = (host: YAMLMap, key: string, view: string, emptied: () => void): void => {
    const at = { view, role: 'message' } as const;
    for (const s of maps(host.get(key))) {
      // A message that goes leaves the messages under it in its place; a fragment left empty goes too.
      const gone = (): void => {
        const list = host.get(key);
        const i = isSeq(list) ? list.items.indexOf(s) : -1;
        if (!isSeq(list) || i < 0) return;
        const under = s.get('steps');
        list.items.splice(i, 1, ...(isSeq(under) ? under.items : []));
        if (!list.items.length) emptied();
      };
      one(s, 'from', at, gone);
      one(s, 'to', at, gone);
      ids(s, 'over', at, gone);
      one(s, 'destroy', at);
      messages(s, 'steps', view, () => (s.has('from') || s.has('else') ? void s.delete('steps') : gone()));
      messages(s, 'else', view, () => void s.delete('else'));
    }
  };

  const root = doc.contents;
  if (!isMap(root)) return out;
  relations(root);
  for (const e of maps(root.get('evidence'))) one(e, 'to', { role: 'evidence' }, () => dropFrom(root, 'evidence', e));
  for (const v of maps(root.get('views'))) {
    const view = scalar(v.get('id', true)) ?? '';
    const at = (role: RefRole): Where => ({ view, role });
    const kind = scalar(v.get('kind', true)) ?? 'relation';
    const steps = maps(v.get('steps'));
    if (kind === 'relation') {
      relations(v, view);
      const inc = v.get('include');
      if (isMap(inc)) {
        for (const key of ['nodes', 'subtree']) ids(inc, key, at('shown'), () => (inc.delete(key), inc.items.length ? undefined : v.delete('include')));
      }
      for (const key of ['expand', 'collapse', 'hide']) ids(v, key, at('layout'));
      const moved = v.get('reparent');
      if (isMap(moved)) {
        keyed(moved, at('layout'), () => v.delete('reparent'));
        for (const pair of [...moved.items]) {
          const key = scalar(pair.key);
          if (key !== undefined && scalar(pair.value) !== 'root') one(moved, key, at('layout'), () => (moved.delete(key), moved.items.length ? undefined : v.delete('reparent')));
        }
      }
      for (const a of maps(v.get('arrange'))) {
        if (scalar(a.get('node', true)) !== 'root') one(a, 'node', at('layout'), () => dropFrom(v, 'arrange', a));
        ids(a, 'order', at('layout'));
        one(a, 'center', at('layout'));
        const tiers = a.get('layers');
        if (isSeq(tiers)) for (const tier of [...tiers.items]) many(tier, at('layout'), () => takeOut(tiers, tier, () => a.delete('layers')));
      }
      for (const p of maps(v.get('paths'))) {
        for (const s of maps(p.get('steps'))) {
          const gone = (): void => dropFrom(p, 'steps', s, () => dropFrom(v, 'paths', p));
          one(s, 'from', at('step'), gone);
          one(s, 'to', at('step'), gone);
        }
      }
      for (const a of maps(v.get('annotations'))) one(a, 'at', at('note'), () => dropFrom(v, 'annotations', a));
      for (const x of maps(v.get('highlights'))) many(x.get('nodes'), at('highlight'), () => dropFrom(v, 'highlights', x));
      const pins = v.get('pins');
      if (isMap(pins)) {
        const emptied = (key: string) => (): void => {
          pins.delete(key);
          if (!pins.items.length) v.delete('pins');
        };
        const boxes = pins.get('nodes'), lines = pins.get('edges');
        if (isMap(boxes)) keyed(boxes, at('layout'), emptied('nodes'));
        if (isMap(lines)) for (const end of [0, 1] as const) keyed(lines, at('layout'), emptied('edges'), end);
      }
    } else if (kind === 'sequence') {
      ids(v, 'participants', at('message'));
      messages(v, 'steps', view, () => {
        throw badRequest(`the sequence ${scalar(v.get('title', true)) ?? view} would have no messages left; take that view out first`);
      });
    } else if (kind === 'flow') for (const s of steps) one(s, 'node', at('tie'));
    else if (kind === 'timeline') for (const s of maps(v.get('items'))) one(s, 'node', at('tie'));
    else if (kind === 'walkthrough') {
      for (const s of steps) {
        one(s, 'focus', at('step'));
        ids(s, 'highlight', at('step'));
      }
    }
  }
  return out;
}
