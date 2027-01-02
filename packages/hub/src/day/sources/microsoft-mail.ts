/**
 * A person's mail for their day, read on Graph as them (VAN-3157): what
 * came, wherever it sits now, and what they sent. Each mail that came says
 * whether it came from outside the organization, from an inside mailbox
 * that is no person (an alert), or from a colleague (with their directory
 * id, for their photo); from their manager, marked important, or sorted
 * out of Focused; whether they replied to it or
 * forwarded it; and whether it was deleted, archived, or filed since. A
 * sent mail carries the same marks for whom it went to, and one that
 * answers a mail of the same day names it, and that mail names its answer.
 * A mail a person wrote to the reader by name, the newest of its
 * conversation, is still owed a reply until they answer, delete, or archive
 * it; one from a list, a machine, or a calendar never is.
 *
 * Only the ids of the person's well-known folders are kept, in memory, so
 * a read costs no call to find them again. The organization's domains, the
 * manager's address, and who in the directory each mail is from or to are read with
 * the day and dropped with it. A mark the directory cannot back is left
 * off: unread domains mark nothing outside, and an unread directory marks
 * no alert.
 */
import type { Activity, DayWindow, MovedTo, ProductCall } from '../activity.ts';

/** The most pages of one list a read follows. */
const PAGES = 4;
/** The most folders of the person's own a read names. */
const NAMED = 6;
const KEPT = 256;
/** Outlook's last verb on a mail (PidTagLastVerbExecuted): 102 reply, 103 reply all, 104 forward. */
const VERB = 'Integer 0x1081';
/** The header a mail sent to a list carries: a person writes none. */
const LIST = 'String {00020386-0000-0000-C000-000000000046} Name List-Unsubscribe';
/** Addresses nobody reads. */
const NO_REPLY = /^(?:[^@]*[._+-])?(?:no|do-?not)[._-]?reply|^(?:notifications?|mailer-daemon|postmaster|bounces?|newsletter|marketing)[^@]*@/i;
/** A mail an out of office sent by itself. */
const AUTOMATIC = /^(?:automatic reply|auto(?:matic)?[- ]?reply|out of office)\b/i;
/** Whether no person wrote a mail: nobody reads its address, or it was sent by itself. */
export const byMachine = (from: string, subject: string): boolean => NO_REPLY.test(from) || AUTOMATIC.test(subject);
const WELL_KNOWN = ['inbox', 'deleteditems', 'archive', 'sentitems', 'drafts', 'outbox', 'junkemail'] as const;
type WellKnown = (typeof WELL_KNOWN)[number];

export type Address = { readonly emailAddress?: { readonly name?: string; readonly address?: string } };
interface Message {
  readonly id: string;
  readonly '@odata.type'?: string;
  readonly subject?: string;
  readonly from?: Address;
  readonly toRecipients?: readonly Address[];
  readonly ccRecipients?: readonly Address[];
  readonly receivedDateTime?: string;
  readonly sentDateTime?: string;
  readonly webLink?: string;
  readonly parentFolderId?: string;
  readonly importance?: string;
  readonly inferenceClassification?: string;
  readonly conversationId?: string;
  readonly singleValueExtendedProperties?: readonly { readonly id?: string; readonly value?: string }[];
}
type List<T> = { readonly value?: readonly T[]; readonly '@odata.nextLink'?: string };

export const nameOf = (a: Address | undefined): string => a?.emailAddress?.name || a?.emailAddress?.address || 'someone';
export const addressOf = (a: Address | undefined): string => a?.emailAddress?.address?.toLowerCase() ?? '';
/** Graph's times are UTC, with no zone mark when no zone is asked for. */
export const utc = (t: string): string => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(t) ? t : `${t}Z`).toISOString();
const iso = (d: Date): string => d.toISOString();

/** Graph answered a list with an error. */
export class GraphRefused extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`Graph answered ${status} at ${path}`);
  }
}

