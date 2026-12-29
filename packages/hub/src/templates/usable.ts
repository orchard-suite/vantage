/**
 * The agents a person may start a conversation on (ORC-0060, ORC-2008):
 * each template the runtime runs that an admin gave them, at the version
 * that serves them. Any item may run on any of them (ORC-0077 point 10):
 * Start runs it as a conversation there. A conversation runs as its
 * person, so it needs no agent of the template's here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { conflict, forbidden } from '../http.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { mayUse } from './access.ts';
import { templatesFor } from '../sprout/watch/trials.ts';
import { copyFor, NONE_TOLD, served } from './store.ts';

/** A template as a person picks it. */
export interface Usable {
  readonly name: string;
  readonly title: string;
  readonly version: number;
}

/**
 * Every template the person may start a conversation on. One that names
 * how its jobs run is left out: a live one's tools are called by the hub's
 * own agent, and a job's template is installed and fired, never a place a
 * person's conversation goes.
 */
export async function usableTemplates(ctx: AppContext, p: Principal): Promise<Usable[]> {
  return (await agentsFor(ctx, p)).usable;
}

/** An agent the runtime has not told of yet: the hub knows its name alone, and no version of it. */
const byName = (name: string): Usable => ({ name, title: name, version: 0 });

/**
 * The same, and whether the runtime has told the hub of any agent yet. One
 * older than the list tells of none and vets each agent itself, so the hub
 * offers what an admin chose here by name: the agent chats run on, and
 * `named`, the one an item's kind names, where the person may use it.
 */
export async function agentsFor(ctx: Pick<AppContext, 'db'>, p: Principal, named?: string): Promise<{ readonly told: boolean; readonly usable: Usable[] }> {
  const [all, may] = await Promise.all([templatesFor(ctx.db, p), mayUse(ctx.db, p)]);
  if (!all.length) {
    const { hostTemplate } = await sproutSettings(ctx.db, p.orgId);
    return { told: false, usable: [...new Set([named, hostTemplate])].flatMap((name) => (name && may(name) ? [byName(name)] : [])) };
  }
  const usable = all
    .filter((t) => may(t.name))
    .flatMap((t) => {
      const copy = copyFor(t, p);
      return copy && !copy.facts.runs && !served(t, t.name, p).why ? [{ name: t.name, title: t.title, version: copy.version }] : [];
    })
    .sort((a, b) => a.title.localeCompare(b.title));
  return { told: all.length > 0, usable };
}

/** The template by this name, when the person may use it now (ORC-0077 point 13): what lets a conversation run on the shared host. A refusal says why. */
export async function heldTemplate(ctx: AppContext, p: Principal, name: string): Promise<Usable> {
  const [usable, all, may] = await Promise.all([usableTemplates(ctx, p), templatesFor(ctx.db, p), mayUse(ctx.db, p)]);
  const held = usable.find((t) => t.name === name);
  if (held) return held;
  if (!all.length) {
    if (may(name)) return byName(name);
    throw conflict(NONE_TOLD);
  }
  // Only a person who may use it hears why it does not run.
  const why = may(name) ? served(all.find((t) => t.name === name), name, p).why : undefined;
  throw why ? conflict(why) : forbidden(`${name} is not an agent you may use`);
}
