/**
 * The mail a space holds for its team (VAN-3163 point 2), and what ends its
 * wait. A team member ties its sender to a thing on one of the space's
 * lists, in one act: the list's own action in the catalog adds the contact,
 * in their name, and the mail is filed as a contact's is. Or they drop it,
 * and it is gone. Mail the catalog gave no answer for is tried again by the
 * hub. Nobody is ever told that a mail of theirs is held or was dropped.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { appPrincipal, isAgent } from '../auth/principal.ts';
import { normalAddress, type PersonAddress } from '../auth/address.ts';
import { audit } from '../audit.ts';
import { workspaceRole } from '../authz.ts';
import { catalogCall } from '../catalog/ask.ts';
import { addContact, holdsThing, listedLanes, listingOf, NoAnswer, thingsOn, type ListedLane, type Listing, type ListThing } from '../catalog/lane-list.ts';
import { ENDED, ENDED_WELL } from '../catalog/runs.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { maybe } from '../db/db.ts';
import { HttpError, conflict, forbidden, notFound } from '../http.ts';
import { worked } from '../service-desk/queue.ts';
import { spaceLanes } from '../tracking/lanes.ts';
import { itemOfMail, mailTitle } from '../tracking/mail-thread.ts';
import { thingHref, type ThingRef } from '../tracking/thing-ref.ts';
import { itemHref } from '../web/item-href.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { countAnswer, fileContact, MAIL_EVENT, type AnswerTaken, type MailSpace } from './answers.ts';
import { TRIED, type HeldMail, type HeldWhy } from './held-store.ts';

/** The most mails one answer lists, the one that waited longest first. */
const LISTED = 50;
/** How much of a mail's words the list shows. */
const WORDS_SHOWN = 2_000;

/** One held mail, as the team reads it. */
export interface HeldRow {
  readonly id: string;
  readonly space: { readonly slug: string; readonly name: string };
  readonly from: string;
  readonly subject: string;
  readonly words: string;
  readonly files: number;
  readonly at: string;
  readonly why: HeldWhy;
  /** The thing its sender was tied to, while the catalog has yet to add them, and the run that does it. */
  readonly tied?: { readonly href: string; readonly run?: string };
  /** The last try to add its sender ended without doing it: its page in the catalog. */
  readonly failed?: string;
}

const rowOf = (m: HeldMail & { readonly slug: string; readonly name: string }, lanes: readonly ListedLane[]): HeldRow => {
  const kind = lanes.find((l) => l.name === m.lane)?.catalog.kind;
  return {
    id: m.id,
    space: { slug: m.slug, name: m.name },
    from: m.sender,
    subject: mailTitle(m.data.subject ?? '', m.data.text) || 'No subject',
    words: (m.data.thread?.text ?? m.data.text).trim().slice(0, WORDS_SHOWN),
    files: m.data.files.filter((f) => !f.quoted).length,
    at: m.at.toISOString(),
    why: m.why,
    ...(m.run && m.thing && kind ? { tied: { href: thingHref({ kind, key: m.thing }), ...(m.run_link ? { run: m.run_link } : {}) } } : {}),
    ...(!m.run && m.run_link ? { failed: m.run_link } : {}),
  };
};

/** Whether the caller is of the space's team: they write it, or work its desk. */
const ofTeam = async (ctx: AppContext, p: Principal, workspaceId: string): Promise<boolean> => (await worked(ctx, p)).some((d) => d.id === workspaceId) || (await workspaceRole(ctx.db, p, workspaceId)) === 'author';

/** The lanes of a space that lists hold, while it is in service. */
const lanesOf = async (ctx: AppContext, workspaceId: string): Promise<readonly ListedLane[]> => listedLanes(spaceLanes(await workspaceById(ctx.db, workspaceId)));

