/**
 * Key codes (VAN-3144). A space holds one code and one counter for its
 * work: every item filed there takes the code and the next number,
 * whatever its kind. A series is a counter, and a code names it. A kind
 * keeps a series of its own only while it mirrors a tracker, whose tickets
 * bring their own numbers, or until its items move to their space's code
 * (`rekey.ts`). A code a series no longer carries is retired: it still
 * finds every item it named. A retired code that never named an item is
 * free, and one that did is taken again only by a rename that confirms
 * it, which ends its old keys (`code-rename.ts`).
 */
import { PREFIX_PATTERN } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { badRequest } from '../http.ts';
import type { KindRow } from './kinds.ts';

/** The longest a code may be. */
const CODE_MAX = 12;

/** What an item is filed under: its series, its number there, and the key the two make now. */
export interface Minted {
  readonly series: string;
  readonly number: number;
  readonly key: string;
}

export interface CodeRow {
  readonly org_id: string;
  readonly code: string;
  readonly series_id: string;
  readonly home_id: string;
  readonly kind_id: string | null;
  readonly retired_at: Date | null;
}

/** The letters and digits of a name, in upper case, word by word. */
function wordsOf(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => w.replace(/^[0-9]+/, ''))
    .filter(Boolean);
}

/**
 * The codes a person's space may take, the first one first (VAN-3144):
 * with two parts to the name, the first letter of the first and the first
 * three of the last; with one, its first four letters. Each later one
 * takes one more letter of the name. A digit is never added.
 */
export function personCodes(name: string): string[] {
  const words = wordsOf(name).map((w) => w.replace(/[0-9]/g, ''))
    .filter(Boolean);
  if (!words.length) return [];
  const out: string[] = [];
  if (words.length === 1) {
    for (let n = 4; n <= Math.min(CODE_MAX, words[0]!.length); n++) out.push(words[0]!.slice(0, n));
    if (!out.length) out.push(words[0]!);
  } else {
    const first = words[0]!;
    const last = words[words.length - 1]!;
    for (let n = 3; n <= last.length && n + 1 <= CODE_MAX; n++) out.push(first[0]! + last.slice(0, n));
    if (!out.length) out.push(first[0]! + last);
    for (let n = 2; n <= first.length && n + last.length <= CODE_MAX; n++) out.push(first.slice(0, n) + last);
  }
  return [...new Set(out.filter((c) => PREFIX_PATTERN.test(c)))];
}

/** The codes a team's space may take: its name's initials when it has several words, else its first four letters; each later one takes one more letter. */
export function teamCodes(name: string): string[] {
  const words = wordsOf(name);
  if (!words.length) return [];
  const out: string[] = [];
  if (words.length > 1) {
    const initials = words.map((w) => w[0]).join('').slice(0, 6);
    const last = words[words.length - 1]!;
    out.push(initials);
    for (let n = 2; n <= last.length && initials.length + n - 1 <= CODE_MAX; n++) out.push(initials + last.slice(1, n));
  } else {
    for (let n = 4; n <= Math.min(CODE_MAX, words[0]!.length); n++) out.push(words[0]!.slice(0, n));
    if (!out.length) out.push(words[0]!);
  }
  return [...new Set(out.filter((c) => PREFIX_PATTERN.test(c)))];
}

/** What holds a code in the organization: a registry, a series now, or old keys a series gave up; undefined when it is free. */
export async function codeTaken(db: Db, orgId: string, code: string): Promise<'registry' | 'code' | 'retired' | undefined> {
  if (await maybe(db, 'select 1 as x from decision_registries where org_id = $1 and prefix = $2', [orgId, code])) return 'registry';
  const c = await maybe<{ retired_at: Date | null }>(db, 'select retired_at from key_codes where org_id = $1 and code = $2', [orgId, code]);
  if (!c) return undefined;
  if (!c.retired_at) return 'code';
  return (await keysUnder(db, orgId, code)) ? 'retired' : undefined;
}

