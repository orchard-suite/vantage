/**
 * What the Sprout admin page reads (VAN-5042 point 19), all of it counts
 * and settings: what Sprout runs on, what it may do, what shapes it, and
 * what it did and cost. No number here reads a conversation: spend and
 * health come from the metered turns, the queue's states, and the leases,
 * and skill use from the calls counted against each skill.
 */
import { gapsIn, type GapCount } from '../sprout/gaps.ts';
import { remindedIn, type Reminded } from '../sprout/old-items.ts';
import { recordsSettings, type Records } from '../sprout/records.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { orgLimits, type OrgLimits } from '../revise/limits.ts';
import { retentionDays } from '../sprout/retention.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { LACKS } from '../sprout/instructions.ts';
import { ESTATE, layerVersions, personaLayer, type LayerRow, type LayerState } from '../sprout/layers.ts';
import { personas as personaRows } from '../sprout/personas.ts';
import { sproutSettings, type WebSettings } from '../sprout/settings.ts';
import { calledName } from '../sprout/skills/names.ts';
import { liveSkills, skillUses, type SkillOrigin } from '../sprout/skills/store.ts';
import { webRoute } from '../sprout/web.ts';
import { personalTools } from '../live/switches.ts';
import { liveInstalls } from '../jobs/install.ts';
import { measureCounts, NO_COUNTS, sixMeasures, type Measure } from '../sprout/measures.ts';
import { monthStart } from '../day.ts';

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

/** One line of a split: who or what, its turns, tokens, and money. */
export interface UseLine {
  readonly key: string;
  readonly name: string;
  readonly turns: number;
  readonly tokens: number;
  readonly usd: number;
}

/** The daily chief of staff, or every other chat: its use, and how many people (VAN-5032). A deleted chat leaves its turns with no chat to count, so chats are not counted. */
export interface ChatUse extends UseLine {
  readonly people: number;
}

export interface SproutAdminData {
  readonly credential: { readonly configured: boolean; readonly kind: 'claude-subscription' | 'key'; readonly route: string; readonly model: string };
  readonly lacks: readonly string[];
  readonly web: WebSettings & { readonly refused?: string };
  readonly layers: {
    readonly estate: readonly LayerVersion[];
    readonly workspaces: readonly { readonly slug: string; readonly name: string; readonly version: number; readonly at: Date }[];
  };
  readonly skills: {
    readonly workspaces: readonly string[];
    readonly chief?: string;
    /** The estate's own skills, any of which may fill the chief of staff slot. */
    readonly chiefs: readonly string[];
    readonly rows: readonly { readonly name: string; readonly origin: SkillOrigin; readonly version: number; readonly uses: number }[];
  };
  readonly tools: { readonly personalOn: number; readonly personal: number; readonly installs: number };
  /** Every persona, the organization's default, and the team workspaces a persona may be open to. */
  readonly personas: { readonly rows: readonly PersonaAdmin[]; readonly default: string; readonly teams: readonly { readonly slug: string; readonly name: string }[] };
  readonly limits: OrgLimits;
  readonly keepDays: number;
  readonly records: Records;
  /** The Desk's morning read (VAN-5042 point 13): whether it is on, what one read may cost, and how many people turned it on. */
  readonly deskRead: { readonly on: boolean; readonly usdMax: number; readonly people: number };
  /** YYYY-MM, the month the splits cover. */
  readonly month: string;
  readonly days: readonly { readonly day: string; readonly turns: number; readonly usd: number }[];
  readonly months: readonly { readonly month: string; readonly turns: number; readonly usd: number }[];
  readonly byPerson: readonly UseLine[];
  readonly byWorkspace: readonly UseLine[];
  readonly byModel: readonly UseLine[];
  /** The daily chief of staff first, then every other chat; empty when no turn ran. */
  readonly byChat: readonly ChatUse[];
  /** The old items the chief brought up in the month, and the ones its person then acted on. */
  readonly reminders: Reminded;
  /** Each skill's loads in the month. */
  readonly bySkill: readonly { readonly name: string; readonly uses: number }[];
  /** What people asked for in the month that nothing here makes, by the kind of thing, with none of their words. */
  readonly missing: readonly GapCount[];
  /** The six measures (VAN-5032), as of now, and the seat they are set beside. */
  readonly measures: readonly Measure[];
  readonly seat?: { readonly name?: string; readonly usdMonth?: number };
  readonly health: {
    readonly open: number;
    readonly working: number;
    readonly queued: number;
    /** Over the last 30 days. */
    readonly waited: number;
    readonly turns: number;
    readonly cut: number;
    readonly failed: number;
    /** Of the input tokens, the share read from the cache, 0 to 1. */
    readonly cacheShare: number;
  };
}

