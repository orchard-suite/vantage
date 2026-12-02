/**
 * A person's preferences: the settings that follow them to every device.
 * Each has a name, a schema, and a default. To add one, add a line to PREFS;
 * the store, the API, and the frame read it from here. The look a person
 * picked stays on their account (theme.ts).
 */
import { z } from 'zod';
import { PlacedDisplaysSchema, PlacedViewsSchema } from './display.ts';

export const PREFS = {
  /** The Spaces panel beside the rail: open, or folded away. */
  'spaces.open': { schema: z.boolean(), fallback: true },
  /** The view each list opens on, by place (prefs/display.ts). */
  'display.view': { schema: PlacedViewsSchema, fallback: {} },
  /** Each view's grouping, ordering, properties, and density, by place: one name per view. */
  'display.list': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.board': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.backlog': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.timeline': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.path': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.table': { schema: PlacedDisplaysSchema, fallback: {} },
  'display.tree': { schema: PlacedDisplaysSchema, fallback: {} },
} as const satisfies Record<string, { readonly schema: z.ZodType; readonly fallback: unknown }>;

export type PrefName = keyof typeof PREFS;
export type Prefs = { readonly [K in PrefName]: z.output<(typeof PREFS)[K]['schema']> };

export const PREF_NAMES = Object.keys(PREFS) as PrefName[];

export const isPrefName = (name: string): name is PrefName => Object.hasOwn(PREFS, name);

/** Every preference at its default. */
export function defaultPrefs(): Prefs {
  return Object.fromEntries(PREF_NAMES.map((n) => [n, PREFS[n].fallback])) as Prefs;
}

/** A change to some preferences: each named one checked against its own schema, an unknown name refused. */
export const PrefsPatchSchema = z
  .object(Object.fromEntries(PREF_NAMES.map((n) => [n, PREFS[n].schema.optional()])) as { [K in PrefName]: z.ZodOptional<(typeof PREFS)[K]['schema']> })
  .strict();
export type PrefsPatch = z.output<typeof PrefsPatchSchema>;
