/** What each page of the section is handed, and the periods a page may be read for. */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { can, overrides } from '../../roles.ts';
import { sproutSettings, type SproutConfig } from '../../sprout/settings.ts';
import { sproutHref, type SproutPage } from '../sprout-paths.ts';
import type { Act, ConsolePage } from './blocks.ts';

export interface At {
  readonly ctx: AppContext;
  readonly p: Principal;
  readonly s: SproutConfig;
  /** The reader changes things here, and not only reads. */
  readonly acts: boolean;
  /** The reader is a Platform admin, who holds the model key, how conversations are kept, and the organization's limit. */
  readonly platform: boolean;
  readonly period: string;
}

export const at = async (ctx: AppContext, p: Principal, period = ''): Promise<At> => ({ ctx, p, s: await sproutSettings(ctx.dbRead, p.orgId), acts: can(p, 'sprout', 'act'), platform: overrides(p), period });

export type Page = (a: At) => Promise<ConsolePage>;

export const API = '/api/v1/admin/sprout';

/** The periods of a page as answers side by side, each its own address. */
export function periods(page: SproutPage, on: string, all: readonly (readonly [string, string])[]): Act {
  const [first] = all[0]!;
  return { kind: 'pick', label: 'Period', options: all.map(([id, label]) => ({ label, on: id === (all.some(([x]) => x === on) ? on : first), href: sproutHref(page, id === first ? {} : { period: id }) })) };
}

/** One of Sprout's settings, changed in place. */
export const setting = (path: string, value: unknown): { readonly set: Readonly<Record<string, unknown>> } => ({ set: { [path]: value } });
export const SETTINGS = `${API}/settings`;
export function toggle(label: string, path: string, on: boolean, o: { readonly off?: unknown; readonly on?: unknown; readonly fixed?: boolean; readonly confirm?: string } = {}): Act {
  return { kind: 'switch', label, on, method: 'PATCH', url: SETTINGS, bodyOn: setting(path, o.on ?? true), bodyOff: setting(path, o.off ?? false), ...(o.fixed ? { fixed: true } : {}), ...(o.confirm ? { confirm: o.confirm } : {}) };
}
