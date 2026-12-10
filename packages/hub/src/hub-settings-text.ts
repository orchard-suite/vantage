/**
 * The hub's own settings as text, at `hub/settings` (VAN-5048 point 4): the
 * YAML an admin's agent reads and writes, the same values the Hub settings
 * room's form sets. A value the same as the deployment's follows the
 * deployment; any other wins over it.
 */
import { parse, stringify } from 'yaml';
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { audit } from './audit.ts';
import { badRequest, forbidden } from './http.ts';
import { sha256 } from './crypto.ts';
import { who } from './api/common.ts';
import { HUB_SETTINGS } from './text/address.ts';
import { followsDeployment, hubPolicy, HubSettingsSchema, saveHubSettings, settingsOf, type HubSettings, type PolicyKey } from './hub-settings.ts';

function own(p: Principal): void {
  if (!p.admin) throw forbidden("the hub's settings are for admins, as the Hub settings room is");
}

const versionOf = async (text: string): Promise<string> => (await sha256(text)).slice(0, 16);

/** Each value's name in the text, for a message. */
const NAMES: Readonly<Record<PolicyKey, string>> = {
  CONNECTOR_APPROVAL: 'approvals.connectors',
  PUBLICATION_APPROVAL: 'approvals.publications',
  RETENTION_VERSIONS: 'keeping.versions',
  PURGE_GRACE_DAYS: 'keeping.purge_grace_days',
  SPROUT_TURN_USD: 'sprout.turn_usd',
  SPROUT_TURN_STEPS: 'sprout.turn_steps',
  SPROUT_BACKGROUND_USD: 'sprout.background_usd',
  SPROUT_BACKGROUND_STEPS: 'sprout.background_steps',
};

export async function hubSettingsThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  own(p);
  const text = stringify(settingsOf(await hubPolicy(ctx, p.orgId)), { lineWidth: 0 });
  return { address: HUB_SETTINGS, version: await versionOf(text), text };
}

/** Saves the settings an admin sent, audited with what each was before. */
export async function saveHubSettingsAs(ctx: AppContext, p: Principal, s: HubSettings): Promise<{ readonly changed: readonly PolicyKey[]; readonly message: string; readonly version: string }> {
  own(p);
  const r = await saveHubSettings(ctx, p.orgId, s);
  if (r.changed.length) {
    const pick = (x: Readonly<Record<PolicyKey, unknown>>) => Object.fromEntries(r.changed.map((k) => [k, x[k]]));
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'hub.settings', surface: p.surface, target: `org:${p.orgId}`, details: { before: pick(r.before), after: pick(r.after) } });
    ctx.log.info('hub.settings.saved', { orgId: p.orgId, changed: r.changed });
  }
  const follows = await followsDeployment(ctx.db, p.orgId);
  const text = stringify(settingsOf(r.after), { lineWidth: 0 });
  const message = `${r.changed.length ? `saved ${HUB_SETTINGS}: ${r.changed.map((k) => NAMES[k]).join(', ')} changed` : `${HUB_SETTINGS} is unchanged`}; ${follows.length ? `${follows.map((k) => NAMES[k]).join(', ')} follow the deployment` : 'every value is the hub’s own'}`;
  return { changed: r.changed, message, version: await versionOf(text) };
}

export async function writeHubSettingsText(ctx: AppContext, p: Principal, text: string): Promise<{ readonly status: 'saved' | 'unchanged'; readonly version: string; readonly message: string }> {
  own(p);
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`${HUB_SETTINGS} is not YAML: ${(err as Error).message}`);
  }
  const parsed = HubSettingsSchema.safeParse(raw);
  if (!parsed.success) throw badRequest(`${HUB_SETTINGS}: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const r = await saveHubSettingsAs(ctx, p, parsed.data);
  return { status: r.changed.length ? 'saved' : 'unchanged', version: r.version, message: r.message };
}
