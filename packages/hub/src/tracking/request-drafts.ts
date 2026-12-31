/**
 * The requests a person keeps as drafts (VAN-3155 point 14): written on a
 * space's request form, private to them, and filed by one press. Every query
 * here is bounded by the person's own id. Sending is a put like any other, so
 * who may file, what a type asks, and every refusal are the request's own; a
 * refused draft stays as it was. A sent draft keeps no words: it is the link
 * to the request it became.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { forbidden, HttpError } from '../http.ts';
import { kindToFile } from './projects.ts';
import { requestDoor } from './request-door.ts';
import type { LabelValue } from './state.ts';
import { put } from './write.ts';

/** The most drafts one person keeps unsent. */
const DRAFTS_MOST = 100;
/** How long a sent draft stays in the list, and the most it shows. */
const SENT_SHOWN_DAYS = 30;
const SENT_SHOWN = 10;

/** A draft as the form holds it: a title, and whatever else is written so far. */
export const DraftBody = z
  .object({
    kind: z.string().min(1).max(200),
    title: z.string().trim().min(1, 'a draft needs a title, so you can find it again').max(200),
    body: z.string().max(20_000).optional(),
    labels: z.record(z.string().max(64), z.union([z.string().max(4_000), z.number()])).refine((l) => Object.keys(l).length <= 40, 'at most 40 labels').optional(),
    private: z.boolean().optional(),
    for: z.string().max(254).optional(),
    about: z.array(z.string().min(3).max(500)).max(20).optional(),
  })
  .strict();
export type DraftBody = z.infer<typeof DraftBody>;

/** A draft its person has not sent. */
export interface RequestDraft {
  readonly id: string;
  /** The kind it files, and the space that takes it. */
  readonly kind: string;
  readonly workspace: string;
  readonly space: string;
  readonly title: string;
  readonly body: string;
  readonly labels: Readonly<Record<string, LabelValue>>;
  readonly private?: boolean;
  /** Who asked, when it is written for someone else. */
  readonly for?: string;
  /** The things of the catalog it is about, as its links will name them. */
  readonly about?: readonly string[];
  readonly edited: string;
}

/** A draft that was sent: the request it became. */
export interface SentRef {
  readonly id: string;
  readonly key: string;
  readonly workspace: string;
  readonly sent: string;
}

interface DraftRow {
  readonly id: string;
  readonly kind: string;
  readonly slug: string;
  readonly space: string;
  readonly title: string;
  readonly body: string;
  readonly labels: Record<string, LabelValue>;
  readonly private: boolean | null;
  readonly for_email: string | null;
  readonly about: readonly string[] | null;
  readonly updated_at: Date;
}

const DRAFT = `select d.id, k.address as kind, w.slug, w.name as space, d.title, d.body, d.labels, d.private, d.for_email, d.about, d.updated_at
  from request_drafts d join item_kinds k on k.id = d.kind_id join workspaces w on w.id = k.workspace_id`;

const draftOf = (r: DraftRow): RequestDraft => ({ id: r.id, kind: r.kind, workspace: r.slug, space: r.space, title: r.title, body: r.body, labels: r.labels, ...(r.private !== null ? { private: r.private } : {}), ...(r.for_email ? { for: r.for_email } : {}), ...(r.about?.length ? { about: r.about } : {}), edited: new Date(r.updated_at).toISOString() });

/** Drafts are a person's: an app or an automation has none. */
const isPerson = (p: Principal): boolean => !p.module && p.token?.kind !== 'automation';
function requirePerson(p: Principal): void {
  if (!isPerson(p)) throw forbidden('drafts are a person\'s own: sign in as the person, or file the request');
}

const gone = (): HttpError => new HttpError(404, 'you have no such draft');

/** The person's unsent drafts, the last written first. */
export async function draftsOf(ctx: AppContext, p: Principal): Promise<RequestDraft[]> {
  if (!isPerson(p)) return [];
  return (await ctx.db.query<DraftRow>(`${DRAFT} where d.user_id = $1 and d.org_id = $2 and d.item_id is null order by d.updated_at desc, d.id limit ${DRAFTS_MOST}`, [p.userId, p.orgId])).map(draftOf);
}

/** The drafts they sent lately, newest first, each as the request it became; one whose request was discarded is left out. */
export async function sentDrafts(ctx: AppContext, p: Principal): Promise<SentRef[]> {
  if (!isPerson(p)) return [];
  const rows = await ctx.db.query<{ id: string; key: string; slug: string; sent_at: Date }>(
    `select d.id, i.key, w.slug, d.sent_at from request_drafts d join items i on i.id = d.item_id join workspaces w on w.id = i.workspace_id
      where d.user_id = $1 and d.org_id = $2 and d.sent_at > now() - make_interval(days => $3) order by d.sent_at desc, d.id limit $4`,
    [p.userId, p.orgId, SENT_SHOWN_DAYS, SENT_SHOWN],
  );
  return rows.map((r) => ({ id: r.id, key: r.key, workspace: r.slug, sent: new Date(r.sent_at).toISOString() }));
}

