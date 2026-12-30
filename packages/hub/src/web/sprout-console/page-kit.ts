/** What each page of the section is handed, and the periods a page may be read for. */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { can, overrides } from '../../roles.ts';
import { sproutSettings, type SproutConfig } from '../../sprout/settings.ts';
import { ESTATE } from '../../sprout/skills/names.ts';
import { sproutHref, type SproutPage } from '../sprout-paths.ts';
import type { Act, ConsolePage, Roster, WhoKind } from './blocks.ts';

export interface At {
  readonly ctx: AppContext;
  readonly p: Principal;
  readonly s: SproutConfig;
  /** The reader changes things here, and not only reads. */
  readonly acts: boolean;
  /** The reader is a Platform admin, who holds the model key, how conversations are kept, and the organization's limit. */
  readonly platform: boolean;
  readonly period: string;
  /** What the address asks for beside the period: an app picked, a person looked up. */
  readonly pick: string;
}

export const at = async (ctx: AppContext, p: Principal, q: { readonly period?: string | undefined; readonly pick?: string | undefined } = {}): Promise<At> => ({ ctx, p, s: await sproutSettings(ctx.dbRead, p.orgId), acts: can(p, 'sprout', 'act'), platform: overrides(p), period: q.period ?? '', pick: q.pick ?? '' });

export type Page = (a: At) => Promise<ConsolePage>;

/** The team spaces that may write skills of their own, by slug: any but one that shares its name with the estate's own. */
export const writers = async (ctx: AppContext, p: Principal): Promise<readonly { readonly id: string; readonly ref: string; readonly name: string }[]> =>
  ctx.dbRead.query<{ id: string; ref: string; name: string }>("select id, slug as ref, name from workspaces where org_id = $1 and kind = 'team' and disabled_at is null and slug <> $2 order by name", [p.orgId, ESTATE]);

/** Whom a page's forms may pick, by the words a change names them by; none for a reader, who changes nothing. */
export async function roster({ ctx, p, s, acts }: At, ...kinds: readonly WhoKind[]): Promise<{ readonly roster?: Roster }> {
  if (!acts) return {};
  const [teams, people, spaces] = await Promise.all([
    kinds.includes('team') ? ctx.dbRead.query<{ ref: string; name: string }>("select 'team:' || slug as ref, name from teams where org_id = $1 order by name", [p.orgId]) : undefined,
    kinds.includes('person') ? ctx.dbRead.query<{ ref: string; name: string }>('select lower(email) as ref, coalesce(display_name, email) as name from users where org_id = $1 and disabled_at is null and email is not null order by 2', [p.orgId]) : undefined,
    kinds.includes('space') ? writers(ctx, p) : undefined,
  ]);
  return { roster: { ...(kinds.includes('wave') ? { wave: s.waves.map((w) => ({ ref: `wave:${w.name.toLowerCase()}`, name: w.name })) } : {}), ...(teams ? { team: teams } : {}), ...(people ? { person: people } : {}), ...(spaces ? { space: spaces } : {}) } };
}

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