const n = (v: unknown): number => Number(v ?? 0);

/** A column inside the month $2 (YYYY-MM) in the zone $3, as a range an index can read. */
const inMonth = (col: string): string => `${col} >= (($2 || '-01')::timestamp at time zone $3) and ${col} < ((($2 || '-01')::date + interval '1 month')::timestamp at time zone $3)`;

async function split(ctx: AppContext, orgId: string, month: string, by: 'person' | 'workspace' | 'model'): Promise<UseLine[]> {
  const key = { person: 't.user_id', workspace: "coalesce(t.workspace_id, '')", model: 't.model' }[by];
  const name = { person: 'coalesce(max(u.display_name), max(u.email), max(u.subject))', workspace: "coalesce(max(w.name), 'No space')", model: 't.model' }[by];
  const rows = await ctx.dbRead.query<{ key: string; name: string; turns: number; tokens: string; usd: string }>(
    `select ${key} as key, ${name} as name, count(*)::int as turns, sum(t.input_tokens + t.output_tokens + t.cache_read_tokens + t.cache_write_tokens) as tokens, sum(t.cost_usd) as usd
     from sprout_turns t left join users u on u.id = t.user_id left join workspaces w on w.id = t.workspace_id
     where t.org_id = $1 and ${inMonth('t.created_at')}
     group by ${key} order by sum(t.cost_usd) desc, 1 limit 100`,
    [orgId, month, ctx.config.TIME_ZONE],
  );
  return rows.map((r) => ({ key: r.key, name: r.name, turns: r.turns, tokens: n(r.tokens), usd: n(r.usd) }));
}

/** The month's use of the daily chief of staff beside every other chat. */
async function chatSplit(ctx: AppContext, orgId: string, month: string): Promise<ChatUse[]> {
  const rows = await ctx.dbRead.query<{ chief: boolean; turns: number; people: number; tokens: string; usd: string }>(
    `select t.chief, count(*)::int as turns, count(distinct t.user_id)::int as people,
            sum(t.input_tokens + t.output_tokens + t.cache_read_tokens + t.cache_write_tokens) as tokens, sum(t.cost_usd) as usd
       from sprout_turns t where t.org_id = $1 and ${inMonth('t.created_at')} group by 1 order by 1 desc`,
    [orgId, month, ctx.config.TIME_ZONE],
  );
  return rows.map((r) => ({ key: r.chief ? 'chief' : 'other', name: r.chief ? 'Daily chief of staff' : 'Every other chat', turns: r.turns, people: r.people, tokens: n(r.tokens), usd: n(r.usd) }));
}

