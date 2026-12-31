/**
 * What the pages under a page of the Sprout section read (VAN-5021 point
 * 19): the settings, the layers and personas with their versions, and where
 * skills come from. What Sprout did and cost is the console's
 * (sprout-console/), counted as it happens. The month's turns as a file are
 * here too.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { ESTATE, layerVersions, personaLayer, type LayerRow, type LayerState } from '../sprout/layers.ts';
import { personas as personaRows } from '../sprout/personas.ts';
import { sproutSettings, type WebSettings } from '../sprout/settings.ts';
import { calledName } from '../sprout/skills/names.ts';
import { liveSkills, skillUses, type SkillOrigin } from '../sprout/skills/store.ts';
import { webRoute } from '../sprout/web.ts';

const DAY_MS = 86_400_000;

/** One version of a layer. */
export interface LayerVersion {
  readonly version: number;
  readonly state: LayerState;
  readonly at: Date;
  readonly by: string | null;
  readonly text: string;
  /** What a persona's version calls Sprout; empty is Sprout. */
  readonly called: string;
}

/** A persona as the admin page keeps it (VAN-5046 point 4). */
export interface PersonaAdmin {
  readonly name: string;
  readonly on: boolean;
  /** The team workspaces it is open to, by slug; none is everyone. */
  readonly teams: readonly string[];
  readonly versions: readonly LayerVersion[];
}

const versionOf = (l: LayerRow): LayerVersion => ({ version: l.version, state: l.state, at: l.created_at, by: l.author, text: l.text, called: l.called });

export interface SproutAdminData {
  readonly web: WebSettings & { readonly refused?: string };
  readonly layers: {
    readonly estate: readonly LayerVersion[];
    /** What the entries of the estate's shed hand their people: a department's, a team's, a role's. */
    readonly entries: readonly { readonly name: string; readonly version: number; readonly at: Date }[];
    readonly workspaces: readonly { readonly slug: string; readonly name: string; readonly version: number; readonly at: Date }[];
  };
  readonly skills: {
    readonly workspaces: readonly string[];
    readonly chief?: string;
    /** The estate's own skills, any of which may fill the chief of staff slot. */
    readonly chiefs: readonly string[];
    readonly rows: readonly { readonly name: string; readonly origin: SkillOrigin; readonly version: number; readonly uses: number }[];
  };
  /** Every persona, the organization's default, and the team workspaces a persona may be open to. */
  readonly personas: { readonly rows: readonly PersonaAdmin[]; readonly default: string; readonly teams: readonly { readonly slug: string; readonly name: string }[] };
}

const n = (v: unknown): number => Number(v ?? 0);

export async function sproutAdminData(ctx: AppContext, p: Principal): Promise<SproutAdminData> {
  const db = ctx.dbRead;
  const [settings, estate, wsLayers, entries, skills, uses, orgTeams, personaList] = await Promise.all([
    sproutSettings(db, p.orgId),
    layerVersions(db, p.orgId, ESTATE, 20),
    db.query<{ slug: string; name: string; version: number; at: Date }>("select w.slug, w.name, l.version, l.created_at as at from sprout_layers l join workspaces w on w.id = l.workspace_id where l.org_id = $1 and l.state = 'live' order by w.name", [p.orgId]),
    db.query<{ name: string; version: number; at: Date }>("select domain as name, version, created_at as at from sprout_layers where org_id = $1 and domain is not null and state = 'live' order by domain", [p.orgId]),
    liveSkills(db, p.orgId),
    skillUses(db, p.orgId, new Date(Date.now() - 30 * DAY_MS)),
    db.query<{ id: string; slug: string; name: string }>("select id, slug, name from workspaces where org_id = $1 and kind = 'team' and disabled_at is null order by name", [p.orgId]),
    personaRows(db, p.orgId),
  ]);
  const slugOf = new Map(orgTeams.map((w) => [w.id, w.slug]));
  const personas = await Promise.all(personaList.map(async (r) => ({ name: r.name, on: r.active, teams: r.teams.map((id) => slugOf.get(id) ?? id), versions: (await layerVersions(db, p.orgId, personaLayer(r.name), 20)).map(versionOf) })));
  const teams = settings.workspaces.size ? await db.query<{ slug: string }>('select slug from workspaces where id = any($1::text[]) order by slug', [[...settings.workspaces]]) : [];
  const route = webRoute(ctx.config);
  return {
    web: { ...settings.web, ...(route ? { refused: route } : {}) },
    layers: { estate: estate.map(versionOf), entries, workspaces: wsLayers },
    personas: { rows: personas, default: settings.persona, teams: orgTeams.map(({ slug, name }) => ({ slug, name })) },
    skills: {
      workspaces: teams.map((t) => t.slug),
      ...(settings.chief ? { chief: settings.chief } : {}),
      chiefs: skills.filter((r) => r.origin === 'estate').map(calledName),
      rows: skills.map((r) => ({ name: calledName(r), origin: r.origin, version: r.version, uses: uses.get(calledName(r)) ?? 0 })),
    },
  };
}

/** A column inside the month $2 (YYYY-MM) in the zone $3, as a range an index can read. */
const inMonth = (col: string): string => `${col} >= (($2 || '-01')::timestamp at time zone $3) and ${col} < ((($2 || '-01')::date + interval '1 month')::timestamp at time zone $3)`;

/** The month's turns as CSV: a line per day, workspace, model, and whether it was the daily chief of staff's or another chat's, and per person for a reader who may see numbers about a person (VAN-3094). */
export async function sproutUseCsv(ctx: AppContext, orgId: string, month: string, people: boolean): Promise<string> {
  const rows = await ctx.dbRead.query<{ day: string; person: string; workspace: string; model: string; chat: string; turns: number; input: string; output: string; cache_read: string; cache_write: string; usd: string }>(
    `select to_char(t.created_at at time zone $3, 'YYYY-MM-DD') as day, ${people ? 'coalesce(u.email, u.subject)' : "''"} as person, coalesce(w.slug, '') as workspace, t.model, case when t.chief then 'chief' else 'other' end as chat,
            count(*)::int as turns, sum(t.input_tokens) as input, sum(t.output_tokens) as output, sum(t.cache_read_tokens) as cache_read, sum(t.cache_write_tokens) as cache_write, sum(t.cost_usd) as usd
     from sprout_turns t left join users u on u.id = t.user_id left join workspaces w on w.id = t.workspace_id
     where t.org_id = $1 and ${inMonth('t.created_at')}
     group by 1, 2, 3, 4, 5 order by 1, 2, 3, 4, 5`,
    [orgId, month, ctx.config.TIME_ZONE],
  );
  const cell = (v: string | number): string => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = rows.map((r) => [r.day, ...(people ? [r.person] : []), r.workspace, r.model, r.chat, r.turns, n(r.input), n(r.output), n(r.cache_read), n(r.cache_write), n(r.usd).toFixed(4)].map(cell).join(','));
  return [`day,${people ? 'person,' : ''}workspace,model,chat,turns,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,usd`, ...lines].join('\n') + '\n';
}