/** Every item of a list, following its next page a few times. */
export async function all<T>(call: ProductCall, path: string, query: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let at: { path: string; query: Record<string, string> } | undefined = { path, query };
  for (let page = 0; at && page < PAGES; page++) {
    const got = await call(at.path, at.query);
    if (got.status >= 300) throw new GraphRefused(got.status, at.path);
    const list = got.body as List<T>;
    out.push(...(list.value ?? []));
    const next = list['@odata.nextLink'] ? new URL(list['@odata.nextLink']) : undefined;
    at = next ? { path: next.pathname, query: Object.fromEntries(next.searchParams) } : undefined;
  }
  return out;
}

/** The ids of each person's well-known folders, by their address; ids only, in memory. */
const foldersOf = new Map<string, ReadonlyMap<string, WellKnown>>();

/** Forgets the folder ids the source keeps; a test starts clean with it. */
export const forgetFolders = (): void => {
  foldersOf.clear();
  listsRefused = false;
};

/** Which well-known folder each folder id is. A folder the mailbox lacks, such as an archive never made, is left out. */
export async function wellKnown(call: ProductCall, person: string | undefined): Promise<ReadonlyMap<string, WellKnown>> {
  const known = person ? foldersOf.get(person) : undefined;
  if (known) return known;
  const got = await Promise.all(WELL_KNOWN.map(async (name) => ({ name, got: await call(`/v1.0/me/mailFolders/${name}`, { $select: 'id' }) })));
  const out = new Map(got.flatMap(({ name, got: g }) => (g.status < 300 && (g.body as { id?: string }).id ? [[(g.body as { id: string }).id, name] as const] : [])));
  if (person && [...out.values()].includes('inbox')) {
    foldersOf.set(person, out);
    if (foldersOf.size > KEPT) foldersOf.delete(foldersOf.keys().next().value!);
  }
  return out;
}

/**
 * The domains the organization owns, lower case; none when the organization
 * cannot be read. An organization holds many domains, so the person's own
 * is never a stand-in: a colleague on another would read as outside.
 */
export async function domainsOf(call: ProductCall): Promise<ReadonlySet<string>> {
  const got = await call('/v1.0/organization', { $select: 'verifiedDomains' }).catch(() => undefined);
  if (!got || got.status >= 300) return new Set();
  return new Set(((got.body as List<{ verifiedDomains?: readonly { name?: string }[] }>).value ?? []).flatMap((o) => o.verifiedDomains ?? []).flatMap((d) => (d.name ? [d.name.toLowerCase()] : [])));
}

/** How many addresses one directory read asks about: Graph takes at most 15 values in an `in` filter. */
const ASKED = 15;

/** Who in the directory an address is: a person, with their id for their photo, or a mailbox that is no person. */
export type Sender = { readonly person: true; readonly id: string } | { readonly person: false };

/**
 * Who in the directory sent each inside mail, by address; none when the
 * directory cannot be read. A user with a given name or a surname is a
 * person; one with neither (a shared mailbox) or an address no user holds
 * (a group, an app) is not.
 */
export async function sendersOf(call: ProductCall, addresses: readonly string[]): Promise<ReadonlyMap<string, Sender> | undefined> {
  const asked = [...new Set(addresses)].filter((a) => a.includes('@') && !a.includes("'"));
  if (!asked.length) return new Map();
  const out = new Map<string, Sender>();
  for (let i = 0; i < asked.length; i += ASKED) {
    const part = asked.slice(i, i + ASKED);
    const got = await call('/v1.0/users', { $filter: `mail in (${part.map((a) => `'${a}'`).join(',')})`, $select: 'id,givenName,surname,mail', $top: String(ASKED) }).catch(() => undefined);
    if (!got || got.status >= 300) return undefined;
    const users = (got.body as List<{ id?: string; givenName?: string | null; surname?: string | null; mail?: string | null }>).value ?? [];
    for (const a of part) {
      const u = users.find((x) => x.mail?.toLowerCase() === a);
      out.set(a, u?.id && (u.givenName || u.surname) ? { person: true, id: u.id } : { person: false });
    }
  }
  return out;
}

