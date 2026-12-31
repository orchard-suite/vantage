/**
 * The names an issue tracker's import left here (VAN-5048): nobody the
 * admin area counts, and still somebody's work. This is where an admin
 * finds each, sees who of the people here it looks like, and joins it to
 * its person, so what the tracker filed under it is theirs. The hub only
 * suggests a match by name: a tracker that gives no address leaves nothing
 * to match on that is safe enough to act on by itself.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { audit } from '../../audit.ts';
import { mergePending } from '../../auth/identity.ts';
import { conflict, notFound } from '../../http.ts';
import { can, requireRoom } from '../../roles.ts';
import { mailOf, personAt, type HeldPerson, type People } from '../../shared/facts.ts';
import type { Act } from '../sprout-console/blocks.ts';
import { whoCounts } from './counted.ts';
import { pl } from './facts.ts';
import { NAMES_URL } from './paths.ts';
import type { Sheet, SheetRow } from './shape.ts';

const TRACKER = 'tracker:';
/** Fewer letters than this name too many people. */
const SHORT = 3;

/** What an imported name is called: never the id the hub keeps it by. */
export const calledName = (u: HeldPerson): string => u.displayName ?? u.email ?? 'An account with no name';

interface Account {
  readonly site: string;
  readonly id: string;
}
const accountsOf = (folk: People): ReadonlyMap<string, readonly Account[]> => {
  const out = new Map<string, Account[]>();
  for (const a of folk.addresses) {
    if (!a.address.startsWith(TRACKER)) continue;
    const [site = '', ...id] = a.address.slice(TRACKER.length).split('/');
    out.set(a.userId, [...(out.get(a.userId) ?? []), { site, id: id.join('/') }]);
  }
  return out;
};

