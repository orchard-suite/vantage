/**
 * The hub's own settings as text, at `hub/settings` (VAN-5048 point 4): the
 * YAML an agent reads and writes, the same values the Hub settings room's
 * form sets. A Sprout turn's caps are Sprout's settings' (VAN-2034). A value the same as the deployment's follows the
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
import { followsDeployment, HUB_KEYS, hubPolicy, HubSettingsSchema, saveHubSettings, settingsOf, type HubKey, type HubSettings } from './hub-settings.ts';
import { can } from './roles.ts';

/** Whoever reads the Hub settings room reads the text, and whoever acts in it writes it (VAN-2034). */
function may(p: Principal, reach: 'read' | 'act'): void {
  if (!can(p, 'hub', reach)) throw forbidden(`the hub's settings are for whoever ${reach === 'act' ? 'acts in' : 'reads'} the Hub settings room`);
}

const versionOf = async (text: string): Promise<string> => (await sha256(text)).slice(0, 16);

/** Each value's name in the text, for a message. */
const NAMES: Readonly<Record<HubKey, string>> = {
  CONNECTOR_APPROVAL: 'approvals.connectors',
  PUBLICATION_APPROVAL: 'approvals.publications',
  RETENTION_VERSIONS: 'keeping.versions',
  PURGE_GRACE_DAYS: 'keeping.purge_grace_days',
  LISTENERS: 'listeners.on',
};

const isHub = (k: string): k is HubKey => (HUB_KEYS as readonly string[]).includes(k);

export async function hubSettingsThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  may(p, 'read');
  const text = stringify(settingsOf(await hubPolicy(ctx, p.orgId)), { lineWidth: 0 });
  return { address: HUB_SETTINGS, version: await versionOf(text), text };
}

/** Saves the settings an admin sent, audited with what each was before. */
export async function saveHubSettingsAs(ctx: AppContext, p: Principal, s: HubSettings): Promise<{ readonly changed: readonly HubKey[]; readonly message: string; readonly version: string }> {
  may(p, 'act');
  const r = await saveHubSettings(ctx, p.orgId, s);
  const changed = r.changed.filter(isHub);
  if (changed.length) {
    const pick = (x: Readonly<Record<HubKey, unknown>>) => Object.fromEntries(changed.map((k) => [k, x[k]]));
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'hub.settings', surface: p.surface, target: `org:${p.orgId}`, details: { before: pick(r.before), after: pick(r.after) } });
    ctx.log.info('hub.settings.saved', { orgId: p.orgId, changed });
  }
  const follows = (await followsDeployment(ctx.db, p.orgId)).filter(isHub);
  const text = stringify(settingsOf(r.after), { lineWidth: 0 });
  const message = `${changed.length ? `saved ${HUB_SETTINGS}: ${changed.map((k) => NAMES[k]).join(', ')} changed` : `${HUB_SETTINGS} is unchanged`}; ${follows.length ? `${follows.map((k) => NAMES[k]).join(', ')} follow the deployment` : 'every value is the hub’s own'}`;
  return { changed, message, version: await versionOf(text) };
}

export async function writeHubSettingsText(ctx: AppContext, p: Principal, text: string): Promise<{ readonly status: 'saved' | 'unchanged'; readonly version: string; readonly message: string }> {
  may(p, 'act');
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
