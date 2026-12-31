/**
 * One setting of Sprout changed at a time, from a page of Admin (VAN-5021
 * point 19): the text at `sprout` is read, changed in one place, and
 * written back through the same checks and audit an agent's write takes, so
 * the pages and the text never disagree.
 */
import { parse, stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import type { ChangeResult } from '../text/change.ts';
import { SproutSettingsSchema, sproutSettingsThing, writeSproutSettings, type SproutSettings } from './settings.ts';

/** Reads the settings as their text says them, has them changed, and saves them. */
export async function changeSettings(ctx: AppContext, p: Principal, change: (s: SproutSettings) => void): Promise<ChangeResult> {
  const { text } = await sproutSettingsThing(ctx, p);
  const s = SproutSettingsSchema.parse(parse(text) ?? {});
  change(s);
  return writeSproutSettings(ctx, p, stringify(s, { lineWidth: 0 }));
}

/** The parts of the settings a page may set by their path; the rest have doors of their own. */
const PARTS = new Set(['web', 'desk_read', 'hosts', 'limits', 'turns', 'seat', 'capacity', 'records', 'keep_days', 'persona', 'everyone_else', 'rollout', 'apps', 'models_off', 'levels', 'tell_admins', 'at_limit', 'people', 'skills']);

/** Sets values by their dotted paths; undefined takes one away. */
export function setPaths(s: SproutSettings, set: Readonly<Record<string, unknown>>): void {
  for (const [path, value] of Object.entries(set)) {
    const keys = path.split('.');
    if (!PARTS.has(keys[0]!) || keys.some((k) => !k || k === '__proto__' || k === 'constructor' || k === 'prototype')) throw badRequest(`${path} is not a setting of Sprout's that changes here`);
    let at = s as unknown as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) {
      const next = at[k];
      if (next !== undefined && (typeof next !== 'object' || next === null)) throw badRequest(`${path} is not a setting of Sprout's`);
      at = (at[k] ??= {}) as Record<string, unknown>;
    }
    const last = keys.at(-1)!;
    if (value === undefined) delete at[last];
    else at[last] = value;
  }
}

export const patchSproutSettings = (ctx: AppContext, p: Principal, set: Readonly<Record<string, unknown>>): Promise<ChangeResult> => changeSettings(ctx, p, (s) => setPaths(s, set));

/** A wave as an admin writes it: who is in it by the words a text names them by. */
export interface WaveWords {
  readonly name: string;
  readonly starts?: string | undefined;
  readonly pilot: boolean;
  readonly who: readonly string[];
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** Every place a wave is named beside its own line, in the text's words. */
const waveRef = (name: string): string => `wave:${name.toLowerCase()}`;

/** Adds a wave, or puts one in the place of the one it was; whoever is in it leaves every other. */
export function putWave(s: SproutSettings, was: string | undefined, w: WaveWords): void {
  const at = was === undefined ? s.waves.length : s.waves.findIndex((x) => same(x.name, was));
  if (at < 0) throw badRequest(`there is no wave named ${was}`);
  const wave = { name: w.name, ...(w.starts ? { starts: w.starts } : {}), pilot: w.pilot, who: [...w.who] };
  s.waves[at] = wave;
  s.waves.forEach((x, i) => {
    if (i === at) return;
    x.who = x.who.filter((ref) => !w.who.includes(ref));
    // One wave is the pilot: a new one takes the place of the old.
    if (w.pilot) x.pilot = false;
  });
  if (was !== undefined && !same(was, w.name)) for (const r of Object.values(s.apps)) r.for = r.for.map((ref) => (ref === waveRef(was) ? waveRef(w.name) : ref));
}

/** Takes a wave away: its people start when everyone else does. An app that was for it alone would open to everyone, so it says so first. */
export function dropWave(s: SproutSettings, name: string): void {
  const at = s.waves.findIndex((x) => same(x.name, name));
  if (at < 0) throw badRequest(`there is no wave named ${name}`);
  const only = Object.entries(s.apps).find(([, r]) => r.for.length === 1 && r.for[0] === waveRef(name));
  if (only) throw badRequest(`${only[0]} is for ${name} alone. Say who it is for at Apps and tools, then take the wave away.`);
  s.waves.splice(at, 1);
  for (const r of Object.values(s.apps)) r.for = r.for.filter((ref) => ref !== waveRef(name));
}

/** Puts one person in a wave by name, or in none. */
export function moveToWave(s: SproutSettings, ref: string, wave: string): void {
  const to = wave ? s.waves.find((x) => same(x.name, wave)) : undefined;
  if (wave && !to) throw badRequest(`there is no wave named ${wave}`);
  for (const w of s.waves) w.who = w.who.filter((x) => x !== ref);
  to?.who.push(ref);
}
