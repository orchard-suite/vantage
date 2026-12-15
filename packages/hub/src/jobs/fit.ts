/**
 * What a job template says of itself in the catalog (VAN-3112): the kinds
 * of space it fits, the settings each person picks values for, and what
 * counts as work. Pure reading of the catalog's text fields, so the hub,
 * its pages, and its tests read them one way.
 */
import type { WorkspaceRow } from '../authz.ts';
import { isProgram, type Tree } from '../steering/rules.ts';

/**
 * A kind of space: every personal workspace, every team workspace, every
 * program's workspace, one program's (`program:SHOP`), one owner scope's
 * (`scope:finance`), or one workspace (`workspace:shop`). A workspace is a
 * program's when it serves the program or a program scope owns it.
 */
export type Fit = 'personal' | 'team' | 'program' | `program:${string}` | `scope:${string}` | `workspace:${string}`;

const FIT = /^(personal|team|program|(program|scope|workspace):[a-z0-9][a-z0-9._-]*)$/i;

/** The kinds of space a template's `fits` field names: `personal; program:SHOP`. None fits anywhere. */
export function fitsOf(field: string | null): Fit[] {
  return (field ?? '')
    .split(/[;,]/)
    .map((f) => f.trim())
    .filter((f) => FIT.test(f))
    .map((f) => (f.includes(':') ? `${f.slice(0, f.indexOf(':')).toLowerCase()}:${f.slice(f.indexOf(':') + 1)}` : f.toLowerCase()) as Fit);
}

/** Whether a fit is well formed, for an admin's install by kind. */
export const isFit = (f: string): f is Fit => FIT.test(f);

/** What a fit reads of a workspace. */
export type Space = Pick<WorkspaceRow, 'kind' | 'slug' | 'program' | 'scope'>;

/** The program a workspace is for: the one it serves, else the nearest program scope at or above its owner. Null when it is for none. */
export function programOf(ws: Pick<Space, 'program' | 'scope'>, tree: Tree): string | null {
  if (ws.program) return ws.program;
  const seen = new Set<string>();
  for (let at = ws.scope; at && !seen.has(at); at = tree.parents.get(at) ?? null) {
    seen.add(at);
    if (isProgram(tree, at)) return at;
  }
  return null;
}

/** Whether a scope is the one a fit names: by its whole id, or by its key where the id is `<kind>:<key>`. */
const named = (id: string | null, key: string): boolean => id !== null && (id.toLowerCase() === key || id.slice(id.indexOf(':') + 1).toLowerCase() === key);

/** Whether a workspace is of one kind of space. */
export function workspaceFits(fit: Fit, ws: Space, tree: Tree): boolean {
  if (fit === 'personal') return ws.kind === 'personal';
  if (fit === 'team') return ws.kind === 'team';
  if (fit === 'program') return ws.kind === 'team' && programOf(ws, tree) !== null;
  const [k, v] = [fit.slice(0, fit.indexOf(':')), fit.slice(fit.indexOf(':') + 1).toLowerCase()];
  if (k === 'program') return named(programOf(ws, tree), v);
  if (k === 'scope') return named(ws.scope, v);
  return ws.slug.toLowerCase() === v;
}

/** Whether a template fits a workspace: it names no kinds, or one of them is the workspace's. */
export const templateFits = (fits: readonly Fit[], ws: Space, tree: Tree): boolean => !fits.length || fits.some((f) => workspaceFits(f, ws, tree));

/** One choice of a setting; a choice of `times` carries the clock time it runs at. */
export interface Choice {
  readonly name: string;
  /** `HH:MM` in the estate's time zone, for a choice of `times`. */
  readonly at?: string;
}

/** A setting a template offers, and the choices a person picks among. */
export interface Option {
  readonly name: string;
  readonly choices: readonly Choice[];
}

/** The setting whose choices are when the job runs. */
export const TIMES = 'times';

/** The setting whose choices are how often the job runs: its space's owner picks one, or each person their own. */
export const EVERY = 'every';

/** How often a job may run, each as the cron it comes due on, in the estate's time zone: in the morning, before its people start. */
export const PERIODS: Readonly<Record<string, string>> = { day: '0 6 * * *', week: '0 6 * * 1', month: '0 6 1 * *', quarter: '0 6 1 1,4,7,10 *' };

const CLOCK = /^(.*?)\s+([01]?\d|2[0-3]):([0-5]\d)$/;

/** The settings a template's `settings` field offers: `times: morning 07:00, afternoon 13:00, end of day 17:00; tone: short, full`. */
export function optionsOf(field: string | null): Option[] {
  const out: Option[] = [];
  for (const part of (field ?? '').split(';')) {
    const at = part.indexOf(':');
    if (at < 1) continue;
    const name = part.slice(0, at).trim().toLowerCase();
    const choices = part
      .slice(at + 1)
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c): Choice => {
        const m = CLOCK.exec(c);
        return m && name === TIMES ? { name: m[1]!.trim().toLowerCase(), at: `${m[2]!.padStart(2, '0')}:${m[3]}` } : { name: c.toLowerCase() };
      })
      // How often is one of the periods the hub knows; any other choice could never come due.
      .filter((c) => name !== EVERY || c.name in PERIODS);
    if (name && choices.length && !out.some((o) => o.name === name)) out.push({ name, choices });
  }
  return out;
}

/** Each setting's values: the names of the choices picked. */
export type Values = Readonly<Record<string, readonly string[]>>;

/** What a person holds before they pick: each setting's first choice. */
export const defaultValues = (options: readonly Option[]): Values => Object.fromEntries(options.map((o) => [o.name, [o.choices[0]!.name]]));

/** Values checked against the options: every setting known, every choice one it offers, at least one each. */
export function checkValues(options: readonly Option[], values: Values): string | undefined {
  for (const [name, picked] of Object.entries(values)) {
    const o = options.find((x) => x.name === name);
    if (!o) return `this job has no setting ${name}${options.length ? `; its settings: ${options.map((x) => x.name).join(', ')}` : ''}`;
    if (!picked.length) return `${name} needs at least one choice: ${o.choices.map((c) => c.name).join(', ')}`;
    const stray = picked.filter((v) => !o.choices.some((c) => c.name === v));
    if (stray.length) return `${name} has no choice ${stray.join(', ')}; its choices: ${o.choices.map((c) => c.name).join(', ')}`;
  }
  return undefined;
}

/** The crons a person's picks of how often come due on. */
export function periodsOf(options: readonly Option[], values: Values | undefined): string[] {
  const o = options.find((x) => x.name === EVERY);
  if (!o) return [];
  const picked = values?.[EVERY] ?? defaultValues([o])[EVERY]!;
  return o.choices.filter((c) => picked.includes(c.name)).map((c) => PERIODS[c.name]!);
}

/** The clock times a person's picks run at. */
export function timesOf(options: readonly Option[], values: Values | undefined): string[] {
  const o = options.find((x) => x.name === TIMES);
  if (!o) return [];
  const picked = values?.[TIMES] ?? defaultValues([o])[TIMES]!;
  return o.choices.filter((c) => c.at && picked.includes(c.name)).map((c) => c.at!);
}
