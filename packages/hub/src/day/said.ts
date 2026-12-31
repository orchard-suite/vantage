/**
 * A Teams chat's words, read live as the person when its card opens
 * (VAN-3157 point 2, VAN-5056): the messages of one conversation between
 * two times, as Teams holds them now. The day keeps who, when, where, and
 * the link of each message, never its words; this read keeps nothing.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { auditViewRead } from '../auth/view-as.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { signInLink } from '../live/gate.ts';
import { endLive, openLive } from '../live/session.ts';
import { productReads, SignIn } from './read.ts';
import type { ProductCall } from './activity.ts';
import { GRAPH } from './sources/microsoft.ts';
import { byPerson, teamsSelf, wordsOf, type List, type TeamsMessage } from './sources/microsoft-teams.ts';
import { utc } from './sources/microsoft-mail.ts';

export interface SaidLine {
  readonly at: string;
  readonly who: string;
  /** The person wrote it. */
  readonly me: boolean;
  /** No person wrote it. */
  readonly bot: boolean;
  readonly text: string;
}

/** The most messages a card shows, and the most of one message's words. */
const LINES = 30;
const WORDS = 600;
/** How far before a chat's first message a read looks for a change, so an edit made before is still found. */
const EARLIER_MS = 5 * 60_000;

/** A conversation as the day names it: a chat, or a channel's thread. */
export function convParts(conv: string): { chat: string } | { team: string; channel: string; root: string } {
  if (conv.startsWith('chat:') && conv.length > 5) return { chat: conv.slice(5) };
  const [team, channel, root, ...more] = conv.startsWith('post:') ? conv.slice(5).split('/') : [];
  if (team && channel && root && !more.length) return { team, channel, root };
  throw badRequest(`${conv} names no conversation; a conversation is chat:<chat> or post:<team>/<channel>/<post>, as the day names it`);
}

/** The messages of a conversation between two instants, oldest first; a bot's only when asked. */
export async function saidBetween(call: ProductCall, conv: string, from: string, to: string, me: string | undefined, bots: boolean): Promise<SaidLine[]> {
  const parts = convParts(conv);
  let msgs: readonly TeamsMessage[];
  if ('chat' in parts) {
    const got = await call(`/v1.0/me/chats/${encodeURIComponent(parts.chat)}/messages`, { $filter: `lastModifiedDateTime gt ${new Date(Date.parse(from) - EARLIER_MS).toISOString()}`, $orderby: 'lastModifiedDateTime desc', $top: '50' });
    if (got.status === 404) throw new HttpError(404, 'that chat is gone from Teams');
    if (got.status >= 300) throw new HttpError(502, `Teams answered ${got.status}`);
    msgs = (got.body as List<TeamsMessage>).value ?? [];
  } else {
    const at = `/v1.0/teams/${encodeURIComponent(parts.team)}/channels/${encodeURIComponent(parts.channel)}/messages/${encodeURIComponent(parts.root)}`;
    const [root, replies] = await Promise.all([call(at), call(`${at}/replies`, { $top: '50' })]);
    if (root.status === 404) throw new HttpError(404, 'that post is gone from Teams');
    if (root.status >= 300) throw new HttpError(502, `Teams answered ${root.status}`);
    msgs = [root.body as TeamsMessage, ...(replies.status < 300 ? ((replies.body as List<TeamsMessage>).value ?? []) : [])];
  }
  const lo = Date.parse(from);
  const hi = Date.parse(to);
  return msgs
    .filter((m) => (!m.messageType || m.messageType === 'message') && !m.deletedDateTime && m.createdDateTime)
    .filter((m) => bots || byPerson(m))
    .map((m) => ({ m, at: utc(m.createdDateTime!) }))
    .filter(({ at }) => Date.parse(at) >= lo && Date.parse(at) <= hi)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-LINES)
    .map(({ m, at }): SaidLine => {
      const text = wordsOf(m.body?.content);
      return { at, who: (m.from?.user ?? m.from?.application)?.displayName || 'someone', me: !!me && m.from?.user?.id === me, bot: !byPerson(m), text: text.length > WORDS ? `${text.slice(0, WORDS - 1).trimEnd()}…` : text || '(a card)' };
    });
}

/** Reads a chat's words as the person; refused when their tools cannot read Teams. */
export async function readSaid(ctx: AppContext, p: Principal, conv: string, from: string, to: string, bots: boolean): Promise<{ readonly lines: readonly SaidLine[] }> {
  convParts(conv);
  if (Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw badRequest('from and to are ISO instants, as the day hands them out');
  const opened = await openLive(ctx, { orgId: p.orgId, userId: p.userId, conversationId: p.conversation });
  if (!opened) throw new HttpError(409, "no tools of yours read Teams: an admin switches on a personal template with Microsoft 365 tools in Sprout's tools");
  if ('failed' in opened) throw new HttpError(503, `your tools could not be reached: ${opened.failed}`);
  const live = opened.open;
  try {
    const call = productReads(ctx, p, live, 'said')(GRAPH);
    if (!call) throw new HttpError(409, 'no tools of yours read Teams');
    const me = await teamsSelf(call, live.person).catch(() => ({ id: undefined }));
    const lines = await saidBetween(call, conv, from, to, me.id, bots);
    ctx.log.info('day.said.read', { userId: p.userId, lines: lines.length, channel: conv.startsWith('post:'), ...(p.viewAs ? { viewAsBy: p.viewAs.by } : {}) });
    await auditViewRead(ctx.db, p, 'said.read_as');
    return { lines };
  } catch (err) {
    if (err instanceof SignIn) {
      const link = signInLink(ctx, live.person);
      throw forbidden(`sign in for your tools once first${link ? `: ${link}` : ''}`);
    }
    if (err instanceof Error && err.message.startsWith('no read of yours')) throw new HttpError(409, 'no tools of yours read Teams');
    throw err;
  } finally {
    await endLive(ctx, p.orgId, live.id);
  }
}
