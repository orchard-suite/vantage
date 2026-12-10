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
import type { EventBody, PersonaFell } from './contract.ts';
import type { Layers } from './instructions.ts';
import { liveLayer, personaLayer } from './layers.ts';
import { memberWorkspaces } from '../authz.ts';
import { openTo, persona as personaRow, personas } from './personas.ts';
import { sproutSettings } from './settings.ts';

export interface Followed {
  /** The persona, its live version (0 when it has no text yet), and its text; none when no persona is open to the person. */
  readonly persona?: { readonly name: string; readonly version: number; readonly text: string };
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
      return { persona: { name, version: live.version, text: live.text }, ...(fell ? { fell } : {}) };
    }
    if (own) fell = { from: name, why: !row ? 'gone' : !row.active ? 'off' : 'closed' };
  }
  return fell ? { fell } : {};
}

/** The team workspaces a person belongs to, by id. */
export async function teamIds(ctx: AppContext, p: Principal): Promise<Set<string>> {
  return new Set((await memberWorkspaces(ctx.db, p)).filter((w) => w.kind !== 'personal').map((w) => w.id));
}

/** The personas open to a person, and the one a new conversation of theirs follows. */
export async function openPersonas(ctx: AppContext, p: Principal): Promise<{ readonly names: string[]; readonly follows: string | null }> {
  const teams = await teamIds(ctx, p);
  const [all, followed] = await Promise.all([personas(ctx.db, p.orgId), followedPersona(ctx, p, teams, null)]);
  return { names: all.filter((r) => openTo(r, teams)).map((r) => r.name), follows: followed.persona?.name ?? null };
}

/** The event that says a conversation follows another persona from here, when the one its session follows is not the one it named. */
export function personaChange(named: string | null, layers: Layers): Extract<EventBody, { kind: 'persona' }> | undefined {
  const name = layers.persona?.name ?? null;
  if (name === named && !layers.fell) return undefined;
  return { kind: 'persona', persona: name, ...(layers.fell ? { fell: layers.fell } : {}) };
}