/** The mail held for one space, or for every desk the caller works. */
export async function heldMail(ctx: AppContext, p: Principal, slug?: string): Promise<{ readonly mail: readonly HeldRow[]; readonly more: number }> {
  let spaces: string[];
  if (slug === undefined) spaces = (await worked(ctx, p)).map((d) => d.id);
  else {
    const ws = await maybe<{ id: string }>(ctx.dbRead, 'select id from workspaces where org_id = $1 and slug = $2 and disabled_at is null', [p.orgId, slug]);
    if (!ws || !(await ofTeam(ctx, p, ws.id))) throw notFound('space');
    spaces = [ws.id];
  }
  if (!spaces.length) return { mail: [], more: 0 };
  const rows = await ctx.dbRead.query<HeldMail & { slug: string; name: string; total: number }>('select h.*, w.slug, w.name, count(*) over ()::int as total from held_mails h join workspaces w on w.id = h.workspace_id and w.disabled_at is null where h.workspace_id = any($1::text[]) order by h.at, h.id limit $2', [spaces, LISTED]);
  const lanes = new Map(await Promise.all([...new Set(rows.map((r) => r.workspace_id))].map(async (id) => [id, await lanesOf(ctx, id)] as const)));
  return { mail: rows.map((r) => rowOf(r, lanes.get(r.workspace_id)!)), more: (rows[0]?.total ?? 0) - rows.length };
}

/** A held mail as the team's own act names it; one who is not of the team learns nothing of it. */
async function heldFor(ctx: AppContext, p: Principal, id: string): Promise<HeldMail> {
  const row = await maybe<HeldMail>(ctx.db, 'select h.* from held_mails h join workspaces w on w.id = h.workspace_id and w.disabled_at is null where h.id = $1 and h.org_id = $2', [id, p.orgId]);
  if (!row || !(await ofTeam(ctx, p, row.workspace_id))) throw new HttpError(404, 'That mail waits no more: somebody filed it or dropped it.');
  return row;
}

/** Who a sender belongs to is a person's word: an agent and a token that acts for itself read the list and change nothing. */
function requirePerson(p: Principal): void {
  if (isAgent(p) || p.token?.kind === 'automation') throw forbidden('only a person of the team says who a sender belongs to, or drops their mail; ask yours');
}

/** The things on the space's lists a person may tie a held mail to, by the words in their names. */
export async function thingsFor(ctx: AppContext, p: Principal, id: string, q: string): Promise<readonly ListThing[]> {
  return thingsOn(ctx, p, await lanesOf(ctx, (await heldFor(ctx, p, id)).workspace_id), q);
}

/** What a tie did: the request its mail became, or that the catalog has yet to add the contact. */
export type Tied = { readonly key: string; readonly href: string } | { readonly waits: string; readonly link?: string };

/** Files one held mail as it would have been filed the day it came; undefined where nobody knows its sender yet. */
async function file(ctx: AppContext, m: HeldMail, ws: MailSpace, listing: Listing | undefined, how: 'tied' | 'answered'): Promise<AnswerTaken | undefined> {
  // Someone of the desk brought it from the mailbox it came to while it waited.
  const brought = m.data.thread?.id ? await itemOfMail(ctx.db, m.org_id, [m.data.thread.id]) : undefined;
  const key = brought && (await maybe<{ key: string }>(ctx.db, 'select key from item_rows where id = $1', [brought]))?.key;
  const took: AnswerTaken | undefined = key ? { event: 'taken', key } : await fileContact(ctx, appPrincipal(m.org_id, m.client), m.client, { id: m.event_id, source: m.source, type: MAIL_EVENT }, m.data, m.sender as PersonAddress, ws, listing, m.cut);
  if (!took || took.event === 'held') return undefined;
  // Two that file it at once file one request, and it is counted once.
  const gone = await ctx.db.query('delete from held_mails where id = $1 returning id', [m.id]);
  if (gone.length) countAnswer(ctx, 'mail', took.event, took.event === 'taken' ? how : took.reason, { client: m.client, event: m.event_id, ...(took.event === 'taken' ? { key: took.key } : {}) });
  return took;
}

