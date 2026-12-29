/**
 * Where a start may run an item, and where it runs with no pick (ORC-0077
 * points 4 and 10). The page's Start and a go read this one rule, so a
 * start by an agent, a plan, or a press goes to the same place.
 */
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { readPrefs } from '../prefs/repo.ts';
import { NONE_TOLD } from '../templates/store.ts';
import { agentsFor, type Usable } from '../templates/usable.ts';
import { hostsOf, SHARED_HOST, sharedHost } from './hosts.ts';
import { sproutSettings } from './settings.ts';
import type { Owner } from './store.ts';

/** One place a run may go: an agent template on the shared host, or a machine of the person's own with the agent it has. */
export interface StartPick {
  /** `sandbox`, or the machine's name. */
  readonly host: string;
  /** The template, on the shared host. */
  readonly template?: string;
  /** How a person reads it: the template's title, or the machine. */
  readonly title: string;
}

/** Every place a run may go, the one it takes with no pick, why there is none when there is none, and each agent the person may use. */
export interface StartPlaces {
  readonly picks: readonly StartPick[];
  readonly default?: StartPick;
  readonly says?: string;
  readonly held: readonly Usable[];
}

/** Every place the reader's run may go, and the default: the machine they run their conversations on first, while the hub reaches it; else the kind's template on the shared host, else the estate's template for a conversation that names none, else the first machine of theirs; never a template only because it comes first. While the runtime has not said which agents it runs, a kind that names a template the reader may not use has no default: a press would run it somewhere its owner did not pick. `held` is each agent they may use. */
export async function placesFor(db: Db, p: Principal, named: string | undefined): Promise<StartPlaces> {
  const o: Owner = { orgId: p.orgId, userId: p.userId };
  const shared = await sharedHost(db, p.orgId);
  const [{ told, usable: held }, hosts, prefs] = await Promise.all([shared ? agentsFor({ db }, p, named) : { told: true, usable: [] }, hostsOf(db, o), readPrefs(db, p.userId)]);
  const templates: StartPick[] = held.map((t) => ({ host: SHARED_HOST, template: t.name, title: t.title }));
  const machines: StartPick[] = hosts.map((h) => ({ host: h.machine, title: `Your machine, ${h.machine}${h.agent ? ` (${h.agent})` : ''}` }));
  const picks = [...templates, ...machines];
  // The runtime has told of no agents, and none the hub knows by name is the one this item asks for.
  const untold = !told && !templates.some((t) => !named || t.template === named);
  const estate = shared ? (await sproutSettings(db, p.orgId)).hostTemplate : undefined;
  // The machine its person runs their conversations on first, while the hub reaches it, comes before any template.
  const first = hosts.some((h) => h.here && h.machine === prefs['sprout.host']) ? machines.find((m) => m.host === prefs['sprout.host']) : undefined;
  const preferred = first ?? (untold && named ? undefined : (named ? templates.find((t) => t.template === named) : undefined) ?? (estate ? templates.find((t) => t.template === estate) : undefined) ?? machines[0]);
  const says = untold
    ? `There is no agent to start on yet: ${NONE_TOLD}.`
    : !picks.length
    ? shared
      ? 'No agent is yours to use, and you named no machine of your own as a host.'
      : 'This hub runs no shared host, and you named no machine of your own as a host.'
    : named && !templates.some((t) => t.template === named)
      ? `This kind of item runs on ${named} by default, which is not yours to use here; an admin of the hub gives it.`
      : !preferred
        ? 'Pick where it runs: its kind names no agent template, and the estate names none for a conversation.'
        : undefined;
  return { picks, held, ...(preferred ? { default: preferred } : {}), ...(says ? { says } : {}) };
}

/** The agent template a conversation runs on, on the shared host; none on a person's machine, whose row names the agent the machine has. */
export const templateOf = (c: { readonly host: string | null; readonly template: string | null }): string | undefined => (c.host === SHARED_HOST ? (c.template ?? undefined) : undefined);

/**
 * The agent template a start with no pick runs an item of this kind on, as
 * the person who starts it: the one its kind names, unless they run their
 * conversations on a machine the hub reaches. None runs it on their own
 * machine, as a kind that names no template does. A template they may not
 * use is still named where nothing takes its place, so the start says why
 * it did not run and never runs elsewhere unsaid.
 */
export async function defaultSeat(db: Db, by: string, named: string | undefined): Promise<string | undefined> {
  if (!named) return undefined;
  const p = await personPrincipal(db, by);
  if (!p || !(await sharedHost(db, p.orgId))) return undefined;
  const { default: at } = await placesFor(db, p, named);
  return at ? at.template : named;
}
