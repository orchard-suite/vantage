/**
 * Preferences at /settings/preferences: how the hub looks and behaves for
 * the reader, saved to their account so it follows them to every device
 * (prefs/model.ts; the look itself stays on the account, theme.ts). Each
 * row says which value applies: the reader's own (with a way back), the
 * default an admin set for everyone, or the hub's built-in one. Their
 * deputy, who rules in their place while they are away, closes the page.
 * An admin switches the page to the organization's defaults
 * (`?tier=organization`), where the same rows set what everyone who never
 * chose follows. What the reader sets for their own Sprout has pages of its
 * own (your-sprout.ts), which draw from this model too. The reader's saved
 * views list here too, each with where it shows and a way to remove it.
 */
import type { AgentShown } from '../auth/agent-shown.ts';
import { STANDING_MAX, type Prefs, type PrefName } from '../prefs/model.ts';
import type { PrefSource } from '../prefs/repo.ts';
import type { ReaderTheme } from '../theme.ts';
import type { Row } from '../tracking/read.ts';
import type { MyDeputy } from './account-deputies.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import type { SettingsSection } from './settings-model.ts';
import type { DeskCount } from './rail-badges.ts';
import type { Holding } from '../toolshed/packs.ts';

/** A sample item, so density and names show on the reader's own work. */
export interface PrefsSample {
  readonly key: string;
  readonly href: string;
  readonly title: string;
  readonly cls: Row['class'];
  /** The agent on it, and whether it works now; or the person who owns it. */
  readonly agent?: { readonly shown: AgentShown; readonly live: boolean };
  readonly owner?: string;
}

/** One saved view the reader owns, as Settings lists it. */
export interface SavedView {
  readonly name: string;
  /** Yours, or Shared in a space. */
  readonly where: string;
  readonly href: string;
  /** PUT `{query: ''}` here removes it. */
  readonly api: string;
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
  /** The reader works a service desk, so Vantage opens on the Desk until they pick another page. */
  readonly worksDesk?: true;
  /** The Desk is their start page until they pick one. */
  readonly deskFirst?: true;
  /** Up to two of the reader's items, the density sample. */
  readonly sample: readonly PrefsSample[];
  /** The instant the date samples read: the first sample's last change, or now. */
  readonly at: string;
  readonly deputies: readonly MyDeputy[];
  /** The first day a deputy may run to. */
  readonly today: string;
  /** What the reader's Inbox holds now, on the reader's own tier, so each badge choice says the number it would show. */
  readonly desk?: DeskCount;
  /** The reader's saved views on the reader's own tier: each by name, where it shows, its link, and where a removal goes (VAN-5044). */
  readonly views?: readonly SavedView[];
  /** The reader's own Sprout, where this hub runs one and the page is the reader's own tier: the longest standing instructions it keeps. */
  readonly sprout?: { readonly max: number; /** Whether an admin turned the Desk's morning read on for the hub, so the person may turn it on for themselves (VAN-5042 point 13). */ readonly deskRead: boolean; /** The personas open to the person and the organization's default, for their own default (VAN-5046 point 7). */ readonly personas: { readonly open: readonly string[]; readonly org: string }; /** The model an admin set for the person, and whether they locked it (ORC-0080 point 6). */ readonly model: { readonly admin?: string; readonly locked: boolean }; /** The machines the person named as hosts, for the one their conversations run on first (ORC-0077 point 4). */ readonly machines: readonly string[] };
  /** What the reader holds, as the estate's Toolshed says, by pack (ORC-0080 point 3); absent where the hub reads none, or on the organization's tier. */
  readonly packs?: Holding;
  /** Where this hub runs Sprout, on either tier: how its chat draws a conversation is a preference like any other. */
  readonly chat?: true;
}

/** The page's sections: where the reader starts and the pages it opens on first, then the look; an organization's defaults stop at the chat, where the hub runs Sprout. What a person sets for their own Sprout is on its pages (your-sprout.ts). */
export function prefsSections(o: { readonly org: boolean; readonly sprout: boolean; readonly packs?: boolean }): readonly SettingsSection[] {
  return [
    { label: 'Where you start', id: 'start' },
    { label: 'Inbox', id: 'inbox' },
    { label: 'Today', id: 'today' },
    { label: 'Appearance', id: 'appearance' },
    { label: 'Language and time', id: 'time' },
    { label: 'Keyboard', id: 'keys' },
    ...(o.org && o.sprout ? [{ label: 'Chat', id: 'chat' }] : []),
    ...(o.packs && !o.sprout ? [{ label: 'Your tools', id: 'tools' }] : []),
    ...(o.org ? [] : [{ label: 'Saved views', id: 'views' }]),
    ...(o.org ? [] : [{ label: 'While you are away', id: 'away' }]),
  ];
}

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
  readonly worksDesk?: boolean;
  readonly deskFirst?: boolean;
  readonly rows: readonly Row[];
  readonly deputies: readonly MyDeputy[];
  readonly today: string;
  readonly now: number;
  /** Whether this hub runs Sprout. */
  readonly sprout: boolean;
  /** Whether an admin turned the Desk's morning read on. */
  readonly deskRead: boolean;
  readonly personas: { readonly open: readonly string[]; readonly org: string };
  readonly model?: { readonly admin?: string; readonly locked: boolean };
  /** The machines the person named as hosts. */
  readonly machines?: readonly string[];
  readonly packs?: Holding;
  /** The reader's own saved queries. */
  readonly saved?: readonly SavedQuery[];
  readonly desk?: DeskCount;
}): PrefsModel {
  const spaceName = (slug: string): string => o.spaces.find((s) => s.slug === slug)?.name ?? slug;
  const z = o.prefs['time.zone'];
  const updated = o.rows[0]?.updated;
  return {
    tier: o.org ? 'organization' : 'you',
    admin: o.admin,
    api: o.org ? '/api/v1/admin/prefs' : '/api/v1/me/prefs',
    prefs: o.prefs,
    sources: o.sources,
    hubZone: o.hubZone,
    ...(o.worksDesk ? { worksDesk: true as const } : {}),
    ...(o.deskFirst ? { deskFirst: true as const } : {}),
    zones: [...new Set([...ZONES, ...(z === 'hub' || z === 'device' ? [] : [z])])],
    theme: o.theme,
    spaces: o.spaces,
    sample: o.rows.map((r) => ({
      key: r.key,
      href: `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`,
      title: r.title,
      cls: r.class,
      ...(r.agent ? { agent: { shown: r.agentShown ?? { label: r.agent }, live: r.run !== undefined } } : r.owner ? { owner: r.owner } : {}),
    })),
    at: updated && !Number.isNaN(Date.parse(updated)) ? new Date(updated).toISOString() : new Date(o.now).toISOString(),
    deputies: o.deputies,
    today: o.today,
    ...(o.desk && !o.org ? { desk: o.desk } : {}),
    ...(o.org ? {} : { views: (o.saved ?? []).map((q) => ({ name: q.name, where: q.space ? `Shared in ${spaceName(q.space)}` : 'Yours', href: `/queries/${encodeURIComponent(q.slug)}`, api: `/api/v1/queries/${encodeURIComponent(q.slug)}` })) }),
    ...(o.sprout ? { chat: true as const } : {}),
    ...(o.sprout && !o.org ? { sprout: { max: STANDING_MAX, deskRead: o.deskRead, personas: o.personas, model: o.model ?? { locked: false }, machines: o.machines ?? [] } } : {}),
    ...(o.packs && !o.org ? { packs: o.packs } : {}),
  };
}
