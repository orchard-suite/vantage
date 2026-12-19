/**
 * Find proof (VAN-3207): the messages in a person's own mail and Teams,
 * since an item was filed, that may prove it, ranked by the people and
 * words the item names. Read live as the person through their own reads at
 * the gate (VAN-3157); nothing of a message is kept until the person names
 * one as proof. No model is asked: the person judges what they see.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import type { ProductCall } from '../day/activity.ts';
import { withTools } from '../day/read.ts';
import { GRAPH } from '../day/sources/microsoft.ts';
import { selfOf, type Self } from '../day/sources/microsoft-mail.ts';
import { findItem } from './access.ts';
import { bodyOf } from './item-turn.ts';
import { rootOf } from './kinds.ts';
import { whenText } from '../day.ts';
import { firstWords, mailFacts, owedBy, saidFacts, type Chat, type Mail, type MessageFacts, type Said } from './messages.ts';

/** A message that may prove the item, with the words that tie it there. */
export interface Candidate extends MessageFacts {
  /** The first words of it, so the person can judge it. */
  readonly preview: string;
}

/** A candidate as Find proof answers it: with when it was sent, as a person says it. */
export type Shown = Candidate & { readonly when: string };

/** What Find proof answers: the best few, or why the person's mail and Teams could not be read. */
export interface Found {
  readonly candidates: readonly Shown[];
  readonly gap?: string;
}

/** The most messages Find proof answers. */
const BEST = 3;
/** The most of each source it reads: mail, the chats that moved, and messages in each. */
const MAILS = 100;
const CHATS = 10;
const SAID = 50;
/** Words too common to tie a message to an item. */
const COMMON = new Set('about after again also and are been before being but can could did does done for from had has have her here him his how into its just like make more most much must not now off once only other our out over said same she should since some such than that the their them then there these they this those through too under until very was way were what when where which while who why will with would you your yours tell told send sent asked asks reply answer email mail teams chat message'.split(' '));

