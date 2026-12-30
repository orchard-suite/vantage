/**
 * Teams as a source of a person's day (VAN-3157, VAN-5056): their chats,
 * read on Graph as the person through their own reads at the gate. Each
 * message is one activity: what came to the person (said-in) and what they
 * wrote (said-out), and each call a chat's call-ended event tells is a
 * call. A call that leaves no chat event, such as one on a phone number, is
 * not here. Their teams' channels are a source of their own
 * (`microsoft-channels.ts`), so a person whose tools read chats and not
 * channels still sees their chats, and the filter says why channels are
 * missing.
 *
 * A message no person wrote (an app's or a bot's, a workflow's, a card
 * alone) is kept marked as a bot's, so the person's filter counts what it
 * hides and shows it on ask (`../lanes.ts`). A system line (someone joined,
 * a chat was renamed) is no message and is never kept. A message's words are
 * never kept: its card reads them live (`../said.ts`).
 *
 * Who the person is on Teams, their directory id and their organization's
 * tenant, is read from their own place in their chats and kept in memory,
 * by their address only.
 */
import type { Activity, DaySource, DayWindow, ProductCall } from '../activity.ts';
import { all, selfOf, utc, type Self } from './microsoft-mail.ts';
import { GRAPH } from './microsoft.ts';
/** The most chats a read looks into: the ones that moved last. */
const CHATS = 20;
const KEPT = 512;

export type List<T> = { readonly value?: readonly T[]; readonly '@odata.nextLink'?: string };

/** Who wrote a message, as Teams says it. */
export interface Identity {
  readonly id?: string;
  readonly displayName?: string | null;
  readonly tenantId?: string;
}
interface Member {
  readonly displayName?: string;
  readonly email?: string;
  readonly userId?: string;
  readonly tenantId?: string;
}
export interface Chat {
  readonly id: string;
  readonly topic?: string | null;
  readonly chatType?: string;
  readonly webUrl?: string;
  readonly lastMessagePreview?: { readonly createdDateTime?: string } | null;
  readonly members?: readonly Member[];
}
/** A chat's or a channel's message as Graph answers it. */
export interface TeamsMessage {
  readonly id: string;
  readonly replyToId?: string | null;
  readonly createdDateTime?: string;
  readonly deletedDateTime?: string | null;
  readonly messageType?: string;
  readonly from?: { readonly user?: Identity | null; readonly application?: Identity | null } | null;
  readonly body?: { readonly content?: string };
  readonly attachments?: readonly { readonly contentType?: string }[];
  readonly mentions?: readonly { readonly mentioned?: { readonly user?: Identity | null } | null }[];
  readonly webUrl?: string | null;
  readonly replies?: readonly TeamsMessage[];
  readonly eventDetail?: {
    readonly '@odata.type'?: string;
    readonly callDuration?: string;
    readonly callEventType?: string;
    readonly initiator?: { readonly user?: { readonly id?: string } | null };
    readonly callParticipants?: readonly { readonly participant?: { readonly user?: { readonly id?: string; readonly displayName?: string } | null } }[];
  } | null;
}

