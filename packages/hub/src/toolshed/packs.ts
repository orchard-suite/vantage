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
