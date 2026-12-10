/**
 * What the Keys and secrets room reads (VAN-5048 point 4): every live token
 * with its maker, its agent, and its reach; the hub's default end; every
 * stored secret with the connectors and publications that name it; the
 * model key's state, never its value; the modules' apps; the live guest
 * links; and, on its tab, the move to space key codes (VAN-3144).
 */
import type { AppContext } from '../context.ts';
import type { TokenScope } from '../auth/principal.ts';
import { tokenEnds, type TokenEnds } from '../auth/token-ends.ts';
import { listSecrets } from '../secrets.ts';
import { hasKey } from '../ai-key.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { rekeyCheck, rekeyDryRun, type RekeyCheck, type SpaceRekey } from '../tracking/rekey.ts';
import type { KeysTab } from './keys-paths.ts';

export interface KeysToken {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly scope: TokenScope;
  readonly maker: string;
  readonly makerId: string | null;
  readonly agent: string | null;
  readonly lastUsedAt: Date | null;
  readonly expiresAt: Date | null;
  readonly createdAt: Date;
}

export interface KeysFacts {
  readonly tokens: readonly KeysToken[];
  readonly ends: TokenEnds;
  readonly secrets: readonly { readonly name: string; readonly updatedAt: Date; readonly usedBy: readonly string[] }[];
  readonly model: { readonly set: boolean; readonly ready: boolean; readonly kind: 'key' | 'claude-subscription'; readonly host?: string; readonly fromFile: boolean };
  readonly apps: readonly { readonly id: string; readonly name: string; readonly clientId: string; readonly workspace: string; readonly kinds: readonly string[] }[];
  readonly links: readonly { readonly id: string; readonly documentId: string; readonly title: string; readonly href: string; readonly maker: string; readonly expiresAt: Date; readonly passcode: boolean; readonly opens: number }[];
  readonly rekey?: { readonly check: RekeyCheck; readonly plan: { readonly items: number; readonly spaces: readonly SpaceRekey[] } };
}

/** Every string a config holds, at any depth: a secret is named by one. */
function strings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === 'object') return Object.values(v).flatMap(strings);
  return [];
}

/** The hub's own settings that name a secret, each as JSON. */
const NAMED_IN = ['CATALOG_PUSH', 'CATALOG_ASK', 'JOB_RUNNER', 'BROKER_CONFIG'] as const;

function settingStrings(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    return strings(JSON.parse(raw));
  } catch {
    return [];
  }
}

export async function keysFacts(ctx: AppContext, orgId: string, tab: KeysTab): Promise<KeysFacts> {
  const db = ctx.dbRead;
  const [tokens, ends, secrets, flows, apps, links, rekey] = await Promise.all([
    db.query<{ id: string; name: string; kind: string; scope: TokenScope; label: string | null; user_id: string | null; agent: string | null; last_used_at: Date | null; expires_at: Date | null; created_at: Date }>(
      `select t.id, t.name, t.kind, t.scope, coalesce(lower(u.email), u.subject) as label, t.user_id, a.name as agent, t.last_used_at, t.expires_at, t.created_at
         from tokens t left join users u on u.id = t.user_id left join agents a on a.id = t.agent_id
        where t.org_id = $1 and t.revoked_at is null and t.grant_id is null and (t.expires_at is null or t.expires_at > now())
        order by t.expires_at is not null, t.last_used_at desc nulls last, t.created_at desc`,
      [orgId],
    ),
    tokenEnds(db, orgId),
    listSecrets(db, orgId),
    db.query<{ what: string; name: string; workspace: string; config: unknown }>(
      `select 'connector' as what, s.name, w.slug as workspace, s.config from sources s join workspaces w on w.id = s.workspace_id where s.org_id = $1
       union all select 'publication', p.name, w.slug, p.config from publications p join workspaces w on w.id = p.workspace_id where p.org_id = $1`,
      [orgId],
    ),
    db.query<{ id: string; name: string; client_id: string; workspace: string | null; kinds: string[] }>('select a.id, a.name, a.client_id, w.slug as workspace, a.kinds from item_apps a left join workspaces w on w.id = a.workspace_id where a.org_id = $1 order by a.name', [orgId]),
    db.query<{ id: string; document_id: string; title: string; slug: string; workspace: string; label: string | null; expires_at: Date; passcode: boolean; opens: number }>(
      `select g.id, g.document_id, d.name as title, d.slug, w.slug as workspace, coalesce(lower(u.email), u.subject) as label, g.expires_at, g.passcode_hash is not null as passcode, g.opens
         from guest_links g join documents d on d.id = g.document_id join workspaces w on w.id = d.workspace_id left join users u on u.id = g.created_by
        where g.org_id = $1 and g.revoked_at is null and g.expires_at > now() order by g.expires_at`,
      [orgId],
    ),
    tab === 'rekey' ? Promise.all([rekeyCheck(db, orgId), rekeyDryRun(db, orgId)]) : Promise.resolve(undefined),
  ]);
  const c = ctx.config;
  const settings = NAMED_IN.map((k) => ({ use: `the hub's ${k} setting`, names: settingStrings(c[k]) }));
  return {
    tokens: tokens.map((t) => ({ id: t.id, name: t.name, kind: t.kind, scope: t.scope, maker: t.label ?? 'a person who left', makerId: t.user_id, agent: t.agent, lastUsedAt: t.last_used_at, expiresAt: t.expires_at, createdAt: t.created_at })),
    ends,
    secrets: secrets.map((s) => ({ name: s.name, updatedAt: s.updated_at, usedBy: [...settings.filter((x) => x.names.includes(s.name)).map((x) => x.use), ...flows.filter((f) => strings(f.config).includes(s.name)).map((f) => `${f.what} ${f.name} in ${f.workspace}`)] })),
    model: { set: hasKey(c), ready: sproutConfigured(c), kind: c.AI_KEY_KIND, ...(c.AI_BASE_URL ? { host: new URL(c.AI_BASE_URL).host } : {}), fromFile: c.AI_KEY_FILE !== undefined },
    apps: apps.map((a) => ({ id: a.id, name: a.name, clientId: a.client_id, workspace: a.workspace ?? 'a deleted workspace', kinds: a.kinds })),
    links: links.map((g) => ({ id: g.id, documentId: g.document_id, title: g.title, href: `/w/${g.workspace}/${g.slug}`, maker: g.label ?? 'a person who left', expiresAt: g.expires_at, passcode: g.passcode, opens: g.opens })),
    ...(rekey ? { rekey: { check: rekey[0], plan: rekey[1] } } : {}),
  };
}
