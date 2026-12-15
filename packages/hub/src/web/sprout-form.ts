/**
 * Sprout's settings as a form (VAN-5048 point 4): the fields an admin sets
 * often, read from the same text an agent reads at `sprout`, and saved back
 * into that text with the rest left as it was. The marketplace and how
 * conversations are kept stay in the text, which the form keeps whole.
 */
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ChangeResult } from '../text/change.ts';
import { conflict } from '../http.ts';
import { TurnCapsSchema } from '../hub-settings.ts';
import { SKILL_NAME, SproutSettingsSchema, sproutSettingsThing, writeSproutSettings, type SproutSettings } from '../sprout/settings.ts';

export interface SproutForm {
  /** The text's version the form was read at; a save from an older one is refused. */
  readonly version: string;
  readonly web: { readonly on: boolean; readonly allow: readonly string[]; readonly block: readonly string[]; readonly refused?: string };
  readonly deskRead: { readonly on: boolean; readonly usdMax: number };
  readonly limits: { readonly daily: number | null; readonly monthly: number | null; readonly org: number | null };
  /** What one turn may spend (VAN-2034 point 7). */
  readonly turns: { readonly usd: number; readonly steps: number; readonly backgroundUsd: number; readonly backgroundSteps: number };
  readonly keepDays: number | null;
  readonly persona: string;
  readonly personas: readonly string[];
  readonly skills: { readonly workspaces: readonly string[]; readonly chief: string; readonly teams: readonly { readonly slug: string; readonly name: string }[]; readonly chiefs: readonly string[]; readonly shipped: string };
  readonly seat: { readonly name: string; readonly usdMonth: number | null; readonly bought: number | null; readonly notRenewed: number | null };
  /** What stays in the text: the marketplace, how conversations are kept, and where they may run, in words. */
  readonly kept: readonly string[];
}

/** The form from the settings' text, with the choices beside it. */
export function sproutForm(t: { readonly version: string; readonly text: string }, c: { readonly refused?: string | undefined; readonly personas: readonly string[]; readonly teams: readonly { readonly slug: string; readonly name: string }[]; readonly chiefs: readonly string[]; readonly shipped: string }): SproutForm {
  const s = SproutSettingsSchema.parse(parse(t.text) ?? {});
  const m = s.skills.marketplace;
  return {
    version: t.version,
    web: { on: s.web.on, allow: s.web.allow, block: s.web.block, ...(c.refused ? { refused: c.refused } : {}) },
    deskRead: { on: s.desk_read.on, usdMax: s.desk_read.usd_max },
    limits: { daily: s.limits?.daily_usd ?? null, monthly: s.limits?.monthly_usd ?? null, org: s.limits?.org_monthly_usd ?? null },
    turns: { usd: s.turns?.turn_usd ?? 0, steps: s.turns?.turn_steps ?? 0, backgroundUsd: s.turns?.background_usd ?? 0, backgroundSteps: s.turns?.background_steps ?? 0 },
    keepDays: s.keep_days ?? null,
    persona: s.persona,
    personas: c.personas,
    skills: { workspaces: s.skills.workspaces, chief: s.skills.chief ?? '', teams: c.teams, chiefs: c.chiefs, shipped: c.shipped },
    seat: { name: s.seat?.name ?? '', usdMonth: s.seat?.usd_month ?? null, bought: s.seat?.bought ?? null, notRenewed: s.seat?.not_renewed ?? null },
    kept: [m ? `Skills come from the marketplace ${m.repository}${m.ref ? ` at ${m.ref}` : ''}.` : 'No marketplace.', s.records?.mode === 'records' ? 'Conversations are kept as records.' : 'Conversations are private.', s.hosts.shared ? 'A conversation on an agent template a person holds runs in a sandbox of its own; every other runs in the hub.' : 'Every conversation runs in the hub.', ...(s.hosts.own_machines ? ['People may name their own machine as a host.'] : [])],
  };
}

const Money = z.number().positive().nullable();

/** What the form sends: its version, and each field it holds. */
export const SproutFormSchema = z
  .object({
    version: z.string().min(1),
    web: z.object({ on: z.boolean(), allow: z.array(z.string()), block: z.array(z.string()) }).strict(),
    desk_read: z.object({ on: z.boolean(), usd_max: z.number().positive() }).strict(),
    limits: z.object({ daily_usd: Money, monthly_usd: Money, org_monthly_usd: Money }).strict(),
    turns: TurnCapsSchema,
    keep_days: z.number().int().positive().nullable(),
    persona: z.string().min(1),
    skills: z.object({ workspaces: z.array(z.string()), chief: z.string().regex(SKILL_NAME).or(z.literal('')) }).strict(),
    seat: z.object({ name: z.string().max(100), usd_month: Money, bought: z.number().int().min(0).nullable(), not_renewed: z.number().int().min(0).nullable() }).strict(),
  })
  .strict();
export type SproutFormInput = z.infer<typeof SproutFormSchema>;

/** Drops the keys whose value is null or empty, so the text names only what is set. */
const set = <T extends Record<string, unknown>>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== '')) as Partial<T>;

/** Writes the form into the settings' text, the rest of the text left as it was, through the same write an agent's change takes. */
export async function saveSproutForm(ctx: AppContext, p: Principal, f: SproutFormInput): Promise<ChangeResult> {
  const now = await sproutSettingsThing(ctx, p);
  if (now.version !== f.version) throw conflict("Sprout's settings changed since this form was read; open it again");
  const was = (parse(now.text) ?? {}) as Partial<SproutSettings>;
  const seat = set(f.seat);
  const next = {
    ...was,
    skills: { ...was.skills, workspaces: f.skills.workspaces, ...(f.skills.chief ? { chief: f.skills.chief } : { chief: undefined }) },
    web: f.web,
    desk_read: f.desk_read,
    limits: f.limits,
    turns: f.turns,
    ...(f.keep_days !== null ? { keep_days: f.keep_days } : {}),
    persona: f.persona,
    seat: Object.keys(seat).length ? seat : undefined,
  };
  return writeSproutSettings(ctx, p, stringify(next, { lineWidth: 0 }));
}
