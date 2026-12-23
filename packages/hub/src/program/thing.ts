/**
 * The program read at its address (VAN-0003): `program/<scope>` is one
 * scope's card, outlined and read like any thing, and `#<part>` reads one
 * part whole; `#since` answers the change since the caller's bookmark and
 * moves it. At a department or the organization the card rolls up every
 * scope under it, and lists the scopes directly under it worst first; at a
 * scope that steers, it lists the programs its steering finds (VAN-3086).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { scopesState } from '../scopes/text.ts';
import { lineage } from '../scopes/repo.ts';
import { resolveProfile } from '../scopes/profile.ts';
import { programFactsBoth, type ProgramFacts } from './facts.ts';
import { healthOf, quietOf, worstFirst, type ProgramRow } from './rollup.ts';
import { programCard, programPart, PROGRAM_PARTS, type ProgramPart, type ProgramView } from './card.ts';
import { readSince, sinceLine } from './since.ts';
import { programSteering } from '../steering/card.ts';
import { programsOf, steeringOf, treeOf } from '../steering/rules.ts';
import { keysIn } from '@vantage/model';
import { linkKeys, linksFor } from '../text/links.ts';
import { scopeNow } from '../scopes/now.ts';

/** Where a program is read. */
export const PROGRAM = 'program';
/** The most scopes under one a card rolls up by name; the rest are counted in its own facts. */
export const PROGRAMS_MAX = 30;

export const programLink = (ctx: Pick<AppContext, 'config'>, scope: string): string => `${ctx.config.PUBLIC_URL}/program/${encodeURIComponent(scope)}`;

/** Everything the card and its parts say of one scope. */
export async function programView(ctx: AppContext, p: Principal, asked: string, now = new Date()): Promise<ProgramView> {
  return (await programRead(ctx, p, asked, now, false)).view;
}

/** A program's view, and with `own`, the facts of its own work and of each scope it lists, by scope, and each listed scope's whole facts, all read in the same pass. */
export async function programRead(ctx: AppContext, p: Principal, asked: string, now: Date, own: boolean): Promise<{ view: ProgramView; whole: ReadonlyMap<string, ProgramFacts>; own: ReadonlyMap<string, ProgramFacts> }> {
  const id = await scopeNow(ctx.db, p.orgId, asked);
  const state = await scopesState(ctx, p);
  const scope = state.scopes.find((s) => s.id === id);
  if (!scope) throw new HttpError(404, `no scope ${id}; vantage_outline scopes lists them, and a program is read at program/<scope>`);
  const steering = (await steeringOf(ctx.dbRead, p.orgId)).get(id);
  const programs = steering ? programsOf(id, await treeOf(ctx.dbRead, p.orgId)) : undefined;
  const under = (programs ? programs.flatMap((x) => state.scopes.filter((s) => s.id === x)) : state.scopes.filter((s) => s.parent === id)).slice(0, PROGRAMS_MAX);
  // The scope and every scope it lists are one read.
  const [all, since, up, steer] = await Promise.all([
    programFactsBoth(ctx, p, [id, ...under.map((s) => s.id)], own ? [id, ...under.map((s) => s.id)] : [], now),
    sinceLine(ctx, p, id),
    lineage(ctx.db, p.orgId, id),
    steering ? programSteering(ctx, p, steering, under.map((s) => s.id), now) : undefined,
  ]);
  const facts = all.whole.get(id)!;
  const rows = under.map((s): ProgramRow => {
    const f = all.whole.get(s.id)!;
    const health = healthOf(f);
    return { scope: s.id, name: s.name, kind: s.kind, health, ...(quietOf(f, health) ? { quiet: true } : {}) };
  });
  const view: ProgramView = { scope: { id: scope.id, name: scope.name, kind: scope.kind, steward: scope.steward ?? null }, profile: resolveProfile(up, [...new Set([...state.setting.profile, ...up.flatMap((s) => Object.keys(s.profile))])]), facts, health: healthOf(facts), programs: worstFirst(rows.map((r) => (steer?.has(r.scope) ? { ...r, steer: steer.get(r.scope)! } : r))), ...(steer ? { steered: true } : {}), since, link: programLink(ctx, id) };
  return { view, whole: all.whole, own: all.own };
}

/** The card as a thing's text, with a version a held read compares. */
export async function programThing(ctx: AppContext, p: Principal, asked: string): Promise<{ address: string; version: string; text: string; link: string }> {
  const id = await scopeNow(ctx.db, p.orgId, asked);
  const v = await programView(ctx, p, id);
  const text = programCard(v, undefined, await linker(ctx, p, programCard(v, Number.POSITIVE_INFINITY)));
  return { address: `${PROGRAM}/${id}`, version: (await sha256(text)).slice(0, 12), text, link: v.link };
}

export const isProgramPart = (part: string): part is ProgramPart => (PROGRAM_PARTS as readonly string[]).includes(part);

/** One part of a program whole, or the change since the caller's bookmark. */
export async function programPartText(ctx: AppContext, p: Principal, scope: string, asked: string): Promise<string> {
  const id = await scopeNow(ctx.db, p.orgId, scope);
  // `unreported` is the old name of the orphan part (VAN-3129).
  const part = asked === 'unreported' ? 'orphan' : asked;
  if (!isProgramPart(part)) throw badRequest(`a program's parts are ${PROGRAM_PARTS.map((x) => `#${x}`).join(', ')}`);
  if (part === 'since') {
    if (!(await scopesState(ctx, p)).scopes.some((s) => s.id === id)) throw new HttpError(404, `no scope ${id}; vantage_outline scopes lists them`);
    return readSince(ctx, p, id);
  }
  const v = await programView(ctx, p, id);
  return programPart(v, part, await linker(ctx, p, programPart(v, part)));
}

/** What links each item and record a program's text names, once, for this reader (VAN-0005). */
async function linker(ctx: AppContext, p: Principal, text: string): Promise<(text: string) => string> {
  const links = await linksFor(ctx, p, keysIn(text));
  return (t) => linkKeys(t, links);
}
