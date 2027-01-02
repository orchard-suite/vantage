/**
 * Customer mail brought to the desk (VAN-3224): it becomes a ticket of the
 * customer's, with its words, its files, and its own thread, so what they
 * write next joins it. Its words are read once, from the mailbox of the
 * person who brings it and as them, and nobody brings another's. A person
 * may have theirs brought by itself.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { listedLanes, listingOf } from '../catalog/lane-list.ts';
import { signInLink } from '../live/gate.ts';
import { sha256 } from '../crypto.ts';
import { maybe, type Db } from '../db/db.ts';
import type { ProductCall } from '../day/activity.ts';
import { SignIn, withTools } from '../day/read.ts';
import { wordsOf } from '../day/sources/microsoft-teams.ts';
import { GRAPH } from '../day/sources/microsoft.ts';
import { BODY_MAX, keptWords, theirNote } from '../events/answers.ts';
import { keepLane } from '../events/held-store.ts';
import { holdFiles, SENT_FILE_MAX, type SentFile } from '../events/sent-files.ts';
import { sweeper } from '../events/swept.ts';
import { conflict, forbidden, HttpError } from '../http.ts';
import { personPrincipal } from '../models/desk.ts';
import { noteOn } from '../tracking/attach-write.ts';
import { outsidePerson } from '../auth/people.ts';
import { jobKindOf } from '../tracking/kinds.ts';
import { spaceLanes } from '../tracking/lanes.ts';
import { itemOfMail, keepMail, mailTitle } from '../tracking/mail-thread.ts';
import { NOTE_MAX } from '../tracking/state.ts';
import { HUB_CATALOG } from '../tracking/thing-ref.ts';
import { put } from '../tracking/write.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { itemHref } from '../web/item-href.ts';
import { mailOwed, type WaitingMail } from './mail.ts';
import { worked } from './queue.ts';
import type { MyDesk } from './roster.ts';
import { waysOf } from './playbook/answers.ts';
import { deskMail } from './mail-setting.ts';

/** One mail as its mailbox holds it. */
interface Letter {
  readonly id: string;
  /** Its words, whole, and without what it quotes. */
  readonly text: string;
  readonly added: string;
  /** The mails it answers, the nearest first. */
  readonly answers: readonly string[];
  /** The name its sender goes by. */
  readonly name?: string;
  readonly files: readonly SentFile[];
  /** Files it held that are not brought, by name. */
  readonly left: readonly { readonly name: string; readonly why: 'size' | 'unread' }[];
}

interface Body {
  readonly contentType?: string;
  readonly content?: string;
}
interface Held {
  readonly id: string;
  readonly from?: { readonly emailAddress?: { readonly name?: string } };
  readonly body?: Body;
  readonly uniqueBody?: Body;
  readonly internetMessageHeaders?: readonly { readonly name: string; readonly value: string }[];
  readonly hasAttachments?: boolean;
}
interface Attached {
  readonly id: string;
  readonly '@odata.type'?: string;
  readonly name?: string;
  readonly size?: number;
  readonly isInline?: boolean;
}

/** A mail's words, each paragraph on its own: pure. */
export function mailWords(b: Body | undefined): string {
  const raw = b?.content ?? '';
  if (b?.contentType?.toLowerCase() !== 'html') return raw.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/<li\b[^>]*>/gi, '<br>- ')
    .replace(/<\/(?:tr|li)>/gi, '<br>')
    .split(/<\/(?:p|ul|ol|table|blockquote|h[1-6])>/i)
    .map(wordsOf)
    .filter(Boolean)
    .join('\n\n');
}

const IDS = /<[^<>\s]+>/g;
const headerIds = (m: Held, name: string): string[] => (m.internetMessageHeaders ?? []).filter((h) => h.name.toLowerCase() === name).flatMap((h) => h.value.match(IDS) ?? []);

