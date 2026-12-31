/**
 * A Toolshed for tests: a small shed, answered the way the real one
 * answers its people's, its builders', and its entries' reads. It works
 * out what someone is handed from what each entry sits under, so a test
 * says a shed once and reads tools and layers from the same entries.
 */
import type { ShedBuilder } from './handed.ts';

export interface FakeEntry {
  readonly name: string;
  /** The entry it sits under; none is the organization. */
  readonly under?: string;
  /** The unit of the org chart it stands for; its own name when left out. */
  readonly unit?: string;
  readonly tools?: readonly string[];
  readonly layer?: string;
  readonly persona?: string;
  readonly builders?: readonly { readonly name: string; readonly template: string; readonly persona?: string }[];
  /** Who holds it, by address. */
  readonly people?: readonly string[];
}

export interface FakeShed {
  /** What a test's hub is made with to read it. */
  readonly hub: { readonly env: { readonly TOOLSHED_URL: string; readonly TOOLSHED_TOKEN: string }; readonly fetch: typeof fetch };
  /** The tools someone holds, by the same read their layers come from. */
  tools(who: { readonly person: string } | { readonly builder: string }): Promise<string[]>;
  /** Stands in for an hour Toolshed cannot answer. */
  away(yes: boolean): void;
  stop(): void;
}

/** What a Toolshed with this shed answers at a path. */
export function shedAnswers(entries: readonly FakeEntry[]): (path: string) => Response {
  const all = new Map(entries.map((e) => [e.name, e]));
  const above = (e: FakeEntry): FakeEntry[] => (e.under ? [...above(all.get(e.under)!), all.get(e.under)!] : []);
  const hand = (held: readonly FakeEntry[]) => {
    const from = new Map<string, { readonly e: FakeEntry; readonly through?: string }>();
    // Broadest first: by how many entries it sits under, then as the shed lists them.
    for (const e of held) for (const up of [...above(e), e]) if (!from.has(up.name) || up === e) from.set(up.name, { e: up, ...(up === e ? {} : { through: e.name }) });
    const order = entries.map((e) => e.name);
    const line = [...from.values()].sort((a, b) => above(a.e).length - above(b.e).length || order.indexOf(a.e.name) - order.indexOf(b.e.name));
    const persona = [...line].reverse().find((x) => x.e.persona)?.e.persona;
    const tools = (e: FakeEntry) => (e.tools ?? []).map((name) => ({ name, kind: 'cli' }));
    return {
      packs: line.map(({ e, through }) => ({ pack: e.name, ring: 'everyone', tools: tools(e), shelf: [], ...(through ? { through } : {}) })),
      entries: line.map(({ e, through }) => ({ pack: e.name, ring: 'everyone', ...(through ? { through } : {}), ...(e.under ? { above: e.under } : {}), ...(e.layer ? { layer: e.layer } : {}), ...(e.persona ? { persona: e.persona } : {}) })),
      layers: entries.some((e) => e.layer) ? line.flatMap(({ e }) => (e.layer ? [e.layer] : [])) : null,
      ...(persona ? { persona } : {}),
    };
  };
  /** The nearest persona named, its own or an entry's above it. */
  const near = (e: FakeEntry): { readonly persona?: string } => {
    const persona = [...above(e), e].reverse().find((x) => x.persona)?.persona;
    return persona ? { persona } : {};
  };
  return (path) => {
    const [, , what, name, packs] = path.split('/').map(decodeURIComponent);
    if (what === 'people' && packs === 'packs') return Response.json({ person: name, ...hand(entries.filter((e) => e.people?.includes(name!))) });
    if (what === 'builders' && packs === 'packs') {
      const at = entries.find((e) => e.builders?.some((b) => b.name === name));
      if (!at) return new Response('no such builder', { status: 404 });
      const b = at.builders!.find((x) => x.name === name)!;
      const has = hand([at]);
      const persona = b.persona ?? has.persona;
      return Response.json({ ...has, ...(persona ? { persona } : {}), builder: { ...b, entry: at.name } });
    }
    if (what === 'entries') return Response.json({ layered: entries.some((e) => e.layer), entries: entries.map((e) => ({ name: e.name, unit: e.unit ?? e.name, above: above(e).map((x) => x.name), ...(e.layer ? { layer: e.layer } : {}), ...near(e), builders: (e.builders ?? []).map((b): ShedBuilder => ({ ...near(e), ...b })) })) });
    return new Response('not found', { status: 404 });
  };
}

export function fakeShed(entries: readonly FakeEntry[]): FakeShed {
  const said = shedAnswers(entries);
  let gone = false;
  const answer = (path: string): Response => (gone ? new Response('away', { status: 503 }) : said(path));
  const server = Bun.serve({ port: 0, fetch: (req) => answer(new URL(req.url).pathname) });
  return {
    hub: { env: { TOOLSHED_URL: `http://localhost:${server.port}`, TOOLSHED_TOKEN: 'shed-token' }, fetch },
    tools: async (who) => {
      const at = 'person' in who ? `people/${encodeURIComponent(who.person)}` : `builders/${who.builder}`;
      const a = (await answer(`/v1/${at}/packs`).json()) as { packs: { tools: { name: string }[] }[] };
      return [...new Set(a.packs.flatMap((k) => k.tools.map((x) => x.name)))];
    },
    away: (yes) => {
      gone = yes;
    },
    stop: () => {
      server.stop(true);
    },
  };
}
