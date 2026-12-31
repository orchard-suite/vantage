/**
 * Which persona a conversation's turn follows (VAN-5046 point 7): the one
 * the conversation follows, else the person's default when it is on and
 * open to them, else the organization's default. When the conversation's
 * own one is off, closed to the person, or gone, the turn falls back the
 * same way, and says what it fell from. Between the person's default and
 * the organization's comes the one the estate's shed starts them from.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { readPrefs } from '../prefs/repo.ts';
import { SPROUT_NAME, type PersonaFell } from './contract.ts';
import { handed, lastHanded, type Handed, type HandedTo } from '../toolshed/handed.ts';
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

/** A persona's live words, with what it gives Sprout as a name. */
async function told(ctx: AppContext, orgId: string, name: string): Promise<NonNullable<Followed['persona']>> {
  const live = await liveLayer(ctx.db, orgId, personaLayer(name));
  return { name, version: live.version, text: live.text, ...(live.called ? { called: live.called } : {}) };
}

/** The persona a person's turn follows. `handed` is the one the estate's shed starts them from: it hands it to them, so which teams it is open to does not matter. */
export async function followedPersona(ctx: AppContext, p: Principal, teams: ReadonlySet<string>, pick: string | null, handed?: string): Promise<Followed> {
  const [prefs, settings] = await Promise.all([readPrefs(ctx.db, p.userId), sproutSettings(ctx.db, p.orgId)]);
  let fell: PersonaFell | undefined;
  for (const [name, own] of [
    [pick, true],
    [prefs['sprout.persona'] || null, false],
    [handed ?? null, false],
    [settings.persona, false],
  ] as const) {
    if (!name) continue;
    const row = await personaRow(ctx.db, p.orgId, name);
    if (row && (openTo(row, teams) || (row.active && name === handed))) return { persona: await told(ctx, p.orgId, name), ...(fell ? { fell } : {}) };
    if (own) fell = { from: name, why: !row ? 'gone' : !row.active ? 'off' : 'closed' };
  }
  return fell ? { fell } : {};
}

/** The persona an agent that is no person's follows: the one the shed gives it while it is on, else the organization's default. */
export async function namedPersona(ctx: AppContext, orgId: string, handed: string | undefined): Promise<Followed> {
  for (const name of [handed, (await sproutSettings(ctx.db, orgId)).persona]) {
    if (name && (await personaRow(ctx.db, orgId, name))?.active) return { persona: await told(ctx, orgId, name) };
  }
  return {};
}

/** What the shed handed someone when it last said, asked now only where it never has: a list or a name is not held for it. */
const lately = async (ctx: AppContext, orgId: string, to: HandedTo): Promise<Handed | undefined> => (await lastHanded(ctx, orgId, to)) ?? handed(ctx, orgId, to);

/** The team workspaces a person belongs to, by id. */
export async function teamIds(ctx: AppContext, p: Principal): Promise<Set<string>> {
  return new Set((await memberWorkspaces(ctx.db, p)).filter((w) => w.kind !== 'personal').map((w) => w.id));
}

/** The personas open to a person, and the one a new conversation of theirs follows, and what Sprout goes by under each that names it. */
export async function openPersonas(ctx: AppContext, p: Principal): Promise<{ readonly names: string[]; readonly follows: string | null; readonly called: Readonly<Record<string, string>> }> {
  const [teams, has] = await Promise.all([teamIds(ctx, p), lately(ctx, p.orgId, { userId: p.userId })]);
  const [all, followed, live] = await Promise.all([personas(ctx.db, p.orgId), followedPersona(ctx, p, teams, null, has?.persona), livePersonas(ctx.db, p.orgId)]);
  const names = all.filter((r) => openTo(r, teams) || (r.active && r.name === has?.persona)).map((r) => r.name);
  const called = Object.fromEntries(names.flatMap((n) => (live.get(n)?.called ? [[n, live.get(n)!.called]] : [])));
  return { names, follows: followed.persona?.name ?? null, called };
}

/**
 * What the agent of a conversation goes by: the name its persona gives, as
 * its next turn reads it, else Sprout. Only the shared host runs Sprout; a
 * person's own machine runs its own agent, and a job is known by its own
 * name.
 */
export async function calledIn(ctx: AppContext, at: { readonly user_id: string; readonly host: string; readonly job_run: string | null; readonly persona: string | null; readonly builder: string | null }): Promise<string> {
  const p = at.host === SHARED_HOST && at.job_run === null ? await personPrincipal(ctx.db, at.user_id) : undefined;
  if (!p) return SPROUT_NAME;
  const has = await lately(ctx, p.orgId, at.builder ? { builder: at.builder } : { userId: p.userId });
  const { persona } = at.builder ? await namedPersona(ctx, p.orgId, has?.persona) : await followedPersona(ctx, p, await teamIds(ctx, p), at.persona, has?.persona);
  return persona?.called || SPROUT_NAME;
}
