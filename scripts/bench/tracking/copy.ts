/**
 * The copy a tracking bench runs on (VAN-0001): the tracked work of some
 * workspaces of a real hub, read through its own API as the person whose
 * token it is, and held in memory only. It keeps the shape the hub works
 * on (kinds and their lifecycles, items with their states, labels,
 * bodies, owners, holders, delegations, scopes, links, and how many
 * events each holds) and drops every name: people become
 * person-N@example.com, workspaces ws-N, kinds KA, KB, scopes scope-N, and
 * a link to a ticket names a made-up one in a made-up tracker. Titles, bodies, and label values
 * ride along unchanged, so search and the card's size stay real; they never
 * leave the run.
 */

export interface SourceKind {
  /** The made-up prefix the copy uses. */
  readonly prefix: string;
  readonly source: string;
  readonly workspace: string;
  /** The kind's definition as the source hub answers it, with its prefix and base made up. */
  readonly definition: KindDefinition;
}

export interface KindDefinition {
  readonly prefix: string;
  readonly name: string;
  readonly base?: string;
  readonly root?: string;
  readonly labels?: readonly Record<string, unknown>[];
  readonly parts?: readonly string[];
  readonly states: readonly { readonly id: string; readonly text: string; readonly class: string; readonly waits?: boolean; readonly description?: string }[];
  readonly moves: readonly Move[];
  readonly roles?: Readonly<Record<string, unknown>>;
}

export interface Move {
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly who: readonly string[];
  readonly needs?: readonly string[];
  readonly approval?: boolean;
  readonly independent?: boolean;
}

export interface SourceItem {
  readonly key: string;
  readonly kind: string;
  readonly workspace: string;
  readonly title: string;
  readonly state: string;
  readonly labels: Readonly<Record<string, string | number>>;
  readonly body: string | null;
  readonly asker: string | null;
  readonly owner: string | null;
  readonly holders: readonly string[];
  readonly delegated: boolean;
  readonly scope: string | null;
  readonly links: readonly { readonly rel: string; readonly target: string }[];
  readonly events: number;
  /** The text of each note, newest first, with who wrote it left out. */
  readonly notes: readonly string[];
  /** Commits the source read as proof; the copy carries none, so a count only. */
  readonly commits: number;
}

export interface SourceScope {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly parent?: string;
  readonly steward?: string;
}

export interface Copy {
  readonly workspaces: readonly { readonly slug: string; readonly scope: string | null }[];
  readonly scopes: readonly SourceScope[];
  readonly people: readonly string[];
  readonly kinds: readonly SourceKind[];
  readonly items: readonly SourceItem[];
  /** Links the copy drops: to a record, a box, or a view the copy does not carry. */
  readonly dropped: Readonly<Record<string, number>>;
}

interface Card {
  readonly key: string;
  readonly kind: string;
  readonly title: string;
  readonly state: string;
  readonly asker: string | null;
  readonly owner: string | null;
  readonly scope: string | null;
  readonly holders: string[];
  readonly labels: Record<string, string | number>;
  readonly counts: { notes: number; events: number; links: number };
}

const ITEM_RELS = new Set(['part-of', 'waits-on', 'relates', 'duplicates', 'toward']);