export async function sproutAdminData(ctx: AppContext, p: Principal, month: string): Promise<SproutAdminData> {
  const db = ctx.dbRead;
  const tz = ctx.config.TIME_ZONE;
  const since = new Date(Date.now() - 30 * DAY_MS);
  const [settings, estate, wsLayers, skills, uses, limits, keepDays, tools, installs, counts, records, readers] = await Promise.all([
    sproutSettings(db, p.orgId),
    layerVersions(db, p.orgId, ESTATE, 20),
    db.query<{ slug: string; name: string; version: number; at: Date }>("select w.slug, w.name, l.version, l.created_at as at from sprout_layers l join workspaces w on w.id = l.workspace_id where l.org_id = $1 and l.state = 'live' order by w.name", [p.orgId]),
    liveSkills(db, p.orgId),
    skillUses(db, p.orgId, since),
    orgLimits(db, ctx.config, p.orgId),
    retentionDays({ db }, p.orgId),
    personalTools(ctx, p).catch(() => ({ tools: [] })),
    liveInstalls(db, p.orgId),
    measureCounts(db, monthStart(), p.orgId),
    recordsSettings(db, p.orgId),
    db.query<{ n: number }>("select count(*)::int as n from person_prefs pp join users u on u.id = pp.user_id where u.org_id = $1 and u.disabled_at is null and pp.name = 'sprout.desk-read' and pp.value = 'true'::jsonb", [p.orgId]),
  ]);
  const [orgTeams, personaList] = await Promise.all([db.query<{ id: string; slug: string; name: string }>("select id, slug, name from workspaces where org_id = $1 and kind = 'team' and disabled_at is null order by name", [p.orgId]), personaRows(db, p.orgId)]);
  const slugOf = new Map(orgTeams.map((w) => [w.id, w.slug]));
  const personas = await Promise.all(personaList.map(async (r) => ({ name: r.name, on: r.active, teams: r.teams.map((id) => slugOf.get(id) ?? id), versions: (await layerVersions(db, p.orgId, personaLayer(r.name), 20)).map(versionOf) })));
  const teams = settings.workspaces.size ? await db.query<{ slug: string }>('select slug from workspaces where id = any($1::text[]) order by slug', [[...settings.workspaces]]) : [];
  const [days, months, byPerson, byWorkspace, byModel, byChat, reminders, bySkill, missing, health] = await Promise.all([
    db.query<{ day: string; turns: number; usd: string }>(
      `select to_char(created_at at time zone $3, 'YYYY-MM-DD') as day, count(*)::int as turns, sum(cost_usd) as usd from sprout_turns where org_id = $1 and ${inMonth('created_at')} group by 1 order by 1`,
      [p.orgId, month, tz],
    ),
    db.query<{ month: string; turns: number; usd: string }>(
      "select to_char(created_at at time zone $2, 'YYYY-MM') as month, count(*)::int as turns, sum(cost_usd) as usd from sprout_turns where org_id = $1 and created_at > now() - interval '13 months' group by 1 order by 1",
      [p.orgId, tz],
    ),
    split(ctx, p.orgId, month, 'person'),
    split(ctx, p.orgId, month, 'workspace'),
    split(ctx, p.orgId, month, 'model'),
    chatSplit(ctx, p.orgId, month),
    remindedIn(db, p.orgId, month, tz),
    db.query<{ name: string; uses: number }>(
      `select namespace || ':' || name as name, count(*)::int as uses from sprout_skill_uses where org_id = $1 and ${inMonth('created_at')} group by 1 order by 2 desc, 1 limit 100`,
      [p.orgId, month, tz],
    ),
    gapsIn(db, p.orgId, month, tz),
    db.query<{ open: number; working: number; queued: number; waited: number; turns: number; cut: number; failed: number; read: string; fresh: string }>(
      `select
         (select count(*)::int from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id where c.org_id = $1 and h.state <> 'closed') as open,
         (select count(*)::int from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id where c.org_id = $1 and h.turn is not null) as working,
         (select count(*)::int from sprout_queue q join sprout_conversations c on c.id = q.conversation_id where c.org_id = $1 and q.state = 'queued') as queued,
         (select count(*)::int from sprout_queue q join sprout_conversations c on c.id = q.conversation_id where c.org_id = $1 and q.told_at > $2) as waited,
         count(*)::int as turns,
         count(*) filter (where t.limit_hit is not null or t.outcome = 'stopped')::int as cut,
         count(*) filter (where t.outcome = 'failed')::int as failed,
         coalesce(sum(t.cache_read_tokens), 0) as read,
         coalesce(sum(t.input_tokens + t.cache_write_tokens), 0) as fresh
       from sprout_turns t where t.org_id = $1 and t.created_at > $2`,
      [p.orgId, since],
    ),
  ]);
  const h = health[0]!;
  const read = n(h.read);
  const fresh = n(h.fresh);
  const route = webRoute(ctx.config);
  return {
    credential: { configured: sproutConfigured(ctx.config), kind: ctx.config.AI_KEY_KIND, route: ctx.config.AI_BASE_URL ? new URL(ctx.config.AI_BASE_URL).host : 'api.anthropic.com', model: ctx.config.AI_MODEL ?? '' },
    lacks: LACKS.filter((l) => !(settings.web.on && !route && /web/.test(l))),
    web: { ...settings.web, ...(route ? { refused: route } : {}) },
    layers: { estate: estate.map(versionOf), workspaces: wsLayers },
    personas: { rows: personas, default: settings.persona, teams: orgTeams.map(({ slug, name }) => ({ slug, name })) },
    skills: {
      workspaces: teams.map((t) => t.slug),
      ...(settings.chief ? { chief: settings.chief } : {}),
      chiefs: skills.filter((r) => r.origin === 'estate').map(calledName),
      rows: skills.map((r) => ({ name: calledName(r), origin: r.origin, version: r.version, uses: uses.get(calledName(r)) ?? 0 })),
    },
    tools: { personalOn: tools.tools.filter((t) => t.on).length, personal: tools.tools.length, installs: installs.filter((i) => i.mode === 'live').length },
    limits,
    keepDays,
    records,
    deskRead: { on: settings.deskRead.on, usdMax: settings.deskRead.usd_max, people: readers[0]?.n ?? 0 },
    month,
    days: days.map((d) => ({ day: d.day, turns: d.turns, usd: n(d.usd) })),
    months: months.map((m) => ({ month: m.month, turns: m.turns, usd: n(m.usd) })),
    byPerson,
    byWorkspace,
    byModel,
    byChat,
    reminders,
    bySkill,
    missing,
    measures: sixMeasures(counts.get(p.orgId) ?? NO_COUNTS, settings.seat),
    ...(settings.seat ? { seat: { ...(settings.seat.name ? { name: settings.seat.name } : {}), ...(settings.seat.usd_month !== undefined ? { usdMonth: settings.seat.usd_month } : {}) } } : {}),
    health: { open: h.open, working: h.working, queued: h.queued, waited: h.waited, turns: h.turns, cut: h.cut, failed: h.failed, cacheShare: read + fresh ? read / (read + fresh) : 0 },
  };
}

