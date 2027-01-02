/**
 * Who works a service desk (VAN-5108). A space keeps a desk once it names
 * someone who works its requests or runs it. Its owner names people and
 * teams, each with one standing: an agent works the queue, a manager runs
 * the desk, and a reader reads its numbers. A person holds the highest of
 * their own standing and their teams'.
 *
 * A standing is no grant. An agent and a manager read and work the
 * space's requests, whole; its documents, its other work, and its records
 * stay closed to them, and so does everything else to a reader.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { requireWorkspace } from '../authz.ts';
import { subjectOf } from '../auth/subjects.ts';
import { randomId } from '../crypto.ts';
import { badRequest, forbidden } from '../http.ts';
import { shared } from '../shared/held.ts';
import { givesStarts } from '../starters.ts';
import { jobKindOf } from '../tracking/kinds.ts';

export type Standing = 'agent' | 'manager' | 'reader';

/** The most people and teams one change names. */
export const DESK_MAX = 50;
/** The most phone queues one desk names. */
export const PHONES_MAX = 20;

const RANK: Readonly<Record<Standing, number>> = { reader: 0, agent: 1, manager: 2 };

/** A desk, and how the reader stands on it. */
export interface MyDesk {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly standing: Standing;
  /** Somebody put the reader on it, or a team of theirs; an admin who is there through their role alone was not named. */
  readonly named?: true;
}

/** A standing as an access review names it. */
export type DeskRole = `desk ${Standing}`;

export interface RosterRow {
  readonly workspace_id: string;
  readonly slug: string;
  readonly name: string;
  readonly kind: 'user' | 'team';
  readonly id: string;
  readonly standing: Standing;
  readonly origin: 'hand' | 'role';
}

/** Every desk in service and who is named on it, by the desk's name. An area that holds a space's protected work keeps none. */
export const rosters = (db: Db, orgId: string): Promise<readonly RosterRow[]> =>
  shared(db, orgId, ['reach', 'spaces'], 'desk-rosters', () =>
    db.query<RosterRow>(
      `select d.workspace_id, w.slug, w.name, d.subject_kind as kind, d.subject_id as id, d.standing, d.origin from desk_people d join workspaces w on w.id = d.workspace_id
        where d.org_id = $1 and w.disabled_at is null and w.kind = 'team' and exists (select 1 from desk_people x where x.workspace_id = d.workspace_id and x.standing <> 'reader')
        order by w.name, w.slug`,
      [orgId],
    ),
  );

/** Whether a space keeps a desk now: its requests wait in a queue for someone to take them. */
export const keepsDesk = async (db: Db, orgId: string, workspaceId: string): Promise<boolean> => (await rosters(db, orgId)).some((r) => r.workspace_id === workspaceId);

/** The desks a person stands on, by name. An app, a rule, a connector, and a token that acts for itself stand on none. */
export async function desksOf(db: Db, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds' | 'token' | 'module' | 'rule' | 'connector'>): Promise<readonly MyDesk[]> {
  if (p.token?.kind === 'automation' || p.module || p.rule || p.connector) return [];
  const mine = new Map<string, MyDesk>();
  for (const r of await rosters(db, p.orgId)) {
    if (r.kind === 'user' ? r.id !== p.userId : !p.teamIds.includes(r.id)) continue;
    const had = mine.get(r.workspace_id);
    const standing = had && RANK[had.standing] >= RANK[r.standing] ? had.standing : r.standing;
    mine.set(r.workspace_id, { id: r.workspace_id, slug: r.slug, name: r.name, standing, ...(had?.named || r.origin === 'hand' ? { named: true as const } : {}) });
  }
  return [...mine.values()];
}

/** Whether this standing works the queue: its tickets, its calls, and its people. */
export const works = (d: Pick<MyDesk, 'standing'>): boolean => d.standing !== 'reader';

/** Whether Vantage opens on the Desk for the reader until they pick a page: they work a desk somebody named them on. */
export const startsAtDesk = (desks: readonly MyDesk[]): boolean => desks.some((d) => works(d) && d.named);

export interface DeskChange {
  readonly agents?: readonly string[] | undefined;
  readonly managers?: readonly string[] | undefined;
  readonly readers?: readonly string[] | undefined;
  readonly remove?: readonly string[] | undefined;
  /** The phone queues whose missed calls are this desk's, by the catalog's key: the whole list, in place of the one before. */
  readonly phones?: readonly string[] | undefined;
}

/** One person or team on a desk, as its settings and an access review list them. */
export interface DeskPerson {
  readonly kind: 'user' | 'team';
  readonly id: string;
  readonly name: string;
  /** Their address, or `team:<slug>`: what a change names. */
  readonly ref: string;
  readonly standing: Standing;
}