/** One mail of a mailbox by its Message-ID; undefined when the mailbox holds it no more. */
async function letterAt(call: ProductCall, box: string, id: string): Promise<Letter | undefined> {
  const found = await call(`${box}/messages`, { $filter: `internetMessageId eq '${id.replace(/'/g, "''")}'`, $select: 'id', $top: '1' });
  const at = found.status < 300 ? (found.body as { value?: readonly { id: string }[] }).value?.[0]?.id : undefined;
  if (!at) return undefined;
  const one = `${box}/messages/${encodeURIComponent(at)}`;
  const got = await call(one, { $select: 'from,body,uniqueBody,internetMessageHeaders,hasAttachments' });
  if (got.status >= 300) return undefined;
  const m = got.body as Held;
  const files: SentFile[] = [];
  const left: Letter['left'][number][] = [];
  const list = m.hasAttachments ? await call(`${one}/attachments`, { $select: 'id,name,size,isInline' }) : undefined;
  for (const a of list && list.status < 300 ? ((list.body as { value?: readonly Attached[] }).value ?? []) : []) {
    if (a.isInline) continue;
    const name = a.name?.trim() || 'file';
    if ((a.size ?? 0) > SENT_FILE_MAX) {
      left.push({ name, why: 'size' });
      continue;
    }
    const read = await call(`${one}/attachments/${encodeURIComponent(a.id)}/$value`, undefined, 'file').catch((err: unknown) => {
      if (err instanceof SignIn) throw err;
      return undefined;
    });
    if (read?.file && read.status < 300) files.push({ name: sweeper().take(name), bytes: new Uint8Array(Buffer.from(read.file.data, 'base64')) });
    else left.push({ name, why: 'unread' });
  }
  const text = mailWords(m.body);
  const name = m.from?.emailAddress?.name?.trim();
  return { id, text, added: mailWords(m.uniqueBody) || text, answers: [...new Set([...headerIds(m, 'in-reply-to'), ...headerIds(m, 'references').reverse()])], ...(name && !name.includes('@') ? { name } : {}), files, left };
}

/** The mails of one row, read from the mailbox they came to as the person who brings them. */
async function lettersOf(ctx: AppContext, p: Principal, m: WaitingMail): Promise<readonly Letter[]> {
  const shared = m.to.includes(p.userId) ? undefined : m.box;
  const box = shared ? `/v1.0/users/${encodeURIComponent(shared)}` : '/v1.0/me';
  // Nobody's tools may open the desk's own mailbox: its mail still becomes a ticket, and says where its words are.
  const closed = (): readonly Letter[] => m.ids.map((id) => ({ id, text: `The words of this mail are in the mailbox ${shared}. Vantage could not open it.`, added: '', answers: [], files: [], left: [] }));
  return withTools(ctx, p, async (tools) => {
    const t = tools('desk-mail');
    const signIn = (): HttpError => {
      const link = t.person ? signInLink(ctx, t.person) : undefined;
      return new HttpError(403, `Sign in for your mail once, then bring it again${link ? `: ${link}` : '.'}`);
    };
    if (t.gap === 'sign-in') throw signIn();
    const call = t.reads(GRAPH);
    if (!call && shared) return closed();
    if (!call) throw conflict('Your mail is not open to Vantage yet, so its words cannot be read. An admin switches it on.');
    try {
      const got = await Promise.all(m.ids.map((id) => letterAt(call, box, id)));
      const read = got.flatMap((l) => (l ? [l] : []));
      return read.length || !shared ? read : closed();
    } catch (err) {
      if (err instanceof SignIn) throw signIn();
      if (err instanceof HttpError) throw err;
      ctx.log.warn('desk.mail.unread', { userId: p.userId, shared: shared !== undefined, error: (err as Error).message });
      if (shared) return closed();
      throw conflict('Your mail could not be read just now. Try again in a minute.');
    }
  });
}

const keyOf = async (id: string): Promise<string> => `desk-mail:${await sha256(id)}`;

/** What goes with a mail's words: what was cut out of them, the whole of longer ones, and its files. */
async function rest(ctx: AppContext, p: Principal, item: string, customer: string, l: Letter, words: Awaited<ReturnType<typeof keptWords>>): Promise<void> {
  const sent = await keyOf(l.id);
  const cut = words.sweep.cut();
  if (cut.count) await noteOn(ctx, p, item, { type: 'masked', count: cut.count, kinds: cut.kinds }, `${sent}:swept`);
  for (const [i, f] of l.left.entries()) await noteOn(ctx, p, item, { type: 'withheld', file: sweeper().take(f.name), why: f.why }, `${sent}:left:${i}`);
  await holdFiles(ctx, p.orgId, 'desk-mail', item, sent, [...(words.whole ? [{ name: 'message.txt', bytes: words.whole }] : []), ...l.files], customer);
}