/** Everything held from one sender in a space, the first they wrote first, so a later one finds the thread of an earlier. */
const ofSender = (ctx: AppContext, m: Pick<HeldMail, 'workspace_id' | 'sender'>): Promise<HeldMail[]> => ctx.db.query<HeldMail>('select * from held_mails where workspace_id = $1 and sender = $2 order by at, id', [m.workspace_id, m.sender]);

const spaceOf = (ctx: AppContext, id: string): Promise<MailSpace | undefined> => maybe<MailSpace>(ctx.db, 'select id, slug, name from workspaces where id = $1 and disabled_at is null', [id]);

const tiedTo = (lane: string, thing: ThingRef, also: Listing | undefined): Listing => ({ lane: also?.lane ?? lane, things: [thing, ...(also?.things ?? []).filter((t) => t.kind !== thing.kind || t.key !== thing.key)] });

/** Ties a held mail's sender to a thing on one of the space's lists, and files what they sent. */
export async function tieMail(ctx: AppContext, p: Principal, by: string, id: string, to: { readonly lane?: string | undefined; readonly key: string }): Promise<Tied> {
  requirePerson(p);
  const m = await heldFor(ctx, p, id);
  const lanes = await lanesOf(ctx, m.workspace_id);
  const lane = to.lane === undefined && lanes.length === 1 ? lanes[0] : lanes.find((l) => l.name === to.lane);
  if (!lane) throw new HttpError(404, to.lane === undefined ? 'say which group the thing is on the list of' : `no list in the catalog holds a group called ${to.lane} here`);
  const thing = { kind: lane.catalog.kind, key: to.key };
  if (!(await holdsThing(ctx, p, lane, to.key))) throw new HttpError(404, 'The catalog shows you no such thing on that list.');
  const now = await listingOf(ctx, m.org_id, lanes, m.sender).catch((err: unknown) => {
    if (err instanceof NoAnswer) throw new HttpError(502, `The catalog did not answer, so nothing changed: ${err.message}. Try again in a minute.`);
    throw err;
  });
  if (!now?.things.some((t) => t.kind === thing.kind && t.key === thing.key)) {
    const ran = await addContact(ctx, p, lane.catalog, to.key, m.sender, `held-mail:${m.id}:${m.tries}:${to.key}`);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'held-mail.tie', surface: p.surface, target: `workspace:${m.workspace_id}`, details: { mail: m.id, lane: lane.name, thing: `${thing.kind}:${thing.key}`, run: ran.run, state: ran.state } });
    if (ENDED.has(ran.state) && !ENDED_WELL.has(ran.state)) {
      await ctx.db.query('update held_mails set tries = tries + 1, run = null, run_link = $2 where id = $1', [m.id, ran.link ?? null]);
      throw conflict(`The catalog did not add ${m.sender}: ${ran.message}`);
    }
    if (!ENDED.has(ran.state)) {
      await ctx.db.query('update held_mails set lane = $3, thing = $4, tied_by = $5, run = $6, run_link = $7 where workspace_id = $1 and sender = $2', [m.workspace_id, m.sender, lane.name, to.key, p.userId, ran.run, ran.link ?? null]);
      return { waits: ran.message, ...(ran.link ? { link: ran.link } : {}) };
    }
  }
  const ws = (await spaceOf(ctx, m.workspace_id))!;
  let mine: AnswerTaken | undefined;
  for (const one of await ofSender(ctx, m)) {
    const took = await file(ctx, one, ws, tiedTo(lane.name, thing, now), 'tied');
    if (one.id === m.id) mine = took;
  }
  if (mine?.event !== 'taken') throw conflict(`${m.sender} is turned off here, so nothing of theirs is filed.`);
  const at = (await maybe<{ slug: string }>(ctx.db, 'select w.slug from item_rows i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = $2', [p.orgId, mine.key]))!;
  return { key: mine.key, href: itemHref(at.slug, mine.key) };
}

