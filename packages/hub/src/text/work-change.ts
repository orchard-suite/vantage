/**
 * Writes to the things that set agents to work (VAN-3054): a routine made
 * at `routines`, one changed at `routines/<n>`, the budgets at `budgets`,
 * and what shapes Sprout at `sprout`, `instructions`, and `skills`
 * (VAN-5042); and the time a person works (VAN-3095): the
 * organization's settings at `time` and a person's week at
 * `timesheet/<day>`; and a friction point at `friction/points/<slug>`
 * (VAN-3196); and past commits tied to the features they changed at
 * `features` (VAN-3201). The write and the patch verbs both land here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Address } from './address.ts';
import type { ChangeResult } from './change.ts';
import { ROUTINES } from '../tracking/routine.ts';
import { writeRoutine } from '../tracking/routine-text.ts';
import { BUDGETS, writeBudgets } from '../tracking/budget-text.ts';
import { TIME, writeTime } from '../time/settings.ts';
import { writeTimesheet } from '../time/text.ts';
import { HUB_SETTINGS, LOAD_BUDGETS } from './address.ts';
import { writeHubSettingsText } from '../hub-settings-text.ts';
import { writeLoadBudgetsText } from '../load/text.ts';
import { writeSproutThing } from '../sprout/text.ts';
import { writeFile } from '../files/write.ts';
import { writeTies } from '../catalog/feature-text.ts';
import { writePlaybook } from '../service-desk/playbook/text.ts';
import { writePoint } from '../friction/point-text.ts';

/** The addresses these writes take. */
export type WorkAddress = Extract<Address, { readonly kind: 'routines' | 'routine' | 'budgets' | 'time' | 'timesheet' | 'load-budgets' | 'hub-settings' | 'playbook' | 'sprout' | 'file' | 'friction-point' | 'features' }>;

export const isWorkAddress = (a: Address): a is WorkAddress => a.kind === 'routines' || a.kind === 'routine' || a.kind === 'budgets' || a.kind === 'time' || a.kind === 'timesheet' || a.kind === 'load-budgets' || a.kind === 'hub-settings' || a.kind === 'playbook' || a.kind === 'sprout' || a.kind === 'file' || a.kind === 'friction-point' || a.kind === 'features';

export async function commitWork(ctx: AppContext, p: Principal, a: WorkAddress, text: string): Promise<ChangeResult> {
  if (a.kind === 'time') {
    const r = await writeTime(ctx, p, text, p.surface);
    return { address: TIME, status: r.status, version: r.version, message: r.message };
  }
  if (a.kind === 'sprout') return writeSproutThing(ctx, p, a.path, text);
  // A friction point (VAN-3196): one write adds it, and the hub answers with today's number.
  if (a.kind === 'friction-point') return writePoint(ctx, p, a.slug, text);
  if (a.kind === 'features') return writeTies(ctx, p, text);
  if (a.kind === 'file') return writeFile(ctx, p, a.id, text);
  if (a.kind === 'timesheet') return writeTimesheet(ctx, p, a.period, a.person, text);
  // How a desk works (VAN-3223): a write decides what it changed.
  if (a.kind === 'playbook') return writePlaybook(ctx, p, a.space, text);
  if (a.kind === 'load-budgets') {
    const r = await writeLoadBudgetsText(ctx, p, text, p.surface);
    return { address: LOAD_BUDGETS, status: 'saved', version: r.version, message: r.message };
  }
  if (a.kind === 'hub-settings') {
    const r = await writeHubSettingsText(ctx, p, text);
    return { address: HUB_SETTINGS, status: r.status, version: r.version, message: r.message };
  }
  if (a.kind === 'budgets') {
    const r = await writeBudgets(ctx, p, text);
    return { address: BUDGETS, status: r.status, message: r.message };
  }
  const r = await writeRoutine(ctx, p, a.kind === 'routine' ? a.number : undefined, text);
  return { address: `${ROUTINES}/${r.number}`, status: r.status, version: String(r.number), message: r.message };
}