/** An ISO 8601 duration as Teams writes a call's length (PT1H2M3S), in milliseconds. */
export function durationMs(d: string | undefined): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(d ?? '');
  if (!m) return 0;
  return (((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 60 + Number(m[4] ?? 0)) * 1000;
}

const iso = (d: Date): string => d.toISOString();

/** A message's words as plain text: its HTML, its cards' places, and its entities taken out. */
export function wordsOf(html: string | undefined): string {
  return (html ?? '')
    .replace(/<attachment\b[^>]*>\s*<\/attachment>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Whether a person wrote a message: a person is its author, no app posted it for them, and it says more than a card. */
export function byPerson(m: TeamsMessage): boolean {
  if (!m.from?.user?.id || m.from.application) return false;
  const cards = (m.attachments ?? []).some((a) => a.contentType?.startsWith('application/vnd.microsoft.card.'));
  return !cards || wordsOf(m.body?.content).length > 0;
}

/** Who the person is on Teams: their directory id, and their organization's tenant, which tells a colleague from someone outside. */
export interface TeamsSelf {
  readonly id?: string;
  readonly tenant?: string;
  /** Their manager's directory id, so what the manager says, and what the person says to them, wears the manager's mark as mail does. */
  readonly boss?: string;
}

const selves = new Map<string, TeamsSelf>();

/** Forgets who each person is on Teams; a test starts clean with it. */
export const forgetTeams = (): void => selves.clear();

/**
 * The person's own place in their chats: their directory id when Graph gave
 * it, else the member their addresses name, else the one member in every
 * chat they hold, which can only be them.
 */
export function selfIn(chats: readonly Chat[], self: Self, boss?: string): TeamsSelf {
  const members = chats.flatMap((c) => c.members ?? []);
  const named = members.find((m) => (self.id && m.userId === self.id) || (m.email && self.addresses.has(m.email.toLowerCase())));
  const everywhere = chats.length > 1 ? [...new Set(chats[0]!.members?.map((m) => m.userId) ?? [])].filter((id) => id && chats.every((c) => c.members?.some((m) => m.userId === id))) : [];
  const id = self.id ?? named?.userId ?? (everywhere.length === 1 ? everywhere[0] : undefined);
  const me = named ?? members.find((m) => id && m.userId === id);
  return { ...(id ? { id } : {}), ...(me?.tenantId ? { tenant: me.tenantId } : {}), ...(boss ? { boss } : {}) };
}

/** The person's manager's directory id; none when they have none or it cannot be read. */
async function bossOf(call: ProductCall): Promise<string | undefined> {
  const got = await call('/v1.0/me/manager', { $select: 'id' }).catch(() => undefined);
  return got && got.status < 300 ? ((got.body as { id?: string }).id ?? undefined) : undefined;
}

/** The person's chats, the ones that moved last first. */
export async function chatsOf(call: ProductCall): Promise<readonly Chat[]> {
  const got = await call('/v1.0/me/chats', { $expand: 'members,lastMessagePreview', $orderby: 'lastMessagePreview/createdDateTime desc', $top: '50' });
  if (got.status >= 300) throw new Error(`Graph answered ${got.status} at /v1.0/me/chats`);
  return (got.body as List<Chat>).value ?? [];
}

/** Keeps who the person is on Teams, by their address, once both are known. */
function keepSelf(person: string | undefined, me: TeamsSelf): TeamsSelf {
  if (person && me.id && me.tenant) {
    selves.set(person, me);
    if (selves.size > KEPT) selves.delete(selves.keys().next().value!);
  }
  return me;
}

/** Who the person is on Teams: kept, or read from their place in their chats. */
export async function teamsSelf(call: ProductCall, person: string | undefined, chats?: readonly Chat[]): Promise<TeamsSelf> {
  const known = person ? selves.get(person) : undefined;
  if (known) return known;
  const [self, mine, boss] = await Promise.all([selfOf(call, person), chats ?? chatsOf(call).catch(() => []), bossOf(call)]);
  return keepSelf(person, selfIn(mine, self, boss));
}

/** Where a message was said: its conversation, what a person calls it, and the people it is between. */
export interface Where {
  readonly conv: string;
  readonly title: string;
  /** A channel's message: "Team › Channel". */
  readonly channel?: string;
  readonly href?: string;
  /** Who else is in a chat, for a message the person wrote; a channel names none. */
  readonly others?: readonly Member[];
}

/** One message as activity, or none when it is no message, was deleted, or falls outside the window. */
export function saidOf(m: TeamsMessage, where: Where, me: TeamsSelf, w: DayWindow, marks: { readonly mention?: boolean; readonly joined?: boolean } = {}): Activity | undefined {
  if ((m.messageType && m.messageType !== 'message') || m.deletedDateTime || !m.createdDateTime) return undefined;
  const at = utc(m.createdDateTime);
  if (Date.parse(at) < w.start.getTime() || Date.parse(at) >= w.end.getTime()) return undefined;
  const person = byPerson(m);
  const out = person && !!me.id && m.from?.user?.id === me.id;
  // A bot is named by its app; one that posts as the person (a flow of theirs) is named as that.
  const writer = person ? m.from?.user : (m.from?.application ?? (me.id && m.from?.user?.id === me.id ? { displayName: 'automations posting as you' } : m.from?.user));
  const outsider = (t: string | undefined): boolean => !!me.tenant && !!t && t !== me.tenant;
  const others = where.others ?? [];
  const first = others[0];
  const outside = out ? others.some((o) => outsider(o.tenantId)) : person && outsider(m.from?.user?.tenantId);
  // A colleague's face: who wrote to the person, or the one other person in a chat they wrote in.
  const manager = !!me.boss && (out ? others.some((o) => o.userId === me.boss) : person && m.from?.user?.id === me.boss);
  const photo = out ? (others.length === 1 && first?.userId && !outsider(first.tenantId) ? first.userId : undefined) : person && !outside ? m.from?.user?.id : undefined;
  const href = m.webUrl || where.href;
  return {
    id: `said:${where.conv}/${m.id}`,
    kind: out ? 'said-out' : 'said-in',
    at,
    title: where.title,
    who: out ? (where.channel ? [] : others.slice(0, 3).map((o) => o.displayName || 'someone')) : [writer?.displayName || 'someone'],
    ...(out && !where.channel ? { people: others.length } : {}),
    conv: where.conv,
    ...(where.channel ? { channel: where.channel } : {}),
    ...(href ? { href } : {}),
    ...(person ? {} : { bot: true }),
    ...(outside ? { outside: true } : {}),
    ...(manager ? { manager: true } : {}),
    ...(photo ? { photo } : {}),
    ...(marks.mention ? { mention: true } : {}),
    ...(marks.joined ? { joined: true } : {}),
  };
}

/** Pairs each message the person wrote with the newest one of its conversation that came to them before it. */
export function pairSaid(said: readonly Activity[]): Activity[] {
  const came = said.filter((a) => a.kind === 'said-in' && !a.bot);
  return said.map((a) => {
    if (a.kind !== 'said-out') return a;
    const to = came.filter((c) => c.conv === a.conv && Date.parse(c.at) <= Date.parse(a.at)).sort((x, y) => Date.parse(y.at) - Date.parse(x.at))[0];
    return to ? { ...a, replyTo: to.id } : a;
  });
}

/** A chat as a person calls it: its topic, or who else is in it. */
const chatName = (c: Chat, me: TeamsSelf): string => c.topic || (c.members ?? []).filter((x) => x.userId !== me.id).map((x) => x.displayName ?? 'someone').join(', ') || 'a chat';

/** A chat's call-ended event as a call: its length and who was on it. Calls held in a meeting's chat are its meeting. */
function callOf(m: TeamsMessage, c: Chat, me: TeamsSelf): Activity | undefined {
  const d = m.eventDetail;
  if (m.messageType !== 'systemEventMessage' || d?.['@odata.type'] !== '#microsoft.graph.callEndedEventMessageDetail' || d.callEventType === 'meeting' || !m.createdDateTime) return undefined;
  const end = utc(m.createdDateTime);
  const others = (d.callParticipants ?? []).map((x) => x.participant?.user).filter((u) => u && u.id !== me.id).map((u) => u!.displayName || 'someone');
  const title = c.topic || others.join(', ') || chatName(c, me);
  return { id: `call:${m.id}`, kind: 'call', at: new Date(Date.parse(end) - durationMs(d.callDuration)).toISOString(), end, title, who: others.slice(0, 4), people: others.length + 1, dir: me.id && d.initiator?.user?.id === me.id ? 'out' : 'in', ...(c.webUrl ? { href: c.webUrl } : {}) };
}

/** The person's chats that moved in the window: each message said in them, and each call they hold. */
export async function chatDay(call: ProductCall, w: DayWindow, person: string | undefined): Promise<Activity[]> {
  const chats = await chatsOf(call);
  const me = await teamsSelf(call, person, chats);
  const recent = chats.filter((c) => Date.parse(c.lastMessagePreview?.createdDateTime ?? '') >= w.start.getTime()).slice(0, CHATS);
  const found = await Promise.all(
    recent.map(async (c): Promise<Activity[]> => {
      // A chat Teams will not open, such as one the person has left, leaves the rest of the day.
      const msgs = await all<TeamsMessage>(call, `/v1.0/me/chats/${encodeURIComponent(c.id)}/messages`, { $filter: `lastModifiedDateTime gt ${iso(w.start)} and lastModifiedDateTime lt ${iso(w.end)}`, $orderby: 'lastModifiedDateTime desc', $top: '50' }).catch((err: Error) => {
        if (err.message.startsWith('no read of yours')) throw err;
        return [];
      });
      const where: Where = { conv: `chat:${c.id}`, title: chatName(c, me), ...(c.webUrl ? { href: c.webUrl } : {}), others: (c.members ?? []).filter((x) => x.userId !== me.id) };
      // A call is a one on one's or a group's; a meeting's chat holds its meeting's.
      return msgs.flatMap((m) => [...(c.chatType === 'meeting' ? [] : [callOf(m, c, me)]), saidOf(m, where, me, w)].filter((a): a is Activity => !!a));
    }),
  );
  return pairSaid(found.flat());
}

export const teamsSource: DaySource = {
  name: 'teams',
  live: true,
  kinds: ['said-in', 'said-out', 'call'],
  async read(_ctx, _p, w, tools) {
    const call = tools.reads(GRAPH);
    if (!call) return { activity: [], gap: tools.gap ?? (tools.behind?.(GRAPH) ? 'waiting' : 'unreached') };
    // A person whose tools reach Graph and not their chats has no Teams tool: that is a gap, never an empty day.
    try {
      return { activity: await chatDay(call, w, tools.person) };
    } catch (err) {
      if ((err as Error).message.startsWith('no read of yours')) return { activity: [], gap: tools.behind?.(GRAPH) ? 'waiting' : 'unreached' };
      throw err;
    }
  },
};