/** How many keys items held under a code: the keys taking a retired code again would end. */
export async function keysUnder(db: Db, orgId: string, code: string): Promise<number> {
  return Number((await db.query<{ n: number }>("select count(*)::int as n from item_keys where org_id = $1 and key like $2 || '-%'", [orgId, code]))[0]!.n);
}

/**
 * Puts a retired code back in the pool before a series takes it: its row
 * goes, and so does every old key it still finds, which then names the
 * new series' item, or none. Answers how many keys it ended. The caller
 * holds the transaction, and has checked the code is retired and that
 * ending its keys was asked for.
 */
export async function freeRetired(tx: Db, orgId: string, code: string): Promise<number> {
  const gone = await tx.query<{ n: number }>("with gone as (delete from item_keys where org_id = $1 and key like $2 || '-%' returning 1) select count(*)::int as n from gone", [orgId, code]);
  await tx.query('delete from key_codes where org_id = $1 and code = $2 and retired_at is not null', [orgId, code]);
  return Number(gone[0]!.n);
}

/** A code as a person may set one, or a 400 that says what it must be. */
export function checkCode(text: string): string {
  const code = text.trim().toUpperCase();
  if (!PREFIX_PATTERN.test(code)) throw badRequest(`a code is 2 to ${CODE_MAX} letters and digits and starts with a letter; ${JSON.stringify(text)} is not one`);
  return code;
}

/** The first free code a name grows; past them all, the first with a letter added, never a digit. */
async function freeCode(db: Db, orgId: string, grown: readonly string[]): Promise<string> {
  for (const c of grown) if (!(await codeTaken(db, orgId, c))) return c;
  const stem = (grown[0] ?? 'WORK').slice(0, CODE_MAX - 2);
  for (const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') for (const b of ['', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']) if (!(await codeTaken(db, orgId, stem + a + b))) return stem + a + b;
  throw badRequest(`no code is free for ${stem}; set the space's code in its settings`);
}

export interface SpaceRow {
  readonly id: string;
  readonly org_id: string;
  readonly kind: string;
  readonly name: string;
  readonly slug: string;
  readonly owner_user_id: string | null;
  readonly series_id: string | null;
}

/**
 * The codes a space may grow, by what it is: a person's from their sign-in
 * name, any other from its own. A team space with a registry of records
 * tries its registry's prefix plus W first, so its work reads beside its
 * records (`SHOP-2001`, `SHOPW-12`).
 */
export async function grownCodes(db: Db, ws: Pick<SpaceRow, 'id' | 'kind' | 'name' | 'slug' | 'owner_user_id'>): Promise<string[]> {
  if (ws.kind === 'personal' && ws.owner_user_id) {
    const u = await maybe<{ display_name: string | null; email: string | null }>(db, 'select display_name, email from users where id = $1', [ws.owner_user_id]);
    const named = personCodes(u?.display_name ?? '');
    return named.length ? named : personCodes((u?.email ?? ws.slug).split('@')[0]!.replace(/[._-]+/g, ' '));
  }
  const records = (await db.query<{ prefix: string }>('select prefix from decision_registries where workspace_id = $1 order by created_at, id', [ws.id])).map((r) => `${r.prefix}W`).filter((c) => c.length <= CODE_MAX);
  const grown = teamCodes(ws.name);
  return [...new Set([...records, ...(grown.length ? grown : teamCodes(ws.slug.replace(/-/g, ' ')))])];
}

/** A new series under a code, in the caller's transaction. */
export async function makeSeries(tx: Db, orgId: string, workspaceId: string, code: string, kindId: string | null = null): Promise<string> {
  const id = randomId();
  await tx.query('insert into key_series (id, org_id, workspace_id) values ($1, $2, $3)', [id, orgId, workspaceId]);
  await freeRetired(tx, orgId, code);
  await tx.query('insert into key_codes (org_id, code, series_id, home_id, kind_id) values ($1, $2, $3, $3, $4)', [orgId, code, id, kindId]);
  return id;
}