/** Who the person is on Graph: their directory id, and every address mail reaches them at, lower case. */
export interface Self {
  readonly id?: string;
  readonly addresses: ReadonlySet<string>;
}

/** The person as Graph knows them: a meeting or a chat may name them by any address their mailbox holds, not only the one they sign in with; their sign-in address alone when Graph cannot say. */
export async function selfOf(call: ProductCall, person: string | undefined): Promise<Self> {
  const got = await call('/v1.0/me', { $select: 'id,mail,userPrincipalName,proxyAddresses' }).catch(() => undefined);
  const me = got && got.status < 300 ? (got.body as { id?: string; mail?: string | null; userPrincipalName?: string; proxyAddresses?: readonly string[] }) : {};
  const smtp = (me.proxyAddresses ?? []).filter((a) => /^smtp:/i.test(a)).map((a) => a.slice(5));
  const addresses = new Set([person, me.mail, me.userPrincipalName, ...smtp].flatMap((a) => (a ? [a.toLowerCase()] : [])));
  return { ...(me.id ? { id: me.id } : {}), addresses };
}

/** The person's manager's address, lower case; none when they have none or it cannot be read. */
export async function managerOf(call: ProductCall): Promise<string | undefined> {
  const got = await call('/v1.0/me/manager', { $select: 'mail,userPrincipalName' }).catch(() => undefined);
  if (!got || got.status >= 300) return undefined;
  const m = got.body as { mail?: string | null; userPrincipalName?: string };
  return (m.mail || m.userPrincipalName)?.toLowerCase();
}

/** Whether an address is outside the organization. An address with no domain, such as Exchange's own for a colleague, is inside. */
export function outsideOf(address: string, domains: ReadonlySet<string>): boolean {
  const domain = address.split('@')[1];
  if (!domain || !domains.size) return false;
  return ![...domains].some((d) => domain === d || domain.endsWith(`.${d}`));
}

const MOVED: Partial<Record<WellKnown, MovedTo>> = { deleteditems: 'deleted', archive: 'archived', junkemail: 'filed' };
const NOT_IN: ReadonlySet<WellKnown> = new Set(['sentitems', 'drafts', 'outbox']);

/** A mail with the conversation it is in, which the read uses to pair replies and then drops. */
export type Threaded = Activity & { readonly thread?: string; /** A person wrote it to the reader by name, so it asks for a reply. */ readonly wants?: boolean };

/** What the read needs to mark each mail that came. */
export interface MailMarks {
  readonly folders: ReadonlyMap<string, WellKnown>;
  readonly domains: ReadonlySet<string>;
  readonly manager?: string;
  /** Who in the directory sent each inside mail, by address; none when it was not read. */
  readonly senders?: ReadonlyMap<string, Sender>;
  /** Every address the person is reached at: a mail that names none of them in To or Cc came through a list. None read marks no mail so. */
  readonly self?: ReadonlySet<string>;
}

/** The names of the person's own folders that hold mail of the day, a few at most. */
async function folderNames(call: ProductCall, ids: readonly string[]): Promise<Map<string, string>> {
  const named = await Promise.all(
    [...new Set(ids)].slice(0, NAMED).map(async (id) => {
      const got = await call(`/v1.0/me/mailFolders/${encodeURIComponent(id)}`, { $select: 'displayName' }).catch(() => undefined);
      const name = got && got.status < 300 ? (got.body as { displayName?: string }).displayName : undefined;
      return name ? ([id, name] as const) : undefined;
    }),
  );
  return new Map(named.filter((n) => n !== undefined));
}

