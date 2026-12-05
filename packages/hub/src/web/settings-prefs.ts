/**
 * Preferences at /settings/preferences: how the hub looks and behaves for
 * the reader, saved to their account so it follows them to every device
 * (prefs/model.ts; the look itself stays on the account, theme.ts). Each
 * row says which value applies: the reader's own (with a way back), the
 * default an admin set for everyone, or the hub's built-in one. Their
 * deputy, who rules in their place while they are away, closes the page.
 * An admin switches the page to the organization's defaults
 * (`?tier=organization`), where the same rows set what everyone who never
 * chose follows.
 */
import type { Prefs, PrefName } from '../prefs/model.ts';
import type { PrefSource } from '../prefs/repo.ts';
import type { ReaderTheme } from '../theme.ts';
import type { Row } from '../tracking/read.ts';
import type { MyDeputy } from './account-deputies.ts';
import type { SettingsSection } from './settings-model.ts';

/** A sample item, so density and names show on the reader's own work. */
export interface PrefsSample {
  readonly key: string;
  readonly href: string;
  readonly title: string;
  readonly cls: Row['class'];
  /** The agent on it, and whether it works now; or the person who owns it. */
  readonly agent?: { readonly label: string; readonly live: boolean };
  readonly owner?: string;
}

export interface PrefsModel {
  /** Which layer the page edits: the reader's own, or (an admin's) the organization's defaults. */
  readonly tier: 'you' | 'organization';
  /** The reader may switch tiers. */
  readonly admin: boolean;
  /** Where a pick saves: PUT `{name: value}`, and DELETE `/<name>` goes back. */
  readonly api: string;
  /** The values that apply on this tier, and where each comes from. */
  readonly prefs: Prefs;
  readonly sources: Readonly<Record<PrefName, PrefSource>>;
  /** The estate's own zone (TIME_ZONE), which 'hub' names. */
  readonly hubZone: string;
  /** The zones offered past the hub's and the device's, the picked one among them. */
  readonly zones: readonly string[];
  readonly theme: ReaderTheme;
  /** The spaces a start page may name. */
  readonly spaces: readonly { readonly slug: string; readonly name: string }[];
  /** Up to two of the reader's items, the density sample. */
  readonly sample: readonly PrefsSample[];
  /** The instant the date samples read: the first sample's last change, or now. */
  readonly at: string;
  readonly deputies: readonly MyDeputy[];
  /** The first day a deputy may run to. */
  readonly today: string;
}

export const PREFS_SECTIONS: readonly SettingsSection[] = [
  { label: 'Appearance', id: 'appearance' },
  { label: 'Language and time', id: 'time' },
  { label: 'Keyboard', id: 'keys' },
  { label: 'While you are away', id: 'away' },
];

/** Zones offered beside the hub's and the device's: one or more for each part of the world. */
const ZONES = ['America/Los_Angeles', 'America/Denver', 'America/Phoenix', 'America/Chicago', 'America/New_York', 'America/Halifax', 'America/Anchorage', 'Pacific/Honolulu', 'America/Mexico_City', 'America/Bogota', 'America/Sao_Paulo', 'America/Argentina/Buenos_Aires', 'Europe/London', 'Europe/Dublin', 'Europe/Lisbon', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome', 'Europe/Amsterdam', 'Europe/Stockholm', 'Europe/Warsaw', 'Europe/Athens', 'Europe/Helsinki', 'Europe/Istanbul', 'Africa/Lagos', 'Africa/Cairo', 'Africa/Johannesburg', 'Africa/Nairobi', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Seoul', 'Australia/Perth', 'Australia/Sydney', 'Pacific/Auckland', 'UTC'];

export function prefsModel(o: {
  readonly org: boolean;
  readonly admin: boolean;
  readonly prefs: Prefs;
  readonly sources: Readonly<Record<PrefName, PrefSource>>;
  readonly hubZone: string;
  readonly theme: ReaderTheme;
  readonly spaces: PrefsModel['spaces'];
  readonly rows: readonly Row[];
  readonly deputies: readonly MyDeputy[];
  readonly today: string;
  readonly now: number;
}): PrefsModel {
  const z = o.prefs['time.zone'];
  const updated = o.rows[0]?.updated;
  return {
    tier: o.org ? 'organization' : 'you',
    admin: o.admin,
    api: o.org ? '/api/v1/admin/prefs' : '/api/v1/me/prefs',
    prefs: o.prefs,
    sources: o.sources,
    hubZone: o.hubZone,
    zones: [...new Set([...ZONES, ...(z === 'hub' || z === 'device' ? [] : [z])])],
    theme: o.theme,
    spaces: o.spaces,
    sample: o.rows.map((r) => ({
      key: r.key,
      href: `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`,
      title: r.title,
      cls: r.class,
      ...(r.agent ? { agent: { label: r.agent, live: r.run !== undefined } } : r.owner ? { owner: r.owner } : {}),
    })),
    at: updated && !Number.isNaN(Date.parse(updated)) ? new Date(updated).toISOString() : new Date(o.now).toISOString(),
    deputies: o.deputies,
    today: o.today,
  };
}