/** What a space with no series yet would take: a kind's own series to adopt, or a new code. */
export interface SeriesChoice {
  /** The kind whose series becomes the space's, with the code it carries. */
  readonly adopt?: { readonly id: string; readonly series_id: string; readonly code: string };
  /** The code the space's keys carry from then on. */
  readonly code: string;
}

/**
 * The series a space with none would take, and writes nothing. A space
 * that mirrors a tracker takes the tracker's own project key, so a ticket
 * keeps its key. A team space whose kinds kept numbers of their own takes
 * the series of the one that holds most of its items, so those keys stand.
 * Any other space takes a code grown from its name.
 */
export async function seriesChoice(tx: Db, ws: Pick<SpaceRow, 'id' | 'org_id' | 'kind' | 'name' | 'slug' | 'owner_user_id'>): Promise<SeriesChoice> {
  const mirror = await maybe<{ project: string }>(tx, 'select project from workspace_mirrors where workspace_id = $1 and live', [ws.id]);
  const project = mirror && PREFIX_PATTERN.test(mirror.project.toUpperCase()) ? mirror.project.toUpperCase() : undefined;
  // A kind of the space that kept its own numbers: the one under the tracker's project key, else the one with the most items.
  const adopt =
    ws.kind === 'personal'
      ? undefined
      : await maybe<{ id: string; series_id: string; code: string }>(
          tx,
          `select k.id, k.series_id, c.code from item_kinds k join key_codes c on c.series_id = k.series_id and c.retired_at is null left join item_rows i on i.series_id = k.series_id
            where k.workspace_id = $1 and k.series_id is not null
            group by k.id, k.series_id, k.created_at, c.code having count(i.id) > 0 or c.code = $2
            order by (c.code = $2) desc, count(i.id) desc, k.created_at, k.id limit 1`,
          [ws.id, project ?? ''],
        );
  if (adopt) return { adopt, code: adopt.code };
  return { code: project && !(await codeTaken(tx, ws.org_id, project)) ? project : await freeCode(tx, ws.org_id, await grownCodes(tx, ws)) };
}

/**
 * The series a space files its work in, made when it has none
 * (`seriesChoice`). Call it in the transaction that files the item.
 */
export async function spaceSeries(tx: Db, workspaceId: string): Promise<string> {
  const ws = await maybe<SpaceRow>(tx, 'select id, org_id, kind, name, slug, owner_user_id, series_id from workspaces where id = $1 for update', [workspaceId]);
  if (!ws) throw badRequest('that space is gone');
  if (ws.series_id) return ws.series_id;
  const choice = await seriesChoice(tx, ws);
  const series = choice.adopt ? choice.adopt.series_id : await makeSeries(tx, ws.org_id, ws.id, choice.code);
  if (choice.adopt) await tx.query('update item_kinds set series_id = null where id = $1', [choice.adopt.id]);
  await tx.query('update workspaces set series_id = $2 where id = $1', [ws.id, series]);
  return series;
}

/**
 * Gives a kind a series of its own, under the code asked for or the first
 * free one it grows, when it has none; its space's series is made first, so
 * the kind's is never taken for it. Call it in a transaction.
 */
export async function keepOwnSeries(tx: Db, kindId: string, code: string): Promise<void> {
  const kind = await maybe<Pick<KindRow, 'org_id' | 'workspace_id' | 'series_id'>>(tx, 'select org_id, workspace_id, series_id from item_kinds where id = $1 for update', [kindId]);
  if (!kind || kind.series_id) return;
  await spaceSeries(tx, kind.workspace_id);
  const wanted = code.toUpperCase();
  const series = await makeSeries(tx, kind.org_id, kind.workspace_id, await freeCode(tx, kind.org_id, PREFIX_PATTERN.test(wanted) ? [wanted] : []), kindId);
  await tx.query('update item_kinds set series_id = $2 where id = $1', [kindId, series]);
}

/** The series a kind's items are filed in: its own while it keeps one, else its space's. */
export async function seriesOf(tx: Db, kind: Pick<KindRow, 'series_id' | 'workspace_id'>): Promise<string> {
  return kind.series_id ?? (await spaceSeries(tx, kind.workspace_id));
}