/** The month's turns as CSV: a line per day, person, workspace, model, and whether it was the daily chief of staff's or another chat's. */
export async function sproutUseCsv(ctx: AppContext, orgId: string, month: string): Promise<string> {
  const rows = await ctx.dbRead.query<{ day: string; person: string; workspace: string; model: string; chat: string; turns: number; input: string; output: string; cache_read: string; cache_write: string; usd: string }>(
    `select to_char(t.created_at at time zone $3, 'YYYY-MM-DD') as day, coalesce(u.email, u.subject) as person, coalesce(w.slug, '') as workspace, t.model, case when t.chief then 'chief' else 'other' end as chat,
            count(*)::int as turns, sum(t.input_tokens) as input, sum(t.output_tokens) as output, sum(t.cache_read_tokens) as cache_read, sum(t.cache_write_tokens) as cache_write, sum(t.cost_usd) as usd
     from sprout_turns t left join users u on u.id = t.user_id left join workspaces w on w.id = t.workspace_id
     where t.org_id = $1 and ${inMonth('t.created_at')}
     group by 1, 2, 3, 4, 5 order by 1, 2, 3, 4, 5`,
    [orgId, month, ctx.config.TIME_ZONE],
  );
  const cell = (v: string | number): string => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = rows.map((r) => [r.day, r.person, r.workspace, r.model, r.chat, r.turns, n(r.input), n(r.output), n(r.cache_read), n(r.cache_write), n(r.usd).toFixed(4)].map(cell).join(','));
  return ['day,person,workspace,model,chat,turns,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,usd', ...lines].join('\n') + '\n';
}
