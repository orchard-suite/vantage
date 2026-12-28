/**
 * What a person sent, read live as them (VAN-5097): their sent mail as far
 * back as the mailbox goes, spread over its months, and their own
 * messages in the chats that moved last. The words are held in memory for
 * one study and dropped with it. What Sprout drafted for them comes from
 * the hub's own record of their conversations.
 */
import type { Db } from '../db/db.ts';
import type { ProductCall } from '../day/activity.ts';
import { addressOf, nameOf, selfOf, utc, type Address } from '../day/sources/microsoft-mail.ts';
import { byPerson, chatsOf, selfIn, wordsOf, type List, type TeamsMessage } from '../day/sources/microsoft-teams.ts';
import { goesOut } from './message.ts';
import type { Reader } from './model.ts';
import { count, type Draft, type Sent } from './sorting.ts';

/** The most of each one study reads. */
export const MAIL_MOST = 1500;
export const CHAT_MOST = 1200;
const CHATS = 40;
/** A chat past this many people is a meeting's or a team's, and says little of how they write to one. */
const CROWD = 12;
const WORDS_MOST = 4000;

interface Mail {
  readonly id: string;
  readonly subject?: string;
  readonly uniqueBody?: { readonly content?: string };
  readonly toRecipients?: readonly Address[];
  readonly ccRecipients?: readonly Address[];
  readonly sentDateTime?: string;
  readonly webLink?: string;
}
const SENT = '/v1.0/me/mailFolders/sentitems/messages';
const FIELDS = 'id,subject,uniqueBody,toRecipients,ccRecipients,sentDateTime,webLink';
/** A calendar answer, an automatic one, and a bare forward are not writing. */
const NOT_WRITING = /^(?:accepted|declined|tentative|canceled|cancelled|automatic reply|out of office|recall|read):/i;

/** One page of a list; a page too long for the gate is asked for again, shorter. */
async function page<T>(call: ProductCall, path: string, query: Readonly<Record<string, string>>, top: number): Promise<readonly T[]> {
  const got = await call(path, { ...query, $top: String(top) });
  if (got.said.truncated && top > 5) return page<T>(call, path, query, Math.max(5, Math.floor(top / 3)));
  if (got.status >= 300) throw new Error(`Graph answered ${got.status} at ${path}`);
  return (got.body as List<T> | undefined)?.value ?? [];
}

const readersOf = (m: Mail): Reader[] => [...(m.toRecipients ?? []).map((a) => ({ address: addressOf(a), name: nameOf(a) })), ...(m.ccRecipients ?? []).map((a) => ({ address: addressOf(a), name: nameOf(a), copied: true as const }))].filter((r) => r.address);

/** Each month from the oldest mail to now, newest first. */
function monthsFrom(oldest: string, now: Date): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  const first = new Date(oldest);
  for (let y = now.getUTCFullYear(), m = now.getUTCMonth(); y > first.getUTCFullYear() || (y === first.getUTCFullYear() && m >= first.getUTCMonth()); m === 0 ? (y--, (m = 11)) : m--) out.push({ start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1)) });
  return out;
}

/** Their sent mail between two instants, newest first, page by page up to a number. */
async function mailBetween(call: ProductCall, start: Date, end: Date, most: number): Promise<Sent[]> {
  const out: Sent[] = [];
  let before = end.toISOString();
  while (out.length < most) {
    const got = await page<Mail>(call, SENT, { $select: FIELDS, $orderby: 'sentDateTime desc', $filter: `sentDateTime ge ${start.toISOString()} and sentDateTime lt ${before}` }, 25);
    for (const m of got) {
      const words = wordsOf(m.uniqueBody?.content).slice(0, WORDS_MOST);
      const readers = readersOf(m);
      if (!m.sentDateTime || NOT_WRITING.test(m.subject ?? '') || count(words) < 2 || !readers.length) continue;
      out.push({ id: m.id, channel: 'email', at: utc(m.sentDateTime), words, readers, ...(m.webLink ? { url: m.webLink } : {}) });
    }
    const last = got.at(-1)?.sentDateTime;
    if (!last || utc(last) >= before) break;
    before = utc(last);
  }
  return out.slice(0, most);
}