/** Drops a held mail: its row is gone, and its sender hears nothing. */
export async function dropMail(ctx: AppContext, p: Principal, by: string, id: string): Promise<void> {
  requirePerson(p);
  const m = await heldFor(ctx, p, id);
  if (!(await ctx.db.query('delete from held_mails where id = $1 returning id', [m.id])).length) return;
  countAnswer(ctx, 'mail', 'dropped', 'team', { client: m.client, event: m.event_id });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'held-mail.drop', surface: p.surface, target: `workspace:${m.workspace_id}`, details: { mail: m.id } });
}

/** How the run that adds a tied sender stands, read as whoever tied them; undefined where the catalog does not show it. */
async function runState(ctx: AppContext, m: HeldMail): Promise<string | undefined> {
  const setting = catalogAsk(ctx.config);
  const who = m.tied_by ? await maybe<{ email: string | null }>(ctx.db, 'select email from users where id = $1', [m.tied_by]) : undefined;
  if (!setting || !who?.email || !m.run) return undefined;
  const run = (await catalogCall(ctx, m.org_id, setting, 'GET', `/v1/action-runs/${encodeURIComponent(m.run)}?for=${encodeURIComponent(who.email)}`).catch(() => undefined)) as { state?: unknown } | undefined;
  return typeof run?.state === 'string' ? run.state : undefined;
}

/**
 * Tries again what waits on the catalog: mail it gave no answer for, and
 * mail whose sender a team member tied. One sender is asked about once, and
 * a catalog that does not answer ends the pass until the next. A sender no
 * list knows, and nobody tied, is the team's to say.
 */
export async function fileAnswered(ctx: AppContext, orgId: string): Promise<void> {
  const due = await ctx.db.query<HeldMail>(`select distinct on (workspace_id, sender) * from held_mails where org_id = $1 and ${TRIED} order by workspace_id, sender, run nulls last, at`, [orgId]);
  let filed = 0;
  for (const m of due) {
    const [ws, lanes] = await Promise.all([spaceOf(ctx, m.workspace_id), lanesOf(ctx, m.workspace_id)]);
    if (!ws || !lanes.length || !normalAddress(m.sender)) continue;
    let listing: Listing | undefined;
    try {
      listing = await listingOf(ctx, orgId, lanes, m.sender);
    } catch (err) {
      if (!(err instanceof NoAnswer)) throw err;
      ctx.log.warn('events.mail.unanswered', { orgId, waits: due.length, filed, error: err.message });
      return;
    }
    const state = m.run ? await runState(ctx, m) : undefined;
    const lane = lanes.find((l) => l.name === m.lane);
    if (state && ENDED_WELL.has(state) && lane && m.thing) listing = tiedTo(lane.name, { kind: lane.catalog.kind, key: m.thing }, listing);
    else if (state && ENDED.has(state)) await ctx.db.query('update held_mails set tries = tries + 1, run = null where workspace_id = $1 and sender = $2 and run is not null', [m.workspace_id, m.sender]);
    else if (m.run && !listing) continue;
    for (const one of await ofSender(ctx, m)) {
      try {
        if (await file(ctx, one, ws, listing, m.run ? 'tied' : 'answered')) filed++;
        else await ctx.db.query("update held_mails set why = 'unknown' where id = $1", [one.id]);
      } catch (err) {
        // What the space's own rules refuse stays on the list, where the team sees it.
        if (!(err instanceof HttpError) || err.status >= 500) throw err;
        ctx.log.warn('events.mail.refused', { orgId, mail: one.id, status: err.status, error: err.message });
      }
    }
  }
  if (filed) ctx.log.info('events.mail.filed', { orgId, filed });
}