/** Keeps which of the desk's groups a list in the catalog puts a customer in, as mail to the desk's address does; a catalog that does not answer changes nothing. */
async function laneOfCustomer(ctx: AppContext, orgId: string, spaceId: string, userId: string, address: string): Promise<void> {
  const lanes = listedLanes(spaceLanes(await workspaceById(ctx.db, spaceId)));
  if (!lanes.length) return;
  const at = await listingOf(ctx, orgId, lanes, address.toLowerCase()).catch((err: unknown) => void ctx.log.warn('desk.mail.lane.unread', { workspaceId: spaceId, error: (err as Error).message }));
  if (at) await keepLane(ctx.db, spaceId, userId, at.lane);
}

/** Makes one row's mail a ticket of this desk, or the next words on the ticket its thread has. */
async function bring(ctx: AppContext, p: Principal, desk: MyDesk, m: WaitingMail): Promise<{ readonly item: string; readonly key: string }> {
  const letters = await lettersOf(ctx, p, m);
  const first = letters[0];
  if (!first) throw conflict('That mail is no longer in the mailbox it came to.');
  const kind = await jobKindOf(ctx.db, p.orgId, { slug: desk.slug }, 'request');
  if (!kind) throw conflict(`${desk.name} takes no requests now.`);
  const from = await outsidePerson(ctx.db, p.orgId, m.sender, first.name);
  const customer = from && !from.disabled ? await personPrincipal(ctx.db, from.userId) : undefined;
  if (!customer) throw conflict(`Vantage files nothing for ${m.sender}: that account is turned off.`);
  await laneOfCustomer(ctx, p.orgId, desk.id, customer.userId, m.sender);
  let item = await itemOfMail(ctx.db, p.orgId, letters.flatMap((l) => [l.id, ...l.answers]));
  for (const l of letters) {
    const words = await keptWords({ text: item ? l.added : l.text, files: l.files }, item ? NOTE_MAX : BODY_MAX);
    const key = await keyOf(l.id);
    if (item) {
      if (words.text) await theirNote(ctx, customer, item, words.text, key);
    } else {
      const given = desk.standing !== 'manager' && (await waysOf(ctx.db, p.orgId, [desk.id])).get(desk.id)!.rules.given;
      const title = mailTitle(words.sweep.take(m.subject), words.text);
      await put(ctx, p, { kind: kind.address, title, body: words.text, copied: true, mailed: true, customer: { name: first.name }, for: m.sender, since: new Date(m.at).toISOString(), ...(m.customer ? { about: [`${HUB_CATALOG}:${m.customer.key}`] } : {}), owner: given ? null : 'me' }, key);
      item = (await maybe<{ item_id: string }>(ctx.db, 'select item_id from item_event_keys where org_id = $1 and key = $2', [p.orgId, key]))!.item_id;
    }
    await keepMail(ctx.db, p.orgId, item, l.id);
    await rest(ctx, p, item, customer.userId, l, words);
  }
  // One that left the mailbox since its customer wrote it is on the ticket all the same.
  for (const id of m.ids) await keepMail(ctx.db, p.orgId, item!, id);
  const { key } = (await maybe<{ key: string }>(ctx.db, 'select key from items where id = $1', [item!]))!;
  ctx.log.info('desk.mail.brought', { userId: p.userId, workspaceId: desk.id, item: item!, mails: m.ids.length, files: letters.reduce((n, l) => n + l.files.length, 0) });
  return { item: item!, key };
}

