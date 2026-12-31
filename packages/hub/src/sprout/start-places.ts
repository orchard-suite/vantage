/**
 * Where a start may run an item, and where it runs with no pick (ORC-0077
 * points 4 and 10). The page's Start and a go read this one rule, so a
 * start by an agent, a plan, or a press goes to the same place, as the
 * same builder (named-builders.ts).
 */
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { readPrefs } from '../prefs/repo.ts';
import { NONE_TOLD } from '../templates/store.ts';
import { agentsFor, type Usable } from '../templates/usable.ts';
import type { ShedEntry } from '../toolshed/handed.ts';
import { hostsOf, SHARED_HOST, sharedHost } from './hosts.ts';
import { buildersIn, type Builder } from './named-builders.ts';
import { sproutSettings } from './settings.ts';
import type { Owner } from './store.ts';

/** One place a run may go: an agent on the shared host, or a machine of the person's own with the agent it has. */
export interface StartPick {
  /** `sandbox`, or the machine's name. */
  readonly host: string;
  /** The template, on the shared host. */
  readonly template?: string;
  /** The builder it is there, by the name the estate's shed declares. */
  readonly builder?: string;
  /** How a person reads it: the builder's name, the template's title, or the machine. */
  readonly title: string;
}

/** What a start names: a builder, an agent template, a machine, or some of them. */
export interface StartNames {
  readonly host?: string | undefined;
  readonly template?: string | undefined;
  readonly builder?: string | undefined;
}

/** The item a run is for: the space or area it is in, and the template its kind names. */
export interface StartFor {
  readonly workspaceId: string;
  readonly named: string | undefined;
}

/** Every place a run may go, the one it takes with no pick, why there is none when there is none, each builder its space takes, and each agent the person may use. */
export interface StartPlaces {
  readonly picks: readonly StartPick[];
  readonly default?: StartPick;
  readonly says?: string;
  readonly builders: readonly Builder[];
  readonly held: readonly Usable[];
}

/**
 * Every place the reader's run may go, and the default: the machine they
 * run their conversations on first, while the hub reaches it; else the
 * template of the item's own builder on the shared host, or of its kind
 * where no builder is declared for it; else the estate's template for a
 * conversation that names none, else the first machine of theirs; never a
 * template only because it comes first. A run on a machine is the item's
 * own builder there too. Where the space takes builders, a person picks
 * among them, and else among every agent they may use. While the runtime
 * has not said which agents it runs, a template the reader may not use
 * leaves no default: a press would run it somewhere nobody picked.
 * `entries` is the shed as its caller read it, or still reads it: the page
 * asks for it beside the host, so it waits on no trip of its own.
 */
export async function placesFor(db: Db, p: Principal, on: StartFor, entries: readonly ShedEntry[] | Promise<readonly ShedEntry[]>): Promise<StartPlaces> {
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const [shared, here] = await Promise.all([sharedHost(db, p.orgId), Promise.resolve(entries).then((shed) => buildersIn(db, on.workspaceId, shed))]);
  const own = here.default;
  const named = own?.template ?? on.named;
  const [{ told, usable: held }, hosts, prefs] = await Promise.all([shared ? agentsFor({ db }, p, named) : { told: true, usable: [] }, hostsOf(db, o), readPrefs(db, p.userId)]);
  const builders: StartPick[] = here.allowed.flatMap((b) => held.filter((t) => t.name === b.template).map((t) => ({ host: SHARED_HOST, template: t.name, builder: b.name, title: `${b.name} (${t.title})` })));
  const templates: StartPick[] = held.map((t) => ({ host: SHARED_HOST, template: t.name, title: t.title }));
  const machines: StartPick[] = hosts.map((h) => ({ host: h.machine, ...(own ? { builder: own.name } : {}), title: `Your machine, ${h.machine}${h.agent ? ` (${h.agent})` : ''}` }));
  const picks = [...(builders.length ? builders : templates), ...machines];
  // The runtime has told of no agents, and none the hub knows by name is the one this item asks for.
  const untold = !told && !templates.some((t) => !named || t.template === named);
  const estate = shared ? (await sproutSettings(db, p.orgId)).hostTemplate : undefined;
  // The machine its person runs their conversations on first, while the hub reaches it, comes before any template.
  const first = hosts.some((h) => h.here && h.machine === prefs['sprout.host']) ? machines.find((m) => m.host === prefs['sprout.host']) : undefined;
  const preferred = first ?? (untold && named ? undefined : (own ? builders.find((b) => b.builder === own.name) : named ? templates.find((t) => t.template === named) : undefined) ?? (estate ? templates.find((t) => t.template === estate) : undefined) ?? machines[0]);
  const says = untold
    ? `There is no agent to start on yet: ${NONE_TOLD}.`
    : !picks.length
    ? shared
      ? 'No agent is yours to use, and you named no machine of your own as a host.'
      : 'This hub runs no shared host, and you named no machine of your own as a host.'
    : named && !templates.some((t) => t.template === named)
      ? `${own ? `Its builder, ${own.name}, runs on ${named}` : `This kind of item runs on ${named} by default`}, which is not yours to use here; an admin of the hub gives it.`
      : !preferred
        ? 'Pick where it runs: its kind names no agent template, and the estate names none for a conversation.'
        : undefined;
  return { picks, builders: here.allowed, held, ...(preferred ? { default: preferred } : {}), ...(says ? { says } : {}) };
}