/** The words of a text that may tie a message to an item: lower case, four letters or more, none too common. */
export function termsOf(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]{3,}/gu) ?? []).map((w) => w.replace(/'s$/, '')).filter((w) => !COMMON.has(w)));
}

/** How well a message ties to an item: each word they share, a person the item names twice over, and the way the item waits. */
export function scoreOf(item: ReadonlySet<string>, m: Pick<Candidate, 'title' | 'preview' | 'who' | 'dir'>, wants: 'out' | 'in'): number {
  const words = termsOf(`${m.title} ${m.preview}`);
  const people = termsOf(m.who.join(' '));
  let score = 0;
  for (const w of item) score += (words.has(w) ? 1 : 0) + (people.has(w) ? 2 : 0);
  return score > 0 && m.dir === wants ? score + 1 : score;
}

type List<T> = { readonly value?: readonly T[] };

const listOf = async <T>(call: ProductCall, path: string, query: Record<string, string>): Promise<readonly T[]> => {
  const got = await call(path, query);
  return got.status < 300 ? ((got.body as List<T>).value ?? []) : [];
};

const MAIL_FIELDS = 'id,subject,isDraft,sentDateTime,from,toRecipients,ccRecipients,webLink,bodyPreview';

/**
 * The person's mail since a time, sent and received, never a draft. What
 * they sent is read from Sent Items on its own, so a busy inbox never
 * crowds it out of the newest few.
 */
async function mailSince(call: ProductCall, self: Self, since: string): Promise<Candidate[]> {
  const [sent, all] = await Promise.all([
    listOf<Mail>(call, '/v1.0/me/mailFolders/sentitems/messages', { $filter: `sentDateTime ge ${since}`, $orderby: 'sentDateTime desc', $select: MAIL_FIELDS, $top: String(MAILS) }),
    listOf<Mail>(call, '/v1.0/me/messages', { $filter: `receivedDateTime ge ${since}`, $orderby: 'receivedDateTime desc', $select: MAIL_FIELDS, $top: String(MAILS) }),
  ]);
  const seen = new Set<string>();
  return [...sent, ...all].flatMap((m) => {
    if (!m.id || seen.has(m.id)) return [];
    seen.add(m.id);
    const f = mailFacts(`mail:${m.id}`, m, self);
    return typeof f === 'string' ? [] : [{ ...f, preview: (m.bodyPreview ?? '').replace(/\s+/g, ' ').trim().slice(0, 160) }];
  });
}

/** The messages of the person's chats that moved since a time, theirs and those written to them. */
async function saidSince(call: ProductCall, self: Self, since: string): Promise<Candidate[]> {
  const chats = await listOf<Chat & { readonly id: string }>(call, '/v1.0/me/chats', { $expand: 'members,lastMessagePreview', $orderby: 'lastMessagePreview/createdDateTime desc', $top: '50' });
  const moved = chats.filter((c) => Date.parse(c.lastMessagePreview?.createdDateTime ?? '') >= Date.parse(since)).slice(0, CHATS);
  const each = await Promise.all(
    moved.map(async (c) => {
      const msgs = await listOf<Said>(call, `/v1.0/me/chats/${encodeURIComponent(c.id)}/messages`, { $filter: `lastModifiedDateTime gt ${since}`, $orderby: 'lastModifiedDateTime desc', $top: String(SAID) }).catch(() => []);
      return msgs.flatMap((m) => {
        const f = m.id && Date.parse(m.createdDateTime ?? '') >= Date.parse(since) ? saidFacts(`teams:${c.id}/${m.id}`, m, c, self) : 'out of the window';
        return typeof f === 'string' ? [] : [{ ...f, preview: firstWords(m.body?.content) }];
      });
    }),
  );
  return each.flat();
}

/**
 * The best few messages for an item, from what the person's mail and Teams
 * hold since it was filed. A message the way the item's proof goes comes
 * first, so a notice that shares its words never outranks the mail that kept it.
 */
export function rank(item: ReadonlySet<string>, wants: 'out' | 'in', found: readonly Candidate[]): Candidate[] {
  const way = (m: Candidate): number => (m.dir === wants ? 1 : 0);
  return found
    .map((m) => ({ m, score: scoreOf(item, m, wants) }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => way(b.m) - way(a.m) || b.score - a.score || b.m.at.localeCompare(a.m.at))
    .slice(0, BEST)
    .map((x) => x.m);
}

/** Find proof for an item in the caller's own mail and Teams; only the person the item is owed by may ask. */
export async function findProof(ctx: AppContext, p: Principal, ref: string): Promise<Found> {
  const f = await findItem(ctx, p, ref);
  if (owedBy(f.item) !== p.userId) throw badRequest(`only the person ${f.item.key} is owed by looks in their own mail and Teams for its proof`);
  const item = termsOf(`${f.item.title} ${await bodyOf(ctx, f.item)} ${Object.values(f.item.labels).join(' ')}`);
  // A follow-up waits for an answer to come in; anything else is owed, and its proof went out.
  const wants = rootOf(f.kind.definition) === 'follow-up' ? 'in' : 'out';
  const since = new Date(f.item.createdAt).toISOString();
  return withTools(ctx, p, async (tools) => {
    const call = tools('proof').reads(GRAPH);
    if (!call) return { candidates: [], gap: 'Your mail and Teams are not open to the hub yet. Sign in for your tools, or ask an admin to switch them on.' };
    const self = await selfOf(call, tools('proof').person);
    const [mail, said] = await Promise.allSettled([mailSince(call, self, since), saidSince(call, self, since)]);
    const found = [...(mail.status === 'fulfilled' ? mail.value : []), ...(said.status === 'fulfilled' ? said.value : [])];
    const failed = [mail.status === 'rejected' ? 'mail' : '', said.status === 'rejected' ? 'Teams' : ''].filter(Boolean);
    return { candidates: rank(item, wants, found).map((m) => ({ ...m, when: whenText(m.at) })), ...(failed.length ? { gap: `Your ${failed.join(' and ')} could not be read just now.` } : {}) };
  });
}
