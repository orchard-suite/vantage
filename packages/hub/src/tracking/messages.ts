/**
 * A message as proof (VAN-3207): a mail in the person's mailbox, named
 * `mail:<id>`, or a Teams message in their chats, named
 * `teams:<chat>/<message>`, on a `proof` link. Only the person the item is
 * owed by names one: its owner, or with none the person who asked. The hub
 * reads it once, as that person, through their own reads at the gate
 * (VAN-3157), and keeps only its facts in `message_proofs`. A draft is never
 * proof: it was never sent. A named message is done proof the hub read, so
 * it is graded proven (VAN-3079).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import type { ProductCall } from '../day/activity.ts';
import { withTools } from '../day/read.ts';
import { GRAPH } from '../day/sources/microsoft.ts';
import { addressOf, nameOf, selfOf, utc, type Address, type Self } from '../day/sources/microsoft-mail.ts';
import type { Found } from './access.ts';
import type { Grade } from './grade.ts';
import type { ItemState, LinkRel } from './state.ts';

export const isMessageTarget = (t: string): boolean => t.startsWith('mail:') || t.startsWith('teams:');

/** What the hub keeps of a message named as proof. */
export interface MessageFacts {
  readonly target: string;
  /** When it was sent. */
  readonly at: string;
  /** Whether the person sent it or got it. */
  readonly dir: 'out' | 'in';
  /** A mail's subject, or a Teams message's first words. */
  readonly title: string;
  /** Who else it went between, by name. */
  readonly who: readonly string[];
  readonly href?: string;
}

/** The most of a Teams message's words a title keeps. */
const WORDS = 90;