const letters = (s: string | null | undefined): string => (s ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const local = (address: string): string => address.slice(0, address.indexOf('@'));

/** The one person here whose name, or the front of whose address, is this name's, by its id; none where it fits nobody, or more than one. */
export function looksLike(names: readonly HeldPerson[], folk: People): ReadonlyMap<string, HeldPerson> {
  const mail = mailOf(folk);
  const accounts = accountsOf(folk);
  const by = new Map<string, Set<HeldPerson>>();
  for (const u of folk.everyone) if (!u.disabled) for (const k of [letters(u.displayName), ...(mail.get(u.id) ?? []).map((a) => letters(local(a)))]) by.set(k, (by.get(k) ?? new Set<HeldPerson>()).add(u));
  return new Map(
    names.flatMap((u) => {
      const said = [u.displayName, u.email ? local(u.email) : '', ...(accounts.get(u.id) ?? []).map((a) => a.id)].map(letters).filter((k) => k.length >= SHORT);
      const fits = new Set(said.flatMap((k) => [...(by.get(k) ?? [])]));
      return fits.size === 1 ? [[u.id, [...fits][0]!] as const] : [];
    }),
  );
}

export interface ImportedName {
  readonly id: string;
  readonly name: string;
  /** Where it came from, and the address the tracker gave, if it gave one. */
  readonly from: string;
  readonly like?: HeldPerson;
}

/** Every imported name, whoever looks like somebody here first. */
export async function importedList(ctx: AppContext, orgId: string): Promise<{ readonly folk: People; readonly list: readonly ImportedName[] }> {
  const { folk, names } = await whoCounts(ctx, orgId);
  const accounts = accountsOf(folk);
  const like = looksLike(names, folk);
  const list = names
    .map((u): ImportedName => {
      const at = accounts.get(u.id) ?? [];
      const who = like.get(u.id);
      const from = [...at.map((a) => (u.displayName ? a.site : `${a.site}, account ${a.id}`)), ...(u.email && u.displayName ? [u.email] : [])];
      return { id: u.id, name: calledName(u), from: from.join(', '), ...(who ? { like: who } : {}) };
    })
    .sort((a, b) => Number(!a.like) - Number(!b.like) || a.name.localeCompare(b.name));
  return { folk, list };
}

/** What the form names a person by: their address, else their id. */
const refOf = (u: HeldPerson): string => u.email?.toLowerCase() ?? u.id;
const personName = (u: HeldPerson): string => u.displayName ?? refOf(u);

export const WHY = 'They are not counted, and nothing is asked about them. One counts once the person signs in, or the directory, a team, or a grant names them.';

/** The sheet of the imported names, with `first` on top while it is one: an address kept from before a join opens the list as it is now. */
export async function namesSheet(ctx: AppContext, reader: Principal, first?: string): Promise<Sheet> {
  const p = requireRoom(reader, 'people', 'read');
  const acts = can(p, 'people', 'act');
  const { folk, list } = await importedList(ctx, p.orgId);
  const asked = list.filter((x) => x.id === first);
  const join = (x: ImportedName): Act => ({
    kind: 'form',
    label: 'Join',
    form: {
      says: `Everything filed under ${x.name} becomes the work of the person you pick, and the next import knows them. It is not undone from here.`,
      method: 'POST',
      url: `${NAMES_URL}/${encodeURIComponent(x.id)}/join`,
      fields: [{ kind: 'person', id: 'person', label: 'Who it is', hint: 'A name', ...(x.like ? { value: { ref: refOf(x.like), name: personName(x.like) } } : {}) }],
      save: 'Join',
      done: 'Joined. The name is theirs now.',
    },
  });
  const row = (x: ImportedName): SheetRow => ({ mark: x.like ? 'gap' : '', name: x.name, line: [x.like ? `Looks like ${personName(x.like)}` : '', x.from].filter(Boolean).join('. '), ...(x.like ? { tone: 'warn' as const } : {}), ...(acts ? { act: join(x) } : {}) });
  const some = (title: string, of: readonly ImportedName[]): Sheet['groups'] => (of.length ? [{ title, rows: of.map(row) }] : []);
  const rest = list.filter((x) => x.id !== first);
  return {
    says: list.length ? `${pl(list.length, 'name')} an issue tracker mentioned. ${WHY}` : 'No name here came only from an issue tracker.',
    acts: [],
    groups: [...some('The one you asked for', asked), ...some('Looks like somebody here', rest.filter((x) => x.like)), ...some(asked.length || rest.some((x) => x.like) ? 'The rest' : 'Names', rest.filter((x) => !x.like))],
    ...(acts ? { roster: { person: folk.everyone.filter((u) => !u.disabled).map((u) => ({ ref: refOf(u), name: personName(u) })).sort((a, b) => a.name.localeCompare(b.name)) } } : {}),
  };
}

/** Joins one imported name to the person it is: its work and every address it was known by are theirs from now on. */
export async function joinName(ctx: AppContext, reader: Principal, id: string, person: string): Promise<{ readonly message: string }> {
  const p = requireRoom(reader, 'people', 'act');
  const { folk, names } = await whoCounts(ctx, p.orgId);
  const from = names.find((u) => u.id === id);
  if (!from) throw notFound('that imported name');
  const to = folk.everyone.find((u) => u.id === person) ?? personAt(folk, person);
  if (!to || names.some((u) => u.id === to.id)) throw notFound('that person; pick somebody the admin area counts');
  if (to.disabled) throw conflict(`${personName(to)} left, so nothing new is filed under them.`);
  await ctx.db.transaction(async (tx) => {
    // Held until the join is done: a sign-in, or another admin's press, may bring the same name in.
    const still = await tx.query('select 1 from users where id = $1 and org_id = $2 and pending_since is not null and merged_into is null and disabled_at is null for update', [id, p.orgId]);
    if (!still.length) throw conflict('That name was joined to somebody a moment ago.');
    await mergePending(tx, ctx.log, p.orgId, id, to.id, 'admin');
    await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'person.join', surface: p.surface, target: `user:${to.id}`, details: { from: id } });
  });
  return { message: `${calledName(from)} is ${personName(to)} now.` };
}
