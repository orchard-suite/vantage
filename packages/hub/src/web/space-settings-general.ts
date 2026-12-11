/**
 * A space's General and Notifications settings (space-settings.ts) as
 * models: its name, its owner, where it sits (owner scope, program, level,
 * work kind), how it keeps diagrams, and where its notices go. Each says
 * whether the reader may change it, as its API route decides: authors
 * rename and set how diagrams are kept and who hears of them; the owner
 * and Platform admins hand the space over and say where it sits. Everyone else
 * reads the same rows as text.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { LEVEL_WHO, LEVELS, levelOf, type Level } from '../scopes/level.ts';
import type { WorkspaceScope } from '../scopes/outline.ts';
import { DEFAULT_CHANNEL, KIND_WORDS, NOTIFICATION_KINDS, NotificationSettingsSchema, type NotificationKind, type Target } from '../notify/notify.ts';
import type { KindSetup } from './space-settings-parts.ts';

/** A scope a space may sit in or serve, as its pickers list it. */
export interface ScopeChoice {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

/** Where the space sits, as the reader may change it. */
export type PlaceModel =
  /** The restricted area sits inside its person's space, restricted, under no scope (VAN-2025). */
  | { readonly area: true; readonly level: Level }
  | {
      readonly area: false;
      /** The owner or a Platform admin: every part is a picker. */
      readonly edit: boolean;
      /** The scope it is part of and the program it serves, in words, or none. */
      readonly scope?: string;
      readonly program?: string;
      readonly scopeId: string | null;
      readonly programId: string | null;
      readonly level: Level;
      readonly levelWho: string;
      /** Every level, for the owner's picker. */
      readonly levels: readonly Level[];
      readonly workKind: string | null;
      /** The owner's pickers: every scope, and the kinds a work kind may be. */
      readonly scopes: readonly ScopeChoice[];
      readonly kinds: readonly { readonly address: string; readonly name: string }[];
    };

/** How the space keeps diagrams, and whether it lets guests in. */
export interface KeepingModel {
  readonly edit: boolean;
  readonly keep?: number;
  readonly fresh?: number;
  /** The space allows guest links; the hub allows them at all; a restricted area never does. */
  readonly guest: boolean;
  readonly hubGuest: boolean;
  readonly area: boolean;
  /** The boards an author may pin, and the one the space's Boards line opens (VAN-5034); absent when none is pinned. */
  readonly boards: readonly { readonly address: string; readonly name: string }[];
  readonly board?: string;
}

export interface GeneralModel {
  readonly name: string;
  /** The name a rename starts from, for an author of a team space; absent when it cannot be renamed here. */
  readonly rename?: string;
  /** Its owner in words, and whether the reader may hand it over. */
  readonly owner: { readonly who: string; readonly team: boolean; readonly handOver: boolean };
  /** The code its work's keys carry (VAN-3144), once it has one; `edit` when the reader may rename it, else `fixed` says why nobody does. */
  readonly code?: { readonly code: string; readonly edit: boolean; readonly fixed?: string };
  readonly place: PlaceModel;
  readonly keeping: KeepingModel;
}

/** The board a space's settings pin (VAN-5034), while it is still one of its boards. */
export function pinnedBoard(settings: Readonly<Record<string, unknown>>, boards: readonly { readonly address: string }[]): string | undefined {
  const b = settings['board'];
  return typeof b === 'string' ? boards.find((k) => k.address === b || k.address.slice(k.address.indexOf('/') + 1) === b)?.address : undefined;
}

function where(s: WorkspaceScope): string {
  return `${s.name}${s.above.length ? `, in ${s.above.map((a) => a.name).join(', in ')}` : ''}`;
}

export function generalModel(m: {
  readonly workspace: AccessibleWorkspace;
  readonly name: string;
  readonly owner: boolean;
  readonly ownerPerson?: { readonly name: string; readonly email: string | null };
  readonly scope?: WorkspaceScope;
  readonly program?: WorkspaceScope;
  readonly scopes: readonly ScopeChoice[];
  readonly setup: readonly KindSetup[];
  readonly guestLinks: boolean;
  /** The space's key code, and why it is not set by hand when it is not. */
  readonly code?: { readonly code: string; readonly fixed?: string };
}): GeneralModel {
  const ws = m.workspace;
  const s = ws.settings;
  const level = levelOf(ws.level);
  const p = m.ownerPerson;
  const keep = typeof s['retentionVersions'] === 'number' ? s['retentionVersions'] : undefined;
  const fresh = typeof s['freshnessDays'] === 'number' ? s['freshnessDays'] : undefined;
  const boards = m.setup.filter((k) => !k.goal).map((k) => ({ address: k.address, name: k.name }));
  const board = pinnedBoard(s, boards);
  return {
    name: m.name,
    ...(ws.role === 'author' && ws.kind === 'team' ? { rename: ws.name } : {}),
    ...(m.code ? { code: { code: m.code.code, edit: m.owner && !m.code.fixed, ...(m.code.fixed ? { fixed: m.code.fixed } : {}) } } : {}),
    owner: { who: p ? `${p.name}${p.email && p.email !== p.name ? ` (${p.email})` : ''}` : 'Nobody', team: ws.kind === 'team', handOver: ws.kind === 'team' && m.owner },
    place:
      ws.kind === 'area'
        ? { area: true, level }
        : {
            area: false,
            edit: m.owner,
            ...(m.scope ? { scope: where(m.scope) } : {}),
            ...(m.program ? { program: where(m.program) } : {}),
            scopeId: ws.scope,
            programId: ws.program,
            level,
            levelWho: LEVEL_WHO[level],
            levels: LEVELS,
            workKind: ws.work_kind,
            scopes: m.owner ? m.scopes : [],
            kinds: m.owner ? m.setup.map((k) => ({ address: k.address, name: k.name })) : [],
          },
    keeping: { edit: ws.role === 'author', ...(keep !== undefined ? { keep } : {}), ...(fresh !== undefined ? { fresh } : {}), guest: s['guestLinks'] !== false, hubGuest: m.guestLinks, area: ws.kind === 'area', boards, ...(board ? { board } : {}) },
  };
}

const targetText = (t: Target): string => ('person' in t ? t.person : 'group' in t ? `group:${t.group}` : `chain:${t.chain}`);

/** Where the space's own notices go and which kinds it sends; an author sets it, anyone else reads it. */
export interface SpaceNotifyModel {
  readonly edit: boolean;
  /** Who gets them, as the field reads: emails, group:<slug>, chain:<slug>. */
  readonly to: string;
  readonly kinds: readonly { readonly kind: NotificationKind; readonly words: string; readonly on: boolean }[];
}

export function spaceNotifyModel(ws: AccessibleWorkspace): SpaceNotifyModel {
  const parsed = NotificationSettingsSchema.safeParse(ws.settings['notifications'] ?? {});
  const n = parsed.success ? parsed.data : {};
  return {
    edit: ws.role === 'author',
    to: (n.to ?? []).map(targetText).join(', '),
    kinds: NOTIFICATION_KINDS.map((k) => ({ kind: k, words: KIND_WORDS[k], on: n.kinds ? n.kinds.includes(k) : DEFAULT_CHANNEL[k] === 'email' })),
  };
}
