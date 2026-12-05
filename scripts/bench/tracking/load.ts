/**
 * Writes a copy into a bench hub as many times as the scale asks, through
 * the hub's own API, so every item reaches its state by the moves its
 * lifecycle allows and every write is an event the fold explains. Each
 * replica is the whole copy again: its items under new keys of the same
 * kinds, its links pointing inside the replica. An item's events are
 * brought up to the source's count with a watch and an unwatch, which
 * leave the item as it was.
 */
import type { Copy, KindDefinition, Move, SourceItem } from './copy.ts';

export interface Loaded {
  /** Each replica's keys, by the source's key. */
  readonly keys: readonly ReadonlyMap<string, string>[];
  readonly items: number;
  readonly events: number;
  readonly refused: readonly string[];
  readonly seconds: number;
}

/** A person's door into the bench hub: the hub signs them in from the proxy's headers. */
export class Person {
  constructor(
    readonly hub: string,
    readonly email: string,
    /** Sets this door's idempotency keys apart from another door of the same person's. */
    private readonly keys = email,
  ) {}
  private seq = 0;

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.hub}/api/v1${path}`, {
      method,
      headers: {
        'x-forwarded-user': this.email,
        'x-forwarded-email': this.email,
        origin: this.hub,
        'content-type': 'application/json',
        'idempotency-key': `bench-${this.keys}-${++this.seq}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${this.email} ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : {}) as T;
  }

  /** Sends a file's bytes as the request body, the way an item's file door takes it. */
  async upload(path: string, bytes: Uint8Array<ArrayBuffer>, contentType: string, key: string): Promise<void> {
    const res = await fetch(`${this.hub}/api/v1${path}`, {
      method: 'POST',
      headers: { 'x-forwarded-user': this.email, 'x-forwarded-email': this.email, origin: this.hub, 'content-type': contentType, 'idempotency-key': key },
      body: bytes,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 200)}`);
  }

  /** Sends writes a hundred at a time; answers each one's result in order. */
  async batch(actions: readonly Record<string, unknown>[]): Promise<{ status: string; key?: string; line: string }[]> {
    const out: { status: string; key?: string; line: string }[] = [];
    for (let i = 0; i < actions.length; i += 100) {
      const chunk = actions.slice(i, i + 100).map((a) => ({ ...a, key: `bench-${this.keys}-${++this.seq}` }));
      out.push(...(await this.call<{ results: { status: string; key?: string; line: string }[] }>('POST', '/items/batch', { actions: chunk })).results);
    }
    return out;
  }
}

/** The kinds file a copied kind loads as, written as JSON (which is YAML): its block, and its lifecycle as a view of its own unless it takes its base's. */
export function kindYaml(def: KindDefinition, own: boolean): string {
  const { prefix, name, base, labels, parts } = def;
  const kind: Record<string, unknown> = { prefix, name, ...(base ? { base } : {}), ...(labels?.length ? { labels } : {}), ...(parts?.length ? { parts } : {}) };
  const views: unknown[] = [];
  if (own) {
    kind['lifecycle'] = 'lifecycle';
    views.push({ id: 'lifecycle', kind: 'lifecycle', title: `How ${name} moves`, direction: 'down', states: def.states, moves: def.moves });
  }
  return JSON.stringify({ vantage: 1, title: name, kind, views }, null, 1);
}

/** The moves from the first state to the one an item holds, by hand: a proof move is the hub's, never sent. */
export function pathTo(def: KindDefinition, to: string): Move[] | undefined {
  const start = def.states[0]!.id;
  const by = new Map<string, Move[]>([[start, []]]);
  const queue = [start];
  while (queue.length) {
    const at = queue.shift()!;
    if (at === to) return by.get(at)!;
    for (const m of def.moves) {
      if (m.from !== at || by.has(m.to) || m.who.every((w) => w === 'proof') || m.approval) continue;
      by.set(m.to, [...by.get(at)!, m]);
      queue.push(m.to);
    }
  }
  return undefined;
}

export async function loadCopy(hub: string, copy: Copy, scale: number, log: (line: string) => void): Promise<Loaded> {
  const started = performance.now();
  const people = new Map(copy.people.map((e) => [e, new Person(hub, e)]));
  const lead = people.get(copy.people[0]!) ?? new Person(hub, 'person-1@example.com');
  // The first to sign in is the organization's admin.
  const ids = new Map<string, string>([[lead.email, (await lead.call<{ userId: string }>('GET', '/me')).userId]]);
  for (const p of people.values()) if (p !== lead) ids.set(p.email, (await p.call<{ userId: string }>('GET', '/me')).userId);
  for (const ws of copy.workspaces) {
    await lead.call('POST', '/workspaces', { name: ws.slug, slug: ws.slug });
    for (const [email, id] of ids) if (email !== lead.email) await lead.call('POST', `/workspaces/${ws.slug}/grants`, { role: 'author', subjectKind: 'user', subjectId: id });
  }
  // The tracker the copy's tickets live in: a connector of the first workspace.
  const tracker = copy.workspaces[0]!.slug;
  await lead.call('POST', `/workspaces/${tracker}/connectors`, { name: 'tracker', slug: 'tracker', connector: 'push', clientId: 'bench-tracker' });
  const workspaces = Object.fromEntries(copy.workspaces.flatMap((w) => (w.scope ? [[w.slug, w.scope]] : [])));
  await lead.call('PUT', '/scopes', { source: 'hub', scopes: copy.scopes.map((s) => ({ id: s.id, name: s.name, kind: s.kind, ...(s.parent ? { parent: s.parent } : {}), ...(s.steward && ids.has(s.steward) ? { steward: s.steward } : {}) })), workspaces });
  // A kind loads after the kind it builds on.
  const loaded = new Set<string>();
  const pending = [...copy.kinds];
  while (pending.length) {
    const i = pending.findIndex((k) => !k.definition.base || !copy.kinds.some((o) => o.prefix === k.definition.base) || loaded.has(k.definition.base));
    const [k] = pending.splice(i < 0 ? 0 : i, 1);
    // The source answers the lifecycle a kind ends with; a kind whose base refuses it as its own takes the base's.
    await lead.call('PUT', `/kinds/${k!.prefix}`, { yaml: kindYaml(k!.definition, true), workspace: k!.workspace }).catch((err: Error) => {
      log(`load: kind ${k!.prefix} takes its base's lifecycle (${err.message.slice(0, 160)})`);
      return lead.call('PUT', `/kinds/${k!.prefix}`, { yaml: kindYaml(k!.definition, false), workspace: k!.workspace });
    });
    loaded.add(k!.prefix);
  }
  const defs = new Map(copy.kinds.map((k) => [k.prefix, k.definition]));
  log(`load: ${people.size} people, ${copy.workspaces.length} workspaces, ${copy.scopes.length} scopes, ${copy.kinds.length} kinds`);

  const refused: string[] = [];
  const keep = (results: { status: string; line: string }[], sent?: readonly Record<string, unknown>[]): void => {
    results.forEach((r, i) => {
      if (r.status === 'refused' && refused.length < 50) refused.push(`${String(sent?.[i]?.['verb'] ?? '')} ${r.line}`.trim());
    });
  };
  const keys: Map<string, string>[] = [];
  const as = (email: string | null): Person => (email && people.get(email)) || lead;
  for (let r = 0; r < scale; r++) {
    const map = new Map<string, string>();
    keys.push(map);
    // Made in the source's order, each by its asker.
    for (const item of copy.items) {
      const [res] = await as(item.asker).batch([{ verb: 'put', kind: item.kind, title: item.title, labels: item.labels, ...(item.body ? { body: item.body } : {}), ...(item.owner ? { owner: item.owner } : {}), ...(item.scope ? { scope: item.scope } : {}) }]);
      if (res?.key) map.set(item.key, res.key);
      else keep([res!]);
    }
    const key = (k: string): string | undefined => map.get(k);
    const links: Record<string, unknown>[] = [];
    for (const i of copy.items) {
      const from = key(i.key);
      if (!from) continue;
      for (const l of i.links) {
        // A ticket is named again per replica, so no two replicas came from one ticket.
        if (l.target.startsWith('ticket:')) links.push({ verb: 'link', item: from, rel: l.rel, target: `ticket:${tracker}/${l.target.slice('ticket:'.length)}-${r + 1}` });
        else if (key(l.target)) links.push({ verb: 'link', item: from, rel: l.rel, target: key(l.target)! });
      }
    }
    keep(await lead.batch(links), links);
    for (const item of copy.items) await place(item, key(item.key), defs.get(item.kind)!, lead, as, keep);
    log(`load: replica ${r + 1} of ${scale}, ${map.size} items`);
  }
  // Each item's events, up to the source's count.
  let events = 0;
  for (const map of keys) {
    for (const item of copy.items) {
      const k = map.get(item.key);
      if (!k) continue;
      const card = (await lead.call<{ card: { counts: { events: number } } }>('GET', `/items/${k}`)).card;
      const short = Math.max(0, item.events - card.counts.events);
      const pairs = Math.floor(short / 2);
      const pad: Record<string, unknown>[] = [];
      for (let i = 0; i < pairs; i++) pad.push({ verb: 'hold', item: k, watch: true }, { verb: 'release', item: k, watch: true });
      keep(await lead.batch(pad));
      events += card.counts.events + pairs * 2;
    }
  }
  const items = keys.reduce((n, m) => n + m.size, 0);
  return { keys, items, events, refused, seconds: (performance.now() - started) / 1000 };
}

