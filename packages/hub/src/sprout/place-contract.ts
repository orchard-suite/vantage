/** Where a person's new chat may run: their own machines, or the shared host with a template they hold (ORC-0077). Vantage runs none itself. */
import type { Ability } from './abilities.ts';
import type { Background } from './contract.ts';

/** The machines a person named as hosts of their own conversations (ORC-0077). */
export const SPROUT_HOSTS_API = '/api/sprout/hosts';

/** One machine a person named: the agent its runner last said it runs, and whether the hub reaches it now. */
export interface SproutHost {
  readonly machine: string;
  readonly agent?: string;
  /** What a conversation on it can do, as its last hello named it (abilities.ts). */
  readonly can?: readonly Ability[];
  readonly here: boolean;
}

/** An agent template a person holds, which runs on the shared host in a sandbox of its own (ORC-0077 point 13). */
export interface SproutTemplate {
  readonly name: string;
  readonly title: string;
  /** `change` writes code in a repository; `work` does work a person accepts. */
  readonly discipline?: string;
}

/** Where a new chat runs: a machine of its person's, or the shared host with a template they hold. */
export type SproutPlace = { readonly host: string; readonly template?: string };

/** What `SPROUT_HOSTS_API` answers. A new conversation that names neither runs where `default` says; with no `default`, `off` says why. */
export interface SproutHosts {
  readonly hosts: readonly SproutHost[];
  /** Where a new conversation that names no place runs: the person's first machine, or the estate's template on the shared host (ORC-0080). */
  readonly default?: SproutPlace;
  /** Why a new conversation that names no place has none: Sprout is off for the person, in plain words, and whom to ask. */
  readonly off?: string;
  /** The templates the person holds, where the hub runs the shared host. */
  readonly templates?: readonly SproutTemplate[];
  /** Why no template is listed, when the catalog did not answer. */
  readonly says?: string;
  /** What a conversation on the shared host can do, where the hub runs one (abilities.ts). */
  readonly shared?: { readonly can: readonly Ability[] };
  /** The most a turn sent to the background may take, which its card offers up to. */
  readonly background?: Background;
}