/** The code a series carries now. */
export async function codeOf(db: Db, seriesId: string): Promise<string> {
  const c = await maybe<{ code: string }>(db, 'select code from key_codes where series_id = $1 and retired_at is null', [seriesId]);
  if (!c) throw new Error(`series ${seriesId} has no code`);
  return c.code;
}

/**
 * The next key for a new item of a kind, in the transaction that creates
 * it. `own` is a ticket's key in the tracker it came from: when it carries
 * the series' code and its number is free, the item takes that number
 * (VAN-3052).
 */
export async function mint(tx: Db, kind: Pick<KindRow, 'series_id' | 'workspace_id'>, own?: string): Promise<Minted> {
  const series = await seriesOf(tx, kind);
  const code = await codeOf(tx, series);
  const m = own ? new RegExp(`^${code}-(\\d+)$`).exec(own) : null;
  const wanted = m ? Number(m[1]) : undefined;
  if (wanted !== undefined && !(await maybe(tx, 'select 1 as x from item_rows where series_id = $1 and number = $2', [series, wanted]))) {
    await tx.query('update key_series set next_number = greatest(next_number, $2) where id = $1', [series, wanted + 1]);
    return { series, number: wanted, key: `${code}-${wanted}` };
  }
  const n = await tx.query<{ number: number }>('update key_series set next_number = next_number + 1 where id = $1 returning next_number - 1 as number', [series]);
  const number = Number(n[0]!.number);
  return { series, number, key: `${code}-${number}` };
}

/** The code row a key's code names, now or once. */
export async function codeRow(db: Db, orgId: string, code: string): Promise<CodeRow | undefined> {
  return maybe<CodeRow>(db, 'select org_id, code, series_id, home_id, kind_id, retired_at from key_codes where org_id = $1 and code = $2', [orgId, code.toUpperCase()]);
}

/** The code of a space's own series, when it has one yet. */
export async function spaceCode(db: Db, workspaceId: string): Promise<string | undefined> {
  return (await maybe<{ code: string }>(db, 'select c.code from workspaces w join key_codes c on c.series_id = w.series_id and c.retired_at is null where w.id = $1', [workspaceId]))?.code;
}

/**
 * The code an older kind file names (`prefix:`). It stays a name for the
 * kind: its list, a base, a part. A team space with no code yet takes it
 * as its own, so the keys such a file's space gave stand; in any other
 * space it is a code no key carries. A code something else holds is left
 * alone. Call it in the transaction that registers the kind.
 */
export async function legacyCode(tx: Db, orgId: string, workspaceId: string, kindId: string, text: string): Promise<void> {
  const code = text.trim().toUpperCase();
  if (!PREFIX_PATTERN.test(code)) return;
  const held = await codeRow(tx, orgId, code);
  if (held) {
    // The space's own code names the first kind that asks for it.
    if (!held.kind_id) await tx.query('update key_codes set kind_id = $3 where org_id = $1 and code = $2 and series_id = (select series_id from workspaces where id = $4)', [orgId, code, kindId, workspaceId]);
    return;
  }
  if (await codeTaken(tx, orgId, code)) return;
  const ws = await maybe<{ kind: string; series_id: string | null }>(tx, 'select kind, series_id from workspaces where id = $1 for update', [workspaceId]);
  if (!ws) return;
  if (!ws.series_id && ws.kind !== 'personal') {
    const series = await makeSeries(tx, orgId, workspaceId, code, kindId);
    await tx.query('update workspaces set series_id = $2 where id = $1', [workspaceId, series]);
    return;
  }
  const series = ws.series_id ?? (await spaceSeries(tx, workspaceId));
  // Its home is the kind, which holds no key: the code never named an item here.
  await tx.query('insert into key_codes (org_id, code, series_id, home_id, kind_id, retired_at) values ($1, $2, $3, $4, $4, now())', [orgId, code, series, kindId]);
}
