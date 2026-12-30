/**
 * What a person holds, as the estate's Toolshed says (ORC-0080 point 3):
 * each pack and the ring that gives it them, on each kind of machine, with
 * its tools and the shelf tools it holds at a level. Vantage shows it and
 * keeps no copy.
 */
import type { Config } from '../config.ts';

/** A tool a pack hands out. */
export interface PackTool {
  readonly name: string;
  readonly kind: string;
  readonly version?: string;
}

/** A pack a person holds, on one kind of machine. */
export interface HeldPack {
  readonly pack: string;
  /** The ring that gives it them: who it is for. */
  readonly ring: string;
  /** Set where it is the person's own pack. */
  readonly person?: string;
  readonly tools: readonly PackTool[];
  readonly shelf: readonly { readonly tool: string; readonly level: string }[];
}

/** What a person holds on one kind of machine. */
export interface PacksOn {
  readonly target: string;
  readonly packs: readonly HeldPack[];
}

/** What a person holds, on laptops and in sessions; or why it could not be read. */
export type Holding = { readonly on: readonly PacksOn[] } | { readonly error: string };

/** The kinds of machine a person works on. */
const TARGETS = ['laptop', 'session'] as const;

/** Whether this hub reads a Toolshed. */
export const toolshedSet = (config: Config): boolean => !!config.TOOLSHED_URL && !!config.TOOLSHED_TOKEN;

/** What person holds, as the Toolshed answers now; undefined where the hub reads none. */
export async function holding(config: Config, person: string, fetcher: typeof fetch = fetch): Promise<Holding | undefined> {
  if (!config.TOOLSHED_URL || !config.TOOLSHED_TOKEN) return undefined;
  try {
    const on = await Promise.all(
      TARGETS.map(async (target) => {
        const res = await fetcher(`${config.TOOLSHED_URL!.replace(/\/$/, '')}/v1/people/${encodeURIComponent(person)}/packs?target=${target}`, { headers: { authorization: `Bearer ${config.TOOLSHED_TOKEN}` }, signal: AbortSignal.timeout(5000) });
        if (!res.ok) throw new Error(`Toolshed answered ${res.status}`);
        const body = (await res.json()) as { readonly packs?: readonly HeldPack[] };
        return { target, packs: (body.packs ?? []).map((p) => ({ pack: p.pack, ring: p.ring, ...(p.person ? { person: p.person } : {}), tools: (p.tools ?? []).map((t) => ({ name: t.name, kind: t.kind, ...(t.version ? { version: t.version } : {}) })), shelf: p.shelf ?? [] })) };
      }),
    );
    return { on };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** One pack a session may hold: who it is for, by ring, and the shelf tools in it, each at a level. */
export interface SessionPack {
  readonly name: string;
  readonly rings: readonly { readonly name: string; /** The ring names nobody, so it is everyone's. */ readonly everyone: boolean }[];
  readonly shelf: readonly { readonly tool: string; readonly level: string }[];
}

interface ShedPack {
  readonly name: string;
  readonly targets?: readonly string[];
  readonly person?: string;
  readonly rings?: readonly { readonly name: string; readonly people?: readonly string[]; readonly groups?: readonly string[] }[];
  readonly shelf?: readonly { readonly tool: string; readonly level: string }[];
}

/** How long the shed as last read stands: it changes with a landing, and an admin's page is not held for it. */
const SHED_MS = 5 * 60_000;
let shed: { readonly at: number; readonly url: string; readonly packs: Promise<readonly SessionPack[] | undefined> } | undefined;

/** The packs that hold shelf tools for people's sessions, as the Toolshed lists them, a person's own pack left out; undefined where the hub reads none or it did not answer. */
export async function sessionPacks(config: Config, fetcher: typeof fetch = fetch, now = Date.now()): Promise<readonly SessionPack[] | undefined> {
  if (!config.TOOLSHED_URL || !config.TOOLSHED_TOKEN) return undefined;
  const url = config.TOOLSHED_URL.replace(/\/$/, '');
  if (shed && shed.url === url && now - shed.at < SHED_MS) return shed.packs;
  const read = async (): Promise<readonly SessionPack[] | undefined> => {
    try {
      const res = await fetcher(`${url}/v1/shed`, { headers: { authorization: `Bearer ${config.TOOLSHED_TOKEN}` }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) return undefined;
      const { packs = [] } = (await res.json()) as { readonly packs?: readonly ShedPack[] };
      return packs.filter((p) => !p.person && p.shelf?.length && p.targets?.includes('session')).map((p) => ({ name: p.name, rings: (p.rings ?? []).map((r) => ({ name: r.name, everyone: !r.people?.length && !r.groups?.length })), shelf: p.shelf! }));
    } catch {
      return undefined;
    }
  };
  const packs = read();
  shed = { at: now, url, packs };
  // One that failed is asked again at the next look.
  if ((await packs) === undefined) shed = undefined;
  return packs;
}