/** Reads the copy from a hub: `base` is its address, `token` a personal token of someone who may read every workspace named. */
export async function readCopy(base: string, token: string, slugs: readonly string[], log: (line: string) => void): Promise<Copy> {
  const api = `${base.replace(/\/$/, '')}/api/v1`;
  const get = async <T>(path: string): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${api}${path}`, { headers: { authorization: `Bearer ${token}` } });
      if (res.ok) return (await res.json()) as T;
      if (attempt >= 4 || res.status < 500) throw new Error(`source GET ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  };
  let rpc = 0;
  const mcp = async (name: string, args: unknown): Promise<string> => {
    const res = await fetch(`${base.replace(/\/$/, '')}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } }) });
    const text = await res.text();
    const json = text.trimStart().startsWith('{') ? text : (text.split('\n').find((l) => l.startsWith('data:')) ?? '').slice(5);
    const r = JSON.parse(json) as { result?: { content: { type: string; text?: string }[] }; error?: { message: string } };
    if (!r.result) throw new Error(`source ${name}: ${r.error?.message ?? text.slice(0, 200)}`);
    return r.result.content.map((c) => c.text ?? '').join('\n');
  };

  const names = new Names();
  const tree = await get<{ scopes: { id: string; name: string; kind: string; parent?: string; steward?: string }[]; workspaces?: Record<string, string> }>('/scopes');
  const workspaces = slugs.map((slug) => ({ slug: names.of('ws', slug), source: slug, scope: tree.workspaces?.[slug] ?? null }));

  const rows: { key: string; workspace: string }[] = [];
  // Every kind the caller can see with items in the named workspaces, and the kinds they build on.
  const byKind = (await get<{ counts: Record<string, number> }>('/items?count=kind')).counts;
  for (const kind of Object.keys(byKind)) {
    for (let offset = 0; ; offset += 200) {
      const page = await get<{ rows: { key: string; workspace: string }[]; total: number }>(`/items?kind=${kind}&limit=200&offset=${offset}&fields=key,workspace`);
      rows.push(...page.rows.filter((r) => slugs.includes(r.workspace)));
      if (offset + 200 >= page.total) break;
    }
  }
  const delegated = new Set<string>();
  for (let offset = 0; ; offset += 200) {
    const page = await get<{ rows: { key: string }[]; total: number }>(`/items?delegated=true&limit=200&offset=${offset}&fields=key`);
    for (const r of page.rows) delegated.add(r.key);
    if (offset + 200 >= page.total) break;
  }
  log(`source: ${rows.length} items in ${workspaces.length} workspaces`);

  const kindSources = new Map<string, string>();
  const want = [...new Set(rows.map((r) => r.key.slice(0, r.key.lastIndexOf('-'))))];
  const definitions = new Map<string, KindDefinition>();
  while (want.length) {
    const prefix = want.shift()!;
    if (definitions.has(prefix)) continue;
    const def = (await get<{ kind: KindDefinition }>(`/kinds/${prefix}`)).kind;
    definitions.set(prefix, def);
    if (def.base && def.base.toUpperCase() === def.base && !definitions.has(def.base)) want.push(def.base);
  }
  for (const r of rows) kindSources.set(r.key.slice(0, r.key.lastIndexOf('-')), r.workspace);

  const cards: (Card & { body: string | null; workspace: string })[] = [];
  for (const r of rows) {
    const got = await get<{ card: Card; body?: string }>(`/items/${encodeURIComponent(r.key)}`);
    cards.push({ ...got.card, body: got.body ?? null, workspace: r.workspace });
    if (cards.length % 100 === 0) log(`source: read ${cards.length} of ${rows.length} items`);
  }
  const links = new Map<string, { rel: string; target: string }[]>();
  const commits = new Map<string, number>();
  for (let i = 0; i < cards.length; i += 20) {
    const batch = cards.slice(i, i + 20).filter((c) => c.counts.links > 0);
    if (!batch.length) continue;
    const text = await mcp('vantage_read', { addresses: batch.map((c) => `${c.key}#links`) });
    let at = '';
    for (const line of text.split('\n')) {
      const head = /^=== (\S+)#links ===$/.exec(line);
      if (head) {
        at = head[1]!;
        links.set(at, []);
        continue;
      }
      const m = /^([a-z-]+): (\S+)/.exec(line);
      if (!m || !at) continue;
      if (m[1] === 'proof') commits.set(at, (commits.get(at) ?? 0) + 1);
      else links.get(at)!.push({ rel: m[1]!, target: m[2]! });
    }
  }

  const noteTexts = new Map<string, string[]>();
  for (const c of cards) {
    if (!c.counts.notes) continue;
    const got = await get<{ lines: string[] }>(`/items/${encodeURIComponent(c.key)}/notes?limit=100`);
    noteTexts.set(c.key, got.lines.map((l) => l.replace(/^### [^\n]*\n\n/, '')));
  }

  // Letters only, as a hub's prefixes are: KA, KB, and on.
  const prefixOf = (source: string): string => `K${String.fromCharCode(64 + Number(names.of('', `kind:${source}`)))}`;
  const kinds: SourceKind[] = [...definitions].map(([source, def]) => ({
    prefix: prefixOf(source),
    source,
    workspace: names.of('ws', kindSources.get(source) ?? slugs[0]!),
    definition: { ...def, prefix: prefixOf(source), name: `Kind ${prefixOf(source)}`, ...(def.base && definitions.has(def.base) ? { base: prefixOf(def.base) } : {}), ...(def.parts ? { parts: def.parts.filter((p) => definitions.has(p)).map(prefixOf) } : {}) },
  }));
  const person = (email: string | null): string | null => (email ? `${names.of('person-', email.toLowerCase())}@example.com` : null);
  const known = new Set(cards.map((c) => c.key));
  const dropped: Record<string, number> = {};
  const items: SourceItem[] = cards.map((c) => ({
    key: c.key,
    kind: prefixOf(c.kind),
    workspace: names.of('ws', c.workspace),
    title: c.title,
    state: c.state,
    labels: c.labels,
    body: c.body,
    asker: person(c.asker),
    owner: person(c.owner),
    holders: c.holders.map((h) => person(h)!),
    delegated: delegated.has(c.key),
    scope: c.scope ? names.of('scope-', c.scope) : null,
    links: (links.get(c.key) ?? []).flatMap((l) => {
      if (ITEM_RELS.has(l.rel) && known.has(l.target)) return [l];
      if (l.target.startsWith('ticket:')) return [{ rel: l.rel, target: `ticket:tracker#${names.of('T-', l.target.slice(l.target.indexOf('#') + 1))}` }];
      dropped[l.rel] = (dropped[l.rel] ?? 0) + 1;
      return [];
    }),
    events: c.counts.events,
    notes: noteTexts.get(c.key) ?? [],
    commits: commits.get(c.key) ?? 0,
  }));
  const scopes: SourceScope[] = tree.scopes.map((s) => ({ id: names.of('scope-', s.id), name: `Scope ${names.of('', s.id)}`, kind: s.kind, ...(s.parent ? { parent: names.of('scope-', s.parent) } : {}), ...(s.steward ? { steward: person(s.steward)! } : {}) }));
  const people = [...new Set(items.flatMap((i) => [i.asker, i.owner, ...i.holders]).concat(scopes.map((s) => s.steward ?? null)).filter((p): p is string => p !== null))].sort((a, b) => Number(a.slice(7, a.indexOf('@'))) - Number(b.slice(7, b.indexOf('@'))));
  return { workspaces: workspaces.map((w) => ({ slug: w.slug, scope: w.scope ? names.of('scope-', w.scope) : null })), scopes, people, kinds, items, dropped };
}

/** Made-up names, the same for the same thing: the first one seen is 1. */
class Names {
  private readonly seen = new Map<string, Map<string, string>>();
  of(prefix: string, real: string): string {
    const space = this.seen.get(prefix) ?? this.seen.set(prefix, new Map()).get(prefix)!;
    return space.get(real) ?? space.set(real, `${prefix}${space.size + 1}`).get(real)!;
  }
}