/** A Teams message's words, as plain text, cut to a title. */
export function firstWords(html: string | undefined): string {
  const text = (html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  return text.length > WORDS ? `${text.slice(0, WORDS - 1).trimEnd()}…` : text || 'a message';
}

/** A mail as Graph answers it. */
export interface Mail {
  readonly id?: string;
  readonly subject?: string;
  readonly isDraft?: boolean;
  readonly sentDateTime?: string;
  readonly from?: Address;
  readonly toRecipients?: readonly Address[];
  readonly ccRecipients?: readonly Address[];
  readonly webLink?: string;
  readonly bodyPreview?: string;
}
/** A Teams message as Graph answers it. */
export interface Said {
  readonly id?: string;
  readonly messageType?: string;
  readonly createdDateTime?: string;
  readonly deletedDateTime?: string | null;
  readonly from?: { readonly user?: { readonly id?: string; readonly displayName?: string } | null } | null;
  readonly body?: { readonly content?: string };
  readonly webUrl?: string;
}
/** A Teams chat as Graph answers it. */
export interface Chat {
  readonly id?: string;
  readonly topic?: string | null;
  readonly webUrl?: string;
  readonly chatType?: string;
  readonly lastMessagePreview?: { readonly createdDateTime?: string } | null;
  readonly members?: readonly { readonly displayName?: string; readonly userId?: string }[];
}

/** A Teams target's chat and message, or none for one that is not a Teams target. */
export function teamsParts(target: string): { chat: string; message: string } | undefined {
  const rest = target.startsWith('teams:') ? target.slice('teams:'.length) : '';
  const cut = rest.lastIndexOf('/');
  return cut > 0 && cut < rest.length - 1 ? { chat: rest.slice(0, cut), message: rest.slice(cut + 1) } : undefined;
}

/** A mail's facts as the person reads it: sent by them or to them, never a draft. */
export function mailFacts(target: string, m: Mail, self: Self): MessageFacts | string {
  if (m.isDraft) return 'that mail is a draft, and a draft was never sent';
  if (!m.sentDateTime) return 'that mail has no time it was sent';
  const out = self.addresses.has(addressOf(m.from));
  const others = [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].filter((a) => !self.addresses.has(addressOf(a))).map(nameOf);
  return { target, at: utc(m.sentDateTime), dir: out ? 'out' : 'in', title: m.subject?.trim() || '(no subject)', who: out ? others : [nameOf(m.from)], ...(m.webLink ? { href: m.webLink } : {}) };
}

/** A Teams message's facts as the person reads it: one they wrote, or one written to them in their chat. */
export function saidFacts(target: string, m: Said, chat: Chat | undefined, self: Self): MessageFacts | string {
  if (m.messageType && m.messageType !== 'message') return 'that is no message anyone wrote in the chat';
  if (m.deletedDateTime) return 'that message was deleted';
  if (!m.createdDateTime) return 'that message has no time it was sent';
  const out = !!self.id && m.from?.user?.id === self.id;
  const others = (chat?.members ?? []).filter((x) => !self.id || x.userId !== self.id).map((x) => x.displayName || 'someone');
  const href = m.webUrl ?? chat?.webUrl;
  return { target, at: utc(m.createdDateTime), dir: out ? 'out' : 'in', title: firstWords(m.body?.content), who: out ? (chat?.topic ? [chat.topic] : others) : [m.from?.user?.displayName || 'someone'], ...(href ? { href } : {}) };
}

/** Reads one named message as the person: its facts, or why it is no proof. */
export async function readMessage(call: ProductCall, self: Self, target: string): Promise<MessageFacts | string> {
  if (target.startsWith('mail:')) {
    const id = target.slice('mail:'.length);
    const got = await call(`/v1.0/me/messages/${encodeURIComponent(id)}`, { $select: 'id,subject,isDraft,sentDateTime,from,toRecipients,ccRecipients,webLink' });
    if (got.status >= 300) return `that mail is not in your mailbox (${got.status})`;
    return mailFacts(target, got.body as Mail, self);
  }
  const parts = teamsParts(target);
  if (!parts) return 'a Teams message is named teams:<chat id>/<message id>';
  const chat = `/v1.0/me/chats/${encodeURIComponent(parts.chat)}`;
  const got = await call(`${chat}/messages/${encodeURIComponent(parts.message)}`);
  if (got.status >= 300) return `that message is not in your chats (${got.status})`;
  const about = await call(chat, { $expand: 'members' }).catch(() => undefined);
  return saidFacts(target, got.body as Said, about && about.status < 300 ? (about.body as Chat) : undefined, self);
}

/** The person whose mail and chats an item's proof may come from: its owner, or with none the person who asked. */
export const owedBy = (s: Pick<ItemState, 'owner' | 'askerId'>): string | null => (s.owner ? (s.owner.kind === 'user' ? s.owner.id : null) : s.askerId);

/** The kept form of a message a caller names as proof, read as them now with its facts kept (VAN-3207). */
export async function messageTarget(ctx: AppContext, p: Principal, f: Found, rel: LinkRel, target: string): Promise<string> {
  if (rel !== 'proof') throw badRequest(`a message is only ever proof; a ${rel} link names something else`);
  if (owedBy(f.item) !== p.userId) throw badRequest(`only the person ${f.item.key} is owed by names their own mail or Teams message as its proof`);
  const t = target.trim();
  if (t.startsWith('mail:') ? t.length <= 'mail:'.length : !teamsParts(t)) throw badRequest('a message is named mail:<message id> or teams:<chat id>/<message id>, as Find proof gives them');
  const read = await withTools(ctx, p, async (tools) => {
    const call = tools('message').reads(GRAPH);
    if (!call) return 'your mail and Teams are not open to the hub: sign in for your tools, or ask an admin to switch them on';
    return readMessage(call, await selfOf(call, tools('message').person), t);
  });
  if (typeof read === 'string') throw badRequest(read);
  await ctx.db.query(
    `insert into message_proofs (org_id, target, user_id, at, dir, title, who, href) values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (org_id, target) do update set user_id = excluded.user_id, at = excluded.at, dir = excluded.dir, title = excluded.title, who = excluded.who, href = excluded.href, read_at = now()`,
    [p.orgId, read.target, p.userId, read.at, read.dir, read.title, read.who, read.href ?? null],
  );
  return read.target;
}

/** The facts kept for the messages an item names as proof, by target. */
export async function messagesOf(db: Db, itemId: string, targets: readonly string[]): Promise<Map<string, MessageFacts>> {
  const named = targets.filter(isMessageTarget);
  if (!named.length) return new Map();
  const rows = await db.query<{ target: string; at: Date; dir: 'out' | 'in'; title: string; who: string[]; href: string | null }>(
    'select m.target, m.at, m.dir, m.title, m.who, m.href from message_proofs m join item_rows i on i.org_id = m.org_id where i.id = $1 and m.target = any($2::text[])',
    [itemId, named],
  );
  return new Map(rows.map((r) => [r.target, { target: r.target, at: r.at.toISOString(), dir: r.dir, title: r.title, who: r.who, ...(r.href ? { href: r.href } : {}) }]));
}

/** The messages an item names as proof, as done pieces of proof the hub read: proven, since they were sent. */
export async function messageItems(db: Db, item: Pick<ItemState, 'id' | 'links'>): Promise<{ key: string; class: 'done'; since: string; grade: Grade }[]> {
  const facts = await messagesOf(db, item.id, item.links.filter((l) => l.rel === 'proof').map((l) => l.target));
  return [...facts.values()].map((m) => ({ key: messageText(m), class: 'done', since: m.at, grade: 'proven' }));
}

/** A message in the words a person reads: what it was, and who it went between. */
export function messageText(m: Pick<MessageFacts, 'target' | 'dir' | 'title' | 'who'>): string {
  const what = m.target.startsWith('mail:') ? 'mail' : 'Teams message';
  const names = m.who.length > 2 ? `${m.who.slice(0, 2).join(', ')} and ${m.who.length - 2} more` : m.who.join(' and ');
  return `your ${what} ${m.dir === 'out' ? 'to' : 'from'} ${names || 'someone'}: ${m.title}`;
}