/** Everyone a desk names, its managers first. */
export async function deskPeople(db: Db, workspaceId: string): Promise<DeskPerson[]> {
  return db.query<DeskPerson>(
    `select d.subject_kind as kind, d.subject_id as id, coalesce(u.display_name, u.email, t.name, d.subject_id) as name, coalesce(u.email, 'team:' || t.slug, d.subject_id) as ref, d.standing
       from desk_people d left join users u on d.subject_kind = 'user' and u.id = d.subject_id left join teams t on d.subject_kind = 'team' and t.id = d.subject_id
      where d.workspace_id = $1 order by array_position(array['manager', 'agent', 'reader'], d.standing), name`,
    [workspaceId],
  );
}

/** Someone who works or runs a desk, by every address of theirs. */
export interface Staff {
  readonly id: string;
  readonly addresses: readonly string[];
  /** The desks they work or run, by space. */
  readonly desks: readonly string[];
}

/** Everyone who works or runs these desks, themselves or through a team. */
export async function staffOf(db: Db, workspaceIds: readonly string[]): Promise<readonly Staff[]> {
  return db.query<Staff>(
    `with s as (
       select d.workspace_id, d.subject_id as id from desk_people d where d.workspace_id = any($1::text[]) and d.standing <> 'reader' and d.subject_kind = 'user'
       union select d.workspace_id, m.user_id from desk_people d join team_members m on m.team_id = d.subject_id where d.workspace_id = any($1::text[]) and d.standing <> 'reader' and d.subject_kind = 'team')
     select u.id, array_agg(distinct s.workspace_id) as desks, coalesce((select array_agg(a.address order by a.learned_at, a.address) from person_addresses a where a.user_id = u.id and a.address like '%@%' and a.address not like '%:%'), '{}') as addresses
       from s join users u on u.id = s.id and u.disabled_at is null group by u.id order by u.id`,
    [[...workspaceIds]],
  );
}

/** Names who works, runs, and reads a space's desk, or takes them off: its owner or a Platform admin only. Someone named again moves to the new standing. */
export async function setDesk(ctx: AppContext, p: Principal, by: string, slug: string, input: DeskChange): Promise<{ readonly slug: string; readonly people: readonly DeskPerson[] }> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer', { over: 'membership' });
  if (!givesStarts(p, ws)) throw forbidden(`only the owner of ${ws.slug} and Platform admins say who works its desk`);
  if (ws.kind !== 'team') throw badRequest(`${ws.slug} is not a team's space, and only a team keeps a service desk`);
  const named: readonly (readonly [Standing | undefined, readonly string[]])[] = [['manager', input.managers ?? []], ['agent', input.agents ?? []], ['reader', input.readers ?? []], [undefined, input.remove ?? []]];
  const refs = named.flatMap(([, list]) => list);
  if (!refs.length && !input.phones) throw badRequest('name who works the desk, runs it, or reads its numbers, or who no longer does: a person by email, or team:<slug>');
  if (new Set(refs).size !== refs.length) throw badRequest('name each person or team once: they hold one standing on a desk');
  if (!(await jobKindOf(ctx.db, p.orgId, { slug: ws.slug }, 'request'))) throw badRequest(`${ws.slug} takes no requests yet, so it has no desk; add a request type to it first`);
  const phones = input.phones ? [...new Set(input.phones)] : undefined;
  await ctx.db.transaction(async (tx) => {
    if (phones) await tx.query("update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{phones}', $2::jsonb) where id = $1", [ws.id, JSON.stringify(phones)]);
    for (const [standing, list] of named) {
      for (const ref of list) {
        const s = await subjectOf(tx, p.orgId, ref, 'ask them to sign in first');
        if (!standing) await tx.query('delete from desk_people where workspace_id = $1 and subject_kind = $2 and subject_id = $3', [ws.id, s.kind, s.id]);
        else
          await tx.query(
            'insert into desk_people (id, org_id, workspace_id, subject_kind, subject_id, standing) values ($1, $2, $3, $4, $5, $6) on conflict (workspace_id, subject_kind, subject_id) do update set standing = excluded.standing, origin = excluded.origin where (desk_people.standing, desk_people.origin) is distinct from (excluded.standing, excluded.origin)',
            [randomId(), p.orgId, ws.id, s.kind, s.id, standing],
          );
      }
    }
    await audit(tx, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.desk', surface: p.surface, target: `workspace:${ws.id}`, details: { agents: input.agents ?? [], managers: input.managers ?? [], readers: input.readers ?? [], removed: input.remove ?? [], ...(phones ? { phones } : {}) } });
  });
  return { slug: ws.slug, people: await deskPeople(ctx.db, ws.id) };
}
