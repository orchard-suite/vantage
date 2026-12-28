/**
 * What the Agents page knows of the reader's own agents past their cards:
 * what each one is (a computer signed in to Vantage, an app, or one of
 * Vantage's helpers), what it can touch, and whether it looks unused.
 * The page suggests; only its person removes one.
 */
import type { AppContext } from '../context.ts';
import type { Principal, TokenKind, TokenScope } from '../auth/principal.ts';
import { unnamed } from '../auth/agents.ts';
import { calendarDay, dayOf } from '../day.ts';
import { shippedJob } from '../jobs/shipped.ts';
import { sproutSettings } from '../sprout/settings.ts';
import type { AgentCard } from './agents.ts';
import { helperJobs, type HelperJob } from './helper-jobs.ts';

const DAY = 86_400_000;
/** An agent nobody heard from for this long looks unused. */
export const QUIET_DAYS = 30;
/** How long the older of two agents by one name stays silent before the newer one took its place. */
const REPLACED_DAYS = 7;

/** How long a new helper's job may stay off before the helper looks unused. */
const SETTLES_DAYS = 7;
/** The most letters of what an app is that its row shows. */
const ABOUT_MAX = 80;
/** Fewer letters than this before a comma say too little to stop at. */
const ABOUT_MIN = 20;

export type AgentKind = 'computer' | 'app' | 'helper';

export interface AgentFacts {
  readonly kind: AgentKind;
  /** What a person calls it: the computer it runs on, or its own name. */
  readonly title: string;
  /** The hub made its name from an app's id: what the id is, so its person can name it. */
  readonly appId: string | null;
  /** What the app is, in a few words, once the catalog says. */
  readonly about: string | null;
  /** Its key's name, for an app a key signs in. */
  readonly key: string | null;
  /** What it can touch, in plain words. */
  readonly reach: string;
  /** What a helper does. */
  readonly does: string | null;
  /** A helper that works for a space, not for the reader (VAN-3082): on how many spaces. Null for every other agent. */
  readonly spaces: number | null;
  /** When a helper last ran its job for the reader, or a space's; null for one that has no run on record. */
  readonly ran: string | null;
  /** The program its newest session on that computer runs in, once one said. */
  readonly program: string | null;
  /** It comes through the company sign-in: disconnecting it here does not stop it from coming back. */
  readonly signIn: boolean;
  /** Why it looks unused, or null. */
  readonly unused: string | null;
}

interface Row {
  readonly id: string;
  readonly template: string | null;
  /** Its template runs as a job, as the catalog says. */
  readonly template_job: boolean | null;
  readonly about: string | null;
  readonly kept: boolean;
  readonly held: boolean;
  readonly live: boolean;
  readonly granted: boolean;
  readonly token: string | null;
  readonly token_kind: TokenKind | null;
  readonly scope: TokenScope | null;
}

/** One agent as the unused rules read it. */
export interface Seen {
  readonly id: string;
  readonly name: string;
  readonly host: string | null;
  readonly since: string;
  readonly called: string | null;
  readonly kind: AgentKind;
  /** A key made by hand signs it in, so two by one name are two keys, each with its own use. */
  readonly keyed: boolean;
  readonly busy: boolean;
  readonly kept: boolean;
  /** Its sign-in ended: every key and grant it had is over. */
  readonly ended: boolean;
  readonly signIn: boolean;
  /** A helper whose job is on nowhere: why, and when the job last ran. */
  readonly jobOff: { readonly why: string; readonly ran: string | null } | null;
}