/** One mail that came, with its marks. */
function cameOf(m: Message, marks: MailMarks, names: ReadonlyMap<string, string>): Threaded {
  const from = addressOf(m.from);
  const folder = m.parentFolderId ? marks.folders.get(m.parentFolderId) : undefined;
  const moved: MovedTo | undefined = !m.parentFolderId || !marks.folders.size || folder === 'inbox' ? undefined : folder ? MOVED[folder] : 'filed';
  const verb = Number(m.singleValueExtendedProperties?.find((p) => p.id?.toLowerCase() === VERB.toLowerCase())?.value);
  const named = moved === 'filed' && m.parentFolderId ? (folder === 'junkemail' ? 'Junk Email' : names.get(m.parentFolderId)) : undefined;
  const outside = !!from && outsideOf(from, marks.domains);
  const sender = !outside && from ? marks.senders?.get(from) : undefined;
  const listed = m.singleValueExtendedProperties?.some((p) => p.id?.toLowerCase() === LIST.toLowerCase() && p.value);
  const machine = byMachine(from, m.subject ?? '') || (m['@odata.type'] ?? '').startsWith('#microsoft.graph.eventMessage');
  const person = sender?.person || (outside && m.inferenceClassification !== 'other');
  const wants = person && !listed && !machine && !!marks.self?.size && (m.toRecipients ?? []).some((a) => marks.self!.has(addressOf(a)));
  return {
    id: `mail:${m.id}`,
    kind: 'mail-in',
    at: utc(m.receivedDateTime!),
    title: m.subject || '(no subject)',
    who: [nameOf(m.from)],
    ...(m.webLink ? { href: m.webLink } : {}),
    ...(outside ? { outside: true } : {}),
    ...(sender ? (sender.person ? { photo: sender.id } : { alert: true }) : {}),
    ...(from && marks.manager && from === marks.manager ? { manager: true } : {}),
    ...(m.importance === 'high' ? { important: true } : {}),
    ...(marks.self?.size && ![...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].some((a) => marks.self!.has(addressOf(a))) ? { listed: true } : {}),
    ...(m.inferenceClassification === 'other' ? { other: true } : {}),
    ...(verb === 102 || verb === 103 ? { answered: 'replied' as const } : verb === 104 ? { answered: 'forwarded' as const } : {}),
    ...(moved ? { moved } : {}),
    ...(named ? { folder: named } : {}),
    ...(m.conversationId ? { thread: m.conversationId } : {}),
    ...(wants ? { wants } : {}),
  };
}

const CAME = 'id,subject,from,toRecipients,ccRecipients,receivedDateTime,webLink,parentFolderId,importance,inferenceClassification,conversationId';

/** Whether Graph refused to say which mail came from a list, beside the last verb; it then reads the verb alone. */
let listsRefused = false;

/** The mail that came in the window, wherever it sits now, with its marks; the inbox alone when the whole mailbox cannot be read. */
export async function mailIn(call: ProductCall, w: DayWindow, marks: MailMarks): Promise<Threaded[]> {
  const window = `receivedDateTime ge ${iso(w.start)} and receivedDateTime lt ${iso(w.end)}`;
  const read = async (path: string): Promise<Message[]> => {
    const query = (ids: readonly string[]): Record<string, string> => ({ $filter: window, $select: CAME, $expand: `singleValueExtendedProperties($filter=${ids.map((id) => `id eq '${id}'`).join(' or ')})`, $orderby: 'receivedDateTime desc', $top: '100' });
    if (listsRefused) return all<Message>(call, path, query([VERB]));
    try {
      return await all<Message>(call, path, query([VERB, LIST]));
    } catch (err) {
      if (!(err instanceof GraphRefused) || err.status !== 400) throw err;
      listsRefused = true;
      return all<Message>(call, path, query([VERB]));
    }
  };
  const everywhere = marks.folders.size ? await read('/v1.0/me/messages').catch(() => undefined) : undefined;
  const got = everywhere ?? (await read('/v1.0/me/mailFolders/inbox/messages'));
  const came = got.filter((m) => m.receivedDateTime && !NOT_IN.has(marks.folders.get(m.parentFolderId ?? '') ?? 'inbox'));
  const own = came.flatMap((m) => (m.parentFolderId && !marks.folders.has(m.parentFolderId) ? [m.parentFolderId] : []));
  // Only an organization whose domains were read tells inside from outside, so only it asks the directory.
  const inside = marks.domains.size ? came.map((m) => addressOf(m.from)).filter((a) => a && !outsideOf(a, marks.domains)) : [];
  const [names, senders] = await Promise.all([own.length && everywhere ? folderNames(call, own) : new Map<string, string>(), inside.length ? sendersOf(call, inside) : undefined]);
  const marked = { ...marks, ...(everywhere ? {} : { folders: new Map() }), ...(senders ? { senders } : {}) };
  return came.map((m) => cameOf(m, marked, names));
}

