/**
 * A person's mail for their day, read on Graph as them (VAN-3157): what
 * came, wherever it sits now, and what they sent. Each mail that came says
 * whether it came from outside the organization, from their manager, marked
 * important, or sorted out of Focused; whether they replied to it or
 * forwarded it; and whether it was deleted, archived, or filed since. A
 * sent mail that answers a mail of the same day names it, and that mail
 * names its answer.
 *
 * Only the ids of the person's well-known folders are kept, in memory, so
 * a read costs no call to find them again. The organization's domains and
 * the manager's address are read with the day and dropped with it.
 */
import type { Activity, DayWindow, MovedTo, ProductCall } from '../activity.ts';

/** The most pages of one list a read follows. */
const PAGES = 4;
/** The most folders of the person's own a read names. */
const NAMED = 6;
const KEPT = 256;
/** Outlook's last verb on a mail (PidTagLastVerbExecuted): 102 reply, 103 reply all, 104 forward. */
const VERB = 'Integer 0x1081';
const WELL_KNOWN = ['inbox', 'deleteditems', 'archive', 'sentitems', 'drafts', 'outbox', 'junkemail'] as const;
type WellKnown = (typeof WELL_KNOWN)[number];

export type Address = { readonly emailAddress?: { readonly name?: string; readonly address?: string } };
interface Message {
  readonly id: string;
  readonly subject?: string;
  readonly from?: Address;
  readonly toRecipients?: readonly Address[];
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
const addressOf = (a: Address | undefined): string => a?.emailAddress?.address?.toLowerCase() ?? '';
/** Graph's times are UTC, with no zone mark when no zone is asked for. */
export const utc = (t: string): string => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(t) ? t : `${t}Z`).toISOString();
const iso = (d: Date): string => d.toISOString();

/** Every item of a list, following its next page a few times. */
export async function all<T>(call: ProductCall, path: string, query: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let at: { path: string; query: Record<string, string> } | undefined = { path, query };
  for (let page = 0; at && page < PAGES; page++) {
    const got = await call(at.path, at.query);
    if (got.status >= 300) throw new Error(`Graph answered ${got.status} at ${at.path}`);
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
export const forgetFolders = (): void => foldersOf.clear();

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

/** The domains the organization owns, lower case; the person's own domain when the organization cannot be read. */
export async function domainsOf(call: ProductCall, person: string | undefined): Promise<ReadonlySet<string>> {
  const own = person?.split('@')[1]?.toLowerCase();
  const got = await call('/v1.0/organization', { $select: 'verifiedDomains' }).catch(() => undefined);
  const listed = got && got.status < 300 ? ((got.body as List<{ verifiedDomains?: readonly { name?: string }[] }>).value ?? []).flatMap((o) => o.verifiedDomains ?? []).flatMap((d) => (d.name ? [d.name.toLowerCase()] : [])) : [];
  return new Set([...listed, ...(own ? [own] : [])]);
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
export type Threaded = Activity & { readonly thread?: string };

/** What the read needs to mark each mail that came. */
export interface MailMarks {
  readonly folders: ReadonlyMap<string, WellKnown>;
  readonly domains: ReadonlySet<string>;
  readonly manager?: string;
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
  return {
    id: `mail:${m.id}`,
    kind: 'mail-in',
    at: utc(m.receivedDateTime!),
    title: m.subject || '(no subject)',
    who: [nameOf(m.from)],
    ...(m.webLink ? { href: m.webLink } : {}),
    ...(from && outsideOf(from, marks.domains) ? { outside: true } : {}),
    ...(from && marks.manager && from === marks.manager ? { manager: true } : {}),
    ...(m.importance === 'high' ? { important: true } : {}),
    ...(m.inferenceClassification === 'other' ? { other: true } : {}),
    ...(verb === 102 || verb === 103 ? { answered: 'replied' as const } : verb === 104 ? { answered: 'forwarded' as const } : {}),
    ...(moved ? { moved } : {}),
    ...(named ? { folder: named } : {}),
    ...(m.conversationId ? { thread: m.conversationId } : {}),
  };
}

const CAME = 'id,subject,from,receivedDateTime,webLink,parentFolderId,importance,inferenceClassification,conversationId';

/** The mail that came in the window, wherever it sits now, with its marks; the inbox alone when the whole mailbox cannot be read. */
export async function mailIn(call: ProductCall, w: DayWindow, marks: MailMarks): Promise<Threaded[]> {
  const window = `receivedDateTime ge ${iso(w.start)} and receivedDateTime lt ${iso(w.end)}`;
  const query = { $filter: window, $select: CAME, $expand: `singleValueExtendedProperties($filter=id eq '${VERB}')`, $orderby: 'receivedDateTime desc', $top: '100' };
  const everywhere = marks.folders.size ? await all<Message>(call, '/v1.0/me/messages', query).catch(() => undefined) : undefined;
  const got = everywhere ?? (await all<Message>(call, '/v1.0/me/mailFolders/inbox/messages', query));
  const came = got.filter((m) => m.receivedDateTime && !NOT_IN.has(marks.folders.get(m.parentFolderId ?? '') ?? 'inbox'));
  const own = came.flatMap((m) => (m.parentFolderId && !marks.folders.has(m.parentFolderId) ? [m.parentFolderId] : []));
  const names = own.length && everywhere ? await folderNames(call, own) : new Map<string, string>();
  return came.map((m) => cameOf(m, everywhere ? marks : { ...marks, folders: new Map() }, names));
}

/** The mail the person sent in the window. */
export async function mailOut(call: ProductCall, w: DayWindow): Promise<Threaded[]> {
  const got = await all<Message>(call, '/v1.0/me/mailFolders/sentitems/messages', { $filter: `sentDateTime ge ${iso(w.start)} and sentDateTime lt ${iso(w.end)}`, $select: 'id,subject,toRecipients,sentDateTime,webLink,conversationId', $orderby: 'sentDateTime desc', $top: '100' });
  return got
    .filter((m) => m.sentDateTime)
    .map((m) => ({ id: `sent:${m.id}`, kind: 'mail-out' as const, at: utc(m.sentDateTime!), title: m.subject || '(no subject)', who: (m.toRecipients ?? []).slice(0, 3).map(nameOf), people: m.toRecipients?.length ?? 0, ...(m.webLink ? { href: m.webLink } : {}), ...(m.conversationId ? { thread: m.conversationId } : {}) }));
}

/** Pairs each sent mail with the newest mail of its conversation that came before it, and drops the conversations. */
export function pairReplies(came: readonly Threaded[], sent: readonly Threaded[]): { came: Activity[]; sent: Activity[] } {
  const answer = new Map<string, string>();
  const out = sent.map(({ thread, ...s }): Activity => {
    const to = thread ? came.filter((c) => c.thread === thread && Date.parse(c.at) <= Date.parse(s.at)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] : undefined;
    if (!to) return s;
    if (!answer.has(to.id)) answer.set(to.id, s.id);
    return { ...s, replyTo: to.id };
  });
  return {
    came: came.map(({ thread: _t, ...c }): Activity => {
      const a = answer.get(c.id);
      return a ? { ...c, answer: a, answered: c.answered ?? 'replied' } : c;
    }),
    sent: out,
  };
}