/** Why an agent looks unused: its sign-in ended, a newer one took its place, its job is off, or nobody heard from it for a month. Null when it does not, when it holds work, or when its person kept it. */
export function unusedWhy(a: Seen, all: readonly Seen[], now: number = Date.now()): string | null {
  if (a.kept || a.busy) return null;
  const last = a.called ? `Last used ${calendarDay(dayOf(a.called), dayOf(now))}.` : 'Never used.';
  if (a.ended) return `Its sign-in has ended. ${last}`;
  const heard = Date.parse(a.called ?? a.since);
  const newer = all.some((b) => b.id !== a.id && !b.ended && b.name === a.name && b.host === a.host && !b.keyed && Date.parse(b.since) > Date.parse(a.since) && heard < Date.parse(b.since) + DAY);
  if (newer && now - heard > REPLACED_DAYS * DAY) return `A newer ${a.name} took its place. ${last}`;
  // A key made for a job is made before the job is turned on.
  if (a.jobOff && now - Date.parse(a.since) > SETTLES_DAYS * DAY) {
    // Its key's last call is no run: a runtime tries every key it holds.
    const { ran } = a.jobOff;
    return `${a.jobOff.why} ${a.signIn ? 'It comes back by itself if you turn the job on.' : 'To use it again, make it a new key.'} ${ran ? `Last ran ${calendarDay(dayOf(ran), dayOf(now))}.` : 'It has no run on record.'}`;
  }
  // A helper runs when its job has work, and one of the company sign-in may have called before the hub wrote its calls down.
  if (a.kind === 'helper' || (a.signIn && !a.called)) return null;
  return now - heard > QUIET_DAYS * DAY ? `Nobody heard from it for ${QUIET_DAYS} days. ${last}` : null;
}

/** What an app is, short enough for its row: the first sentence, or its first clause. */
export function aboutText(s: string | null): string | null {
  const first = s?.split(/(?<=[.!?])\s/)[0]?.replace(/[.!?]$/, '').trim();
  if (!first) return null;
  if (first.length <= ABOUT_MAX) return first;
  const comma = first.indexOf(',', ABOUT_MIN);
  return comma > 0 && comma <= ABOUT_MAX ? first.slice(0, comma) : `${first.slice(0, first.lastIndexOf(' ', ABOUT_MAX))}…`;
}

function reachText(kind: TokenKind | null, scope: TokenScope | null, names: ReadonlyMap<string, string>): string {
  if (!scope || kind !== 'automation') return 'Can do everything you can';
  const can = scope.role === 'author' ? 'Can change' : 'Can read';
  if (scope.reach === 'installs') return `${can} the spaces its job is on`;
  if (scope.reach === 'estate') return `${can} the whole organization`;
  if (scope.reach === 'maker') return `${can} every space you are in`;
  const ids = scope.workspaceIds ?? (scope.workspaceId ? [scope.workspaceId] : []);
  return ids.length === 1 ? `${can} ${names.get(ids[0]!) ?? 'one space'}` : `${can} ${ids.length} spaces`;
}

/** What a session's seat calls the program it runs in, as people know it. */
const PROGRAM: Readonly<Record<string, string>> = { claude: 'Claude Code', codex: 'Codex', t3: 'T3 Code' };

const here = (host: string): boolean => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