/** Brings one item to its source's state, holders, delegation, and notes. */
async function place(item: SourceItem, key: string | undefined, def: KindDefinition, lead: Person, as: (email: string | null) => Person, keep: (r: { status: string; line: string }[], sent?: readonly Record<string, unknown>[]) => void): Promise<void> {
  if (!key) return;
  const actions: Record<string, unknown>[] = [];
  const path = def.root === 'roadmap-item' || def.base === 'roadmap-item' ? [] : (pathTo(def, item.state) ?? []);
  let holding = false;
  for (const m of path) {
    if (m.who.includes('holder') && !m.who.includes('author') && !holding) {
      actions.push({ verb: 'hold', item: key, person: 'me' });
      holding = true;
    }
    actions.push({ verb: 'move', item: key, to: m.to, ...(m.needs?.includes('note') ? { note: `Moved to ${m.to} as the source holds it.` } : {}) });
  }
  if (holding && !item.holders.includes(lead.email)) actions.push({ verb: 'release', item: key, person: 'me' });
  for (const h of item.holders) if (h !== lead.email || !holding) actions.push({ verb: 'hold', item: key, person: h });
  for (const text of [...item.notes].reverse()) actions.push({ verb: 'note', item: key, text: text.slice(0, 4000) || 'A note.' });
  keep(await lead.batch(actions), actions);
  if (item.delegated) keep(await as(item.owner).batch([{ verb: 'put', item: key, delegate: true }]));
}