const sentAs = (db: Db, p: Principal, id: string): Promise<{ readonly key: string; readonly workspace: string } | undefined> =>
  maybe(db, 'select i.key, w.slug as workspace from request_drafts d join items i on i.id = d.item_id join workspaces w on w.id = i.workspace_id where d.id = $1 and d.user_id = $2 and d.org_id = $3', [id, p.userId, p.orgId]);

/** One of the person's drafts, or the request it became once it was sent. */
export async function draftFor(ctx: AppContext, p: Principal, id: string): Promise<RequestDraft | { readonly key: string; readonly workspace: string }> {
  requirePerson(p);
  const r = await maybe<DraftRow>(ctx.db, `${DRAFT} where d.id = $1 and d.user_id = $2 and d.org_id = $3 and d.item_id is null`, [id, p.userId, p.orgId]);
  if (r) return draftOf(r);
  const sent = await sentAs(ctx.db, p, id);
  if (!sent) throw gone();
  return sent;
}

/** Keeps a draft as the person wrote it, new or changed. It is for a space they may file into now. */
export async function keepDraft(ctx: AppContext, p: Principal, id: string, d: DraftBody): Promise<RequestDraft> {
  requirePerson(p);
  const door = await requestDoor(ctx, p, d.kind);
  // A draft is kept against the list it files to, so a person's own space gets its list now.
  const kind = door.kind.id ? door.kind : await kindToFile(ctx, p, door.kind.address);
  if (!kind) throw gone();
  await ctx.db.transaction(async (tx) => {
    // One person's saves take turns, so two at once never pass the most they may keep.
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`request-drafts:${p.userId}`]);
    const held = await maybe<{ user_id: string; item_id: string | null }>(tx, 'select user_id, item_id from request_drafts where id = $1', [id]);
    if (held && held.user_id !== p.userId) throw gone();
    if (held?.item_id) throw new HttpError(409, 'that draft is already sent; say more on the request it became');
    if (!held && Number((await maybe<{ n: number }>(tx, 'select count(*)::int as n from request_drafts where user_id = $1 and item_id is null', [p.userId]))?.n ?? 0) >= DRAFTS_MOST) throw new HttpError(409, `you keep up to ${DRAFTS_MOST} drafts; send or remove one first`);
    await tx.query(
      `insert into request_drafts (id, org_id, user_id, kind_id, title, body, labels, private, for_email, about) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (id) do update set kind_id = excluded.kind_id, title = excluded.title, body = excluded.body, labels = excluded.labels, private = excluded.private, for_email = excluded.for_email, about = excluded.about, updated_at = now()`,
      [id, p.orgId, p.userId, kind.id, d.title, d.body ?? '', JSON.stringify(d.labels ?? {}), d.private ?? null, d.for || null, d.about?.length ? d.about : null],
    );
  });
  return (await draftFor(ctx, p, id)) as RequestDraft;
}

/** Files a draft as the request it says, once however often it is pressed. */
export async function sendDraft(ctx: AppContext, p: Principal, id: string): Promise<{ readonly key: string; readonly workspace: string }> {
  const d = await draftFor(ctx, p, id);
  if ('key' in d) return d;
  // The draft's id is the write's key: a second press, or one after a fall, answers the request the first one filed.
  const a = await put(ctx, p, { kind: d.kind, title: d.title, body: d.body, ...(Object.keys(d.labels).length ? { labels: d.labels } : {}), ...(d.private !== undefined ? { private: d.private } : {}), ...(d.for ? { for: d.for } : {}), ...(d.about ? { about: d.about } : {}) }, `request-draft:${id}`);
  await ctx.db.query("update request_drafts set item_id = (select i.id from item_rows i where i.org_id = $3 and i.key = $4), sent_at = now(), title = '', body = '', labels = '{}', for_email = null, about = null, updated_at = now() where id = $1 and user_id = $2 and item_id is null", [id, p.userId, p.orgId, a.key]);
  return { key: a.key, workspace: d.workspace };
}

/** Takes a draft away, sent or not; the request it became stays. */
export async function dropDraft(ctx: AppContext, p: Principal, id: string): Promise<void> {
  requirePerson(p);
  if (!(await ctx.db.query('delete from request_drafts where id = $1 and user_id = $2 and org_id = $3 returning id', [id, p.userId, p.orgId])).length) throw gone();
}