/** The facts of the reader's own agents, by id. */
export async function agentFacts(ctx: AppContext, p: Principal, cards: readonly AgentCard[]): Promise<ReadonlyMap<string, AgentFacts>> {
  const mine = cards.filter((c) => c.person.id === p.userId);
  if (!mine.length) return new Map();
  const [rows, jobs, sprout, programs] = await Promise.all([
    ctx.dbRead.query<Row>(
      `select a.id, a.template, a.template_job, a.about, a.kept_at is not null as kept,
              t.id is not null or exists (select 1 from oauth_grants g where g.agent_id = a.id) as held,
              exists (select 1 from tokens x where x.agent_id = a.id and x.grant_id is null and x.revoked_at is null and (x.expires_at is null or x.expires_at > now()))
                or exists (select 1 from oauth_grants g where g.agent_id = a.id and g.revoked_at is null and g.refresh_expires_at > now()) as live,
              exists (select 1 from oauth_grants g where g.agent_id = a.id) as granted,
              t.name as token, t.kind as token_kind, t.scope
         from agents a left join lateral (select x.* from tokens x where x.agent_id = a.id order by x.revoked_at is null desc, x.created_at desc limit 1) t on true
        where a.id = any($1::text[])`,
      [mine.map((c) => c.id)],
    ),
    // A job's run is the runtime's: it reaches the Floor only when its agent works on items, so the fire that sent it is its record, as in Your jobs.
    helperJobs(ctx.dbRead, p.orgId, p.userId),
    sproutSettings(ctx.db, p.orgId),
    ctx.dbRead.query<{ agent: string; app: string }>("select distinct on (agent_id) agent_id as agent, seat ->> 'app' as app from runs where org_id = $1 and agent_id = any($2::text[]) and seat ? 'app' order by agent_id, last_at desc", [p.orgId, mine.filter((c) => c.host).map((c) => c.id)]),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const programOf = new Map(programs.map((x) => [x.agent, PROGRAM[x.app] ?? x.app]));
  const ids = [...new Set(rows.flatMap((r) => r.scope?.workspaceIds ?? (r.scope?.workspaceId ? [r.scope.workspaceId] : [])))];
  const names = new Map((ids.length ? await ctx.dbRead.query<{ id: string; name: string }>('select id, name from workspaces where org_id = $1 and id = any($2::text[])', [p.orgId, ids]) : []).map((w) => [w.id, w.name]));
  // An app that one key signs in stays with its other keys, on whatever machine one of them runs.
  const keyed = new Set(mine.filter((c) => byId.get(c.id)?.token_kind === 'automation').map((c) => c.name));

  const signIn = (c: AgentCard, r: Row): boolean => !r.held && !c.host && c.client !== 'token' && !c.client.startsWith('token:');
  const kindOf = (c: AgentCard, r: Row): AgentKind => {
    if (r.scope?.reach === 'installs' || r.template) return 'helper';
    if (signIn(c, r) && (jobs.has(c.name) || shippedJob(c.name))) return 'helper';
    if (c.host && !keyed.has(c.name) && (!r.granted || here(c.host))) return 'computer';
    return 'app';
  };
  /** What a helper's job is to the reader; null for one that has no job, as Sprout and a builder. */
  const jobOf = (c: AgentCard, r: Row): HelperJob | null => {
    const name = r.template || c.name;
    const byKey = r.scope?.reach === 'installs';
    if (kindOf(c, r) !== 'helper') return null;
    return jobs.get(name) ?? (byKey || r.template_job || shippedJob(name) ? { personal: byKey ? false : shippedJob(name)?.runs !== 'workspace', on: false, turnedOff: false, spaces: 0, ran: null } : null);
  };
  const lastOf = (...at: (string | null | undefined)[]): string | null => at.flatMap((x) => x ?? []).sort().at(-1) ?? null;
  const offOf = (j: HelperJob | null, run: string | null): Seen['jobOff'] => (!j || j.on ? null : { why: !j.personal ? 'No space has its job on.' : j.turnedOff ? 'You turned its job off.' : 'Its job is not on for you.', ran: lastOf(j.ran, run) });
  const seen = mine.flatMap((c): Seen[] => {
    const r = byId.get(c.id);
    if (!r) return [];
    const s = signIn(c, r);
    return [{ id: c.id, name: c.name, host: c.host, since: c.since, called: c.lastCalled, kind: kindOf(c, r), keyed: r.token_kind === 'automation' && r.scope?.reach !== 'installs', busy: c.working > 0 || c.holds.length > 0, kept: r.kept, ended: !s && !r.live, signIn: s, jobOff: offOf(jobOf(c, r), c.lastRun) }];
  });
  return new Map(
    mine.flatMap((c): [string, AgentFacts][] => {
      const r = byId.get(c.id);
      const s = seen.find((x) => x.id === c.id);
      if (!r || !s) return [];
      const job = jobOf(c, r);
      const does = shippedJob(r.template || c.name)?.does ?? (r.template && r.template === sprout.hostTemplate ? 'Answers you in chat' : job ? (job.personal ? 'Runs a job for you' : 'Runs a job') : 'Builds work you start');
      const bare = c.name === unnamed(c.client);
      return [[c.id, {
        kind: s.kind,
        title: bare ? 'App with no name' : s.kind === 'computer' && c.host && !here(c.host) ? c.host : c.name,
        appId: bare ? c.client : null,
        about: s.kind === 'app' ? aboutText(r.about) : null,
        key: r.granted ? null : r.token,
        reach: s.ended ? 'Its sign-in has ended' : reachText(r.token_kind, r.scope, names),
        does: s.kind === 'helper' ? does : null,
        spaces: job && !job.personal ? job.spaces : null,
        ran: s.kind === 'helper' ? lastOf(job?.ran, c.lastRun) : null,
        program: programOf.get(c.id) ?? null,
        signIn: s.signIn,
        unused: unusedWhy(s, seen),
      }]];
    }),
  );
}