/**
 * The mail the person sent in the window, marked like mail that came: the
 * face it shows is its first recipient's, with their directory id for their
 * photo when they are a colleague; it went to the manager when any
 * recipient is the manager, and outside when any recipient is outside.
 */
export async function mailOut(call: ProductCall, w: DayWindow, marks: Pick<MailMarks, 'domains' | 'manager'>, said?: (counts: Readonly<Record<string, number>>) => void): Promise<Threaded[]> {
  const got = await all<Message>(call, '/v1.0/me/mailFolders/sentitems/messages', { $filter: `sentDateTime ge ${iso(w.start)} and sentDateTime lt ${iso(w.end)}`, $select: 'id,subject,toRecipients,sentDateTime,webLink,conversationId', $orderby: 'sentDateTime desc', $top: '100' });
  const sent = got.filter((m) => m.sentDateTime);
  const firsts = marks.domains.size ? sent.map((m) => addressOf(m.toRecipients?.[0])).filter((a) => a && !outsideOf(a, marks.domains)) : [];
  const people = firsts.length ? await sendersOf(call, firsts) : undefined;
  const firstOf = sent.map((m) => addressOf(m.toRecipients?.[0]));
  said?.({ sent: sent.length, plain: firstOf.filter((a) => a && !a.includes('@')).length, inside: firsts.length, read: people ? 1 : 0, people: [...(people?.values() ?? [])].filter((p) => p.person).length });
  return sent.map((m) => {
    const to = (m.toRecipients ?? []).map(addressOf);
    const first = people?.get(to[0] ?? '');
    return {
      id: `sent:${m.id}`,
      kind: 'mail-out' as const,
      at: utc(m.sentDateTime!),
      title: m.subject || '(no subject)',
      who: (m.toRecipients ?? []).slice(0, 3).map(nameOf),
      people: m.toRecipients?.length ?? 0,
      ...(m.webLink ? { href: m.webLink } : {}),
      ...(to.some((a) => a && outsideOf(a, marks.domains)) ? { outside: true } : {}),
      ...(first?.person ? { photo: first.id } : {}),
      ...(marks.manager && to.includes(marks.manager) ? { manager: true } : {}),
      ...(m.conversationId ? { thread: m.conversationId } : {}),
    };
  });
}

/** Pairs each sent mail with the newest mail of its conversation that came before it, marks the mail still owed a reply, and drops the conversations. */
export function pairReplies(came: readonly Threaded[], sent: readonly Threaded[]): { came: Activity[]; sent: Activity[] } {
  const answer = new Map<string, string>();
  const at = (m: Activity): number => Date.parse(m.at);
  const out = sent.map(({ thread, wants: _w, ...s }): Activity => {
    const to = thread ? came.filter((c) => c.thread === thread && at(c) <= at(s)).sort((a, b) => at(b) - at(a))[0] : undefined;
    if (!to) return s;
    if (!answer.has(to.id)) answer.set(to.id, s.id);
    return { ...s, replyTo: to.id };
  });
  const later = (c: Threaded): boolean => !!c.thread && (came.some((o) => o.id !== c.id && o.thread === c.thread && at(o) > at(c)) || sent.some((o) => o.thread === c.thread && at(o) >= at(c)));
  return {
    came: came.map((m): Activity => {
      const { thread: _t, wants, ...c } = m;
      const a = answer.get(c.id);
      const owed = wants && !a && !c.answered && c.moved !== 'deleted' && c.moved !== 'archived' && !later(m);
      return { ...c, ...(a ? { answer: a, answered: c.answered ?? 'replied' } : {}), ...(owed ? { owed } : {}) };
    }),
    sent: out,
  };
}