/** The row a person names, while it waits with them or with nobody. */
async function rowOf(ctx: AppContext, p: Principal, key: string): Promise<{ readonly m: WaitingMail; readonly desks: readonly MyDesk[] }> {
  const desks = await worked(ctx, p);
  if (!desks.length) throw forbidden('only the people who work a service desk bring mail to it; its owner says who they are');
  const m = (await mailOwed(ctx, p, desks)).find((x) => x.key === key);
  if (!m) throw new HttpError(404, 'That mail waits no more: somebody answered it, or it is a ticket already.');
  if (m.to.length && !m.to.includes(p.userId)) throw forbidden('That mail came to somebody else, and only they bring it or say it needs no answer.');
  return { m, desks };
}

/** Brings a mail to a desk, the one it came to when none is named; answers the ticket's page. */
export async function bringMail(ctx: AppContext, p: Principal, key: string, slug?: string): Promise<{ readonly key: string; readonly href: string }> {
  const { m, desks } = await rowOf(ctx, p, key);
  const desk = slug === undefined ? desks.find((d) => d.id === m.desk.id)! : desks.find((d) => d.slug === slug);
  if (!desk) throw new HttpError(404, `you work no desk called ${slug}`);
  const made = await bring(ctx, p, desk, m);
  const at = (await maybe<{ slug: string }>(ctx.db, 'select w.slug from items i join workspaces w on w.id = i.workspace_id where i.id = $1', [made.item]))!;
  return { key: made.key, href: itemHref(at.slug, made.key) };
}

/** Keeps a mail off the desk: its reader says it needs no answer. */
export async function noAnswer(ctx: AppContext, p: Principal, key: string): Promise<void> {
  const { m } = await rowOf(ctx, p, key);
  const mails = await Promise.all(m.ids.map((id) => sha256(id)));
  await ctx.db.query('insert into desk_mail_done (user_id, mail) select $1, unnest($2::text[]) on conflict do nothing', [p.userId, mails]);
}

/** The desk a person's customer mail becomes a ticket on by itself, by its slug; none when it waits for them to bring it. */
export const ownDesk = async (db: Db, userId: string): Promise<string | null> => (await maybe<{ slug: string }>(db, 'select w.slug from desk_mail_own o join workspaces w on w.id = o.workspace_id where o.user_id = $1', [userId]))?.slug ?? null;

/** Has a person's customer mail become a ticket by itself from now on, on a desk they work, or stops it. */
export async function setOwnDesk(ctx: AppContext, p: Principal, slug: string | null): Promise<void> {
  if (slug === null) return void (await ctx.db.query('delete from desk_mail_own where user_id = $1', [p.userId]));
  const desk = (await worked(ctx, p)).find((d) => d.slug === slug);
  if (!desk) throw new HttpError(404, `you work no desk called ${slug}`);
  await ctx.db.query('insert into desk_mail_own (user_id, org_id, workspace_id) values ($1, $2, $3) on conflict (user_id) do update set workspace_id = excluded.workspace_id', [p.userId, p.orgId, desk.id]);
}

/** Brings the customer mail of everyone who has theirs brought by itself. What cannot be read stays in their queue, where they see it. Answers how many it brought. */
export async function bringOwn(ctx: AppContext, orgId: string, now = Date.now()): Promise<number> {
  if (!deskMail(ctx.config)) return 0;
  let n = 0;
  for (const own of await ctx.db.query<{ user_id: string; workspace_id: string; since: Date }>('select user_id, workspace_id, since from desk_mail_own where org_id = $1 order by user_id', [orgId])) {
    const p = await personPrincipal(ctx.db, own.user_id);
    const desks = p ? await worked(ctx, p) : [];
    const desk = desks.find((d) => d.id === own.workspace_id);
    if (!p || !desk) {
      await ctx.db.query('delete from desk_mail_own where user_id = $1', [own.user_id]);
      continue;
    }
    try {
      for (const m of await mailOwed(ctx, p, desks, now)) {
        // Mail from an address nobody knows may be no customer's, so a person looks at it first.
        if (!m.customer || !m.to.includes(p.userId) || m.at < +own.since) continue;
        await bring(ctx, p, desk, m);
        n++;
      }
    } catch (err) {
      ctx.log.warn('desk.mail.own.failed', { userId: p.userId, error: (err as Error).message });
    }
  }
  return n;
}