/** Their sent mail, every month of it, each month's share of the most a study reads; what a quiet month leaves goes to the ones before it. */
export async function readMail(call: ProductCall, now: Date, told: (month: string) => Promise<void>): Promise<Sent[]> {
  const oldest = (await page<Mail>(call, SENT, { $select: 'id,sentDateTime', $orderby: 'sentDateTime asc' }, 1))[0]?.sentDateTime;
  if (!oldest) return [];
  const months = monthsFrom(utc(oldest), now);
  const out: Sent[] = [];
  for (const [i, m] of months.entries()) {
    const share = Math.ceil((MAIL_MOST - out.length) / (months.length - i));
    if (share <= 0) break;
    out.push(...(await mailBetween(call, m.start, m.end, share)));
    if (i % 3 === 0) await told(m.start.toISOString().slice(0, 7));
  }
  return out;
}
export const readMailSince = (call: ProductCall, since: Date, now: Date): Promise<Sent[]> => mailBetween(call, since, now, 400);

/** Their own messages in the chats that moved last, each with who else is there. */
export async function readChats(call: ProductCall, person: string | undefined, since?: Date): Promise<Sent[]> {
  const chats = await chatsOf(call);
  const self = await selfOf(call, person);
  const me = selfIn(chats, self);
  if (!me.id) return [];
  const out: Sent[] = [];
  for (const chat of chats.slice(0, CHATS)) {
    const others = (chat.members ?? []).filter((m) => m.userId !== me.id);
    if (!others.length || others.length > CROWD || (since && (chat.lastMessagePreview?.createdDateTime ?? '') < since.toISOString())) continue;
    const readers: Reader[] = others.map((o) => ({ address: (o.email ?? o.userId ?? o.displayName ?? '').toLowerCase(), ...(o.displayName ? { name: o.displayName } : {}) }));
    let before: string | undefined;
    for (let n = 0; n < 4 && out.length < CHAT_MOST; n++) {
      const got = await page<TeamsMessage>(call, `/v1.0/me/chats/${encodeURIComponent(chat.id)}/messages`, before ? { $orderby: 'createdDateTime desc', $filter: `createdDateTime lt ${before}` } : { $orderby: 'createdDateTime desc' }, 50);
      for (const m of got) {
        if (m.from?.user?.id !== me.id || !byPerson(m) || m.deletedDateTime || !m.createdDateTime) continue;
        const words = wordsOf(m.body?.content).slice(0, WORDS_MOST);
        if (count(words) < 2) continue;
        const url = m.webUrl ?? chat.webUrl;
        out.push({ id: m.id, channel: 'teams', at: utc(m.createdDateTime), words, readers, ...(url ? { url } : {}) });
      }
      const last = got.at(-1)?.createdDateTime;
      if (!last || got.length < 50 || (since && utc(last) < since.toISOString())) break;
      before = utc(last);
    }
    if (out.length >= CHAT_MOST) break;
  }
  return since ? out.filter((m) => m.at >= since.toISOString()) : out;
}

/** The words of a message in the call that writes it: its body, whatever its tool names it. */
export function bodyOf(v: unknown, key = ''): string {
  if (typeof v === 'string') return /^(?:content|comment|text|message|body|bodyHtml|html)$/i.test(key) ? v : '';
  if (!v || typeof v !== 'object') return '';
  return Object.entries(v).map(([k, x]) => bodyOf(x, Array.isArray(v) ? key : k)).sort((a, b) => b.length - a.length)[0] ?? '';
}
const DRAFTS = /\/me\/(?:messages(?:\/[^/]+(?:\/create(?:Reply|ReplyAll|Forward))?)?|sendMail)$|draft/i;

/** What Sprout drafted for a person, newest first: the calls it made that wrote a message, and the ones they sent from a card. */
export async function draftsOf(db: Db, userId: string, since: Date): Promise<Draft[]> {
  const rows = await db.query<{ at: Date; tool: string; input: unknown }>(
    `select e.at, e.body->>'name' as tool, e.body->'input' as input from sprout_events e join sprout_conversations c on c.id = e.conversation_id
      where c.user_id = $1 and e.at >= $2 and e.body->>'kind' = 'tool.started' and (e.body->'input')::text ~* '(messages|sendMail|draft|createReply|comment)'
     union all select a.created_at, a.tool, a.args from sprout_acts a where a.user_id = $1 and a.created_at >= $2
     order by 1 desc limit 2000`,
    [userId, since],
  );
  return rows.flatMap((r) => {
    if (!r.input || typeof r.input !== 'object') return [];
    const args = r.input as Record<string, unknown>;
    const inner = args['arguments'] && typeof args['arguments'] === 'object' ? (args['arguments'] as Record<string, unknown>) : args;
    const path = String(inner['path'] ?? '');
    const goes = goesOut(r.tool, inner);
    if (goes?.kind !== 'message' && !DRAFTS.test(path || r.tool)) return [];
    const words = wordsOf(bodyOf(inner)).slice(0, WORDS_MOST);
    return count(words) >= 3 ? [{ at: r.at.toISOString(), words }] : [];
  });
}