/** The place a start names, as one of those it may go; none for one it may not. A builder with no place named runs on the shared host, else where the default does. A template alone is the first builder that runs on it here, the default before the others, else the agent itself. */
export function placeNamed(at: StartPlaces, n: StartNames): StartPick | undefined {
  const machine = (host: string | undefined): StartPick | undefined => at.picks.find((x) => x.template === undefined && (host === undefined || x.host === host));
  if (n.builder !== undefined) {
    if (!at.builders.some((b) => b.name === n.builder)) return undefined;
    const hosted = n.host === undefined || n.host === SHARED_HOST ? at.picks.find((x) => x.template !== undefined && x.builder === n.builder) : undefined;
    const own = hosted || n.template !== undefined ? undefined : (n.host === undefined && at.default?.template === undefined ? at.default : undefined) ?? machine(n.host);
    return hosted ?? (own && { ...own, builder: n.builder });
  }
  if (n.template !== undefined) {
    if (n.host !== undefined && n.host !== SHARED_HOST) return undefined;
    const agent = at.held.find((t) => t.name === n.template);
    return at.picks.find((x) => x.template === n.template) ?? (agent && { host: SHARED_HOST, template: agent.name, title: agent.title });
  }
  return n.host === undefined ? at.default : machine(n.host);
}

/** The agent template a conversation runs on, on the shared host; none on a person's machine, whose row names the agent the machine has. */
export const templateOf = (c: { readonly host: string | null; readonly template: string | null }): string | undefined => (c.host === SHARED_HOST ? (c.template ?? undefined) : undefined);

/** Where a go runs its item: the template, and the builder it is there. */
export interface Seated {
  /** None runs it on its person's own machine. */
  readonly template?: string | undefined;
  readonly builder?: string | undefined;
}

/**
 * Where a start with no pick runs an item, as the person who starts it:
 * its builder's template, or its kind's, unless they run their
 * conversations on a machine the hub reaches. No template runs it on their
 * own machine, as a kind that names none does. A template they may not
 * use is still named where nothing takes its place, so the start says why
 * it did not run and never runs elsewhere unsaid.
 */
export async function defaultSeat(db: Db, by: string, on: StartFor, entries: readonly ShedEntry[]): Promise<Seated> {
  const p = await personPrincipal(db, by);
  if (!p) return {};
  const { default: at, builders: [own] } = await placesFor(db, p, on, entries);
  const named = own?.template ?? on.named;
  if (!named || !(await sharedHost(db, p.orgId))) return { ...(own ? { builder: own.name } : {}) };
  return at ? { template: at.template, builder: at.builder } : { template: named, ...(own ? { builder: own.name } : {}) };
}
