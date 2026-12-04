/**
 * What a job template says of itself in the catalog (VAN-3112): the kinds
 * of space it fits, the settings each person picks values for, and what
 * counts as work. Pure reading of the catalog's text fields, so the hub,
 * its pages, and its tests read them one way.
 */
import type { WorkspaceRow } from '../authz.ts';

/**
 * A kind of space: every personal workspace, every team workspace, every
 * program's workspace, one program's (`program:SHOP`), one owner scope's
 * (`scope:finance`), or one workspace (`workspace:shop`).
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

/** Whether a workspace is of one kind of space. */
export function workspaceFits(fit: Fit, ws: Pick<WorkspaceRow, 'kind' | 'slug' | 'program' | 'scope'>): boolean {
  if (fit === 'personal') return ws.kind === 'personal';
  if (fit === 'team') return ws.kind === 'team';
  if (fit === 'program') return ws.kind === 'team' && ws.program !== null;
  const [k, v] = [fit.slice(0, fit.indexOf(':')), fit.slice(fit.indexOf(':') + 1).toLowerCase()];
  if (k === 'program') return ws.program?.toLowerCase() === v;
  if (k === 'scope') return ws.scope?.toLowerCase() === v;
  return ws.slug.toLowerCase() === v;
}

/** Whether a template fits a workspace: it names no kinds, or one of them is the workspace's. */
export const templateFits = (fits: readonly Fit[], ws: Pick<WorkspaceRow, 'kind' | 'slug' | 'program' | 'scope'>): boolean => !fits.length || fits.some((f) => workspaceFits(f, ws));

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
      });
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

/** The clock times a person's picks run at. */
export function timesOf(options: readonly Option[], values: Values | undefined): string[] {
  const o = options.find((x) => x.name === TIMES);
  if (!o) return [];
  const picked = values?.[TIMES] ?? defaultValues([o])[TIMES]!;
  return o.choices.filter((c) => c.at && picked.includes(c.name)).map((c) => c.at!);
}
