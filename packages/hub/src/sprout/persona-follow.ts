/**
 * Which persona a conversation's turn follows (VAN-5046 point 7): the one
 * the conversation follows, else the person's default when it is on and
 * open to them, else the organization's default. When the conversation's
 * own one is off, closed to the person, or gone, the turn falls back the
 * same way, and says what it fell from.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { readPrefs } from '../prefs/repo.ts';
import { SPROUT_NAME, type PersonaFell } from './contract.ts';
import { liveLayer, livePersonas, personaLayer } from './layers.ts';
import { memberWorkspaces } from '../authz.ts';
import { personPrincipal } from '../models/desk.ts';
import { SHARED_HOST } from './hosts.ts';
import { openTo, persona as personaRow, personas } from './personas.ts';
import { sproutSettings } from './settings.ts';

export interface Followed {
  /** The persona, its live version (0 when it has no text yet), its text, and the name it gives Sprout, when it gives one; none when no persona is open to the person. */
  readonly persona?: { readonly name: string; readonly version: number; readonly text: string; readonly called?: string };
  /** The persona the conversation named and could not follow, and why. */
  readonly fell?: PersonaFell;
}

/** The persona a person's turn follows. */
export async function followedPersona(ctx: AppContext, p: Principal, teams: ReadonlySet<string>, pick: string | null): Promise<Followed> {
  const [prefs, settings] = await Promise.all([readPrefs(ctx.db, p.userId), sproutSettings(ctx.db, p.orgId)]);
  let fell: PersonaFell | undefined;
  for (const [name, own] of [
    [pick, true],
    [prefs['sprout.persona'] || null, false],
    [settings.persona, false],
  ] as const) {
    if (!name) continue;
    const row = await personaRow(ctx.db, p.orgId, name);
    if (row && openTo(row, teams)) {
      const live = await liveLayer(ctx.db, p.orgId, personaLayer(name));
      return { persona: { name, version: live.version, text: live.text, ...(live.called ? { called: live.called } : {}) }, ...(fell ? { fell } : {}) };
    }
    if (own) fell = { from: name, why: !row ? 'gone' : !row.active ? 'off' : 'closed' };
  }
  return fell ? { fell } : {};
}

/** The team workspaces a person belongs to, by id. */
export async function teamIds(ctx: AppContext, p: Principal): Promise<Set<string>> {
  return new Set((await memberWorkspaces(ctx.db, p)).filter((w) => w.kind !== 'personal').map((w) => w.id));
}

/** The personas open to a person, and the one a new conversation of theirs follows, and what Sprout goes by under each that names it. */
export async function openPersonas(ctx: AppContext, p: Principal): Promise<{ readonly names: string[]; readonly follows: string | null; readonly called: Readonly<Record<string, string>> }> {
  const teams = await teamIds(ctx, p);
  const [all, followed, live] = await Promise.all([personas(ctx.db, p.orgId), followedPersona(ctx, p, teams, null), livePersonas(ctx.db, p.orgId)]);
  const names = all.filter((r) => openTo(r, teams)).map((r) => r.name);
  const called = Object.fromEntries(names.flatMap((n) => (live.get(n)?.called ? [[n, live.get(n)!.called]] : [])));
  return { names, follows: followed.persona?.name ?? null, called };
}

/**
 * What the agent of a conversation goes by: the name its persona gives, as
 * its person's next turn reads it, else Sprout. Only the shared host runs
 * Sprout; a person's own machine runs its own agent, and a job follows no
 * persona.
 */
export async function calledIn(ctx: AppContext, at: { readonly user_id: string; readonly host: string; readonly job_run: string | null; readonly persona: string | null }): Promise<string> {
  const p = at.host === SHARED_HOST && at.job_run === null ? await personPrincipal(ctx.db, at.user_id) : undefined;
  return (p && (await followedPersona(ctx, p, await teamIds(ctx, p), at.persona)).persona?.called) || SPROUT_NAME;
}
