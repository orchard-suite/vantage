/**
 * The new versions that wait for an admin's yes: of an agent (ORC-2008),
 * and of the tools a switch gives everyone (ORC-0067). The one list behind
 * everything that says so: the approval cards in the Inbox, what needs an
 * admin in the Control room, and the count beside each page of Admin's
 * menu. A version the pilot tries is left out: Versions holds it until an
 * admin decides. An agent's version whose tests are still to pass is left
 * out too, as the notice of it is, until they do.
 */
import type { Db } from '../db/db.ts';
import { switches } from '../live/switches.ts';
import { isProving } from '../proving/org.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { trialsOn } from '../sprout/watch/trials.ts';
import { reachOf, type ReachRow } from '../web/admin-agents.ts';
import { agentTemplates, bySwitch, untested, waits, type AgentTemplate, type Copy } from './store.ts';

export interface Release {
  readonly kind: 'agent' | 'tools';
  /** Its template's name. */
  readonly name: string;
  readonly title: string;
  /** The copy that waits, as an approval names it. */
  readonly version: number;
  readonly mark: string;
  /** The version people have until the yes; null when nobody has any. */
  readonly was: number | null;
  /** What it can touch, and what the version in use can where that differs. */
  readonly reach: readonly ReachRow[];
  /** There is a pilot, and an older copy to compare it with there. */
  readonly pilot: boolean;
  /** When the runtime first told of it, as an ISO instant. */
  readonly at: string;
}

const release = (kind: Release['kind'], t: AgentTemplate, now: Copy, old: Copy | null, pilot: boolean): Release => ({ kind, name: t.name, title: t.title, version: now.version, mark: now.mark, was: old?.version ?? null, reach: reachOf(now, old), pilot: pilot && old !== null, at: t.toldAt });

/** Every version of an organization that waits for an admin's yes, by name. */
export async function waitingReleases(db: Db, orgId: string): Promise<readonly Release[]> {
  if (isProving(orgId)) return [];
  const [templates, on, trials, { waves }] = await Promise.all([agentTemplates(db, orgId), switches(db, orgId), trialsOn(db, orgId), sproutSettings(db, orgId)]);
  const pilot = waves.some((w) => w.pilot && w.who.length > 0);
  return templates.flatMap((t): Release[] => {
    if (!t.offered || !t.now) return [];
    const kind = bySwitch(t) ? 'tools' : 'agent';
    if (trials.some((x) => x.kind === kind && x.name === t.name)) return [];
    if (kind === 'agent') return waits(t) && !untested(t.now) ? [release(kind, t, t.now, t.approved, pilot)] : [];
    const s = on.find((x) => x.template === t.name && x.on);
    return s && s.version !== t.now.version ? [release(kind, t, t.now, s.copy, pilot)] : [];
  });
}
