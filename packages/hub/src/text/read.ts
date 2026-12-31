/**
 * Read: the text of one or many addresses or parts, inside one size limit.
 * Past the limit the answer stops at a line and names the call that reads
 * on. A thing whose version the caller already holds answers one line.
 * Every thing with a page on the hub names its URL once (VAN-0005).
 */
import { splitKeys } from '@vantage/model';
import { linksFor, titledLink } from './links.ts';
import { headLink, namesLine } from './read-lines.ts';
import { glossaryWord } from '../glossary/text.ts';
import { goalsPlaceText } from './goals-place-text.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { BUDGET, guideOutline, schemaOutline } from '@vantage/mcp';
import { guideDoor } from '../auth/principal.ts';
import { mineAt } from './mine-text.ts';
import { COVERAGE_PART, DOCUMENTS_PART, MAP_PART, RULES_PART, UNUSED_PART, parseAddress, partOf, type Address } from './address.ts';
import { outline, workspaceDocuments } from './outline.ts';
import { taught, topicOf } from './teach.ts';
import { partOfThing } from './parts.ts';
import { NoOwnText, readThing } from './things.ts';
import { fileIn, itemFile, PICTURES_PER_READ, type ReadImage } from './item-file.ts';
import { itemPart, placeAddress } from './items.ts';
import { itemStage, recordStage, STAGE } from './stage-text.ts';
import { standingActs } from '../tracking/standing-text.ts';
import { routineRuns } from '../tracking/routine-text.ts';
import { programPartText } from '../program/thing.ts';
import { analyticsThing } from '../analytics/text.ts';
import { utilizationThing } from '../time/utilization-text.ts';
import { runsThing } from '../tracking/runs-text.ts';
import { isSweepPart, sweepText } from '../conflicts/sweep.ts';
import { dayPart } from '../journal/text.ts';
import { placedByRef, refOf } from '../decisions/repo.ts';
import { restingLine } from '../tracking/shaken.ts';
import { workspaceGoalsText } from './goal-text.ts';
import { workspaceRules } from '../tracking/rule-view.ts';
import { workspaceUnused } from '../setup/unused.ts';
import { coverageText } from '../estate/text.ts';
import { mapText } from './map-text.ts';
import { thingItemsText } from '../catalog/thing-items.ts';
import { yourDayPart } from '../day/text.ts';
import { retiredLine, retiredWords, wordsUsed, type RetiredWord } from './retired-words.ts';
import { leaseLine, leasesOn, rememberLines, rememberRead, renewLeases, thingAt } from '../leases/lease.ts';

/** What a person wrote in prose, where an old word would teach an agent to say it. */
const WORDED = new Set<Address['kind']>(['document', 'page', 'record', 'item']);

const LEASABLE = new Set<Address['kind']>(['document', 'page', 'record', 'item', 'journal-day']);

/** What a read saw of a thing's text: the lines it handed over, at one version. */
interface Seen {
  readonly version: string;
  readonly from: number;
  readonly to: number;
  readonly total: number;
}

/**
 * What a read of a thing a lease can hold says of it (VAN-3066): the lease
 * on it, if any, for its header. A whole read, or pages of one version that
 * add up to one, is kept as the version this run read, and any read renews
 * the run's own lease on it.
 */
async function leaseNote(ctx: AppContext, p: Principal, a: Address, seen: Seen | string | undefined): Promise<string> {
  if (!LEASABLE.has(a.kind)) return '';
  const t = await thingAt(ctx, p, a);
  if (!t) return '';
  if (typeof seen === 'string') await rememberRead(ctx.db, p, t, seen);
  else if (seen) await rememberLines(ctx.db, p, t, seen.version, seen.from, seen.to, seen.total);
  if (t.item) return '';
  await renewLeases(ctx.db, p, [t.key]);
  const l = (await leasesOn(ctx.db, p.orgId, [t.key])).get(t.key);
  return l ? `  ${leaseLine(l, p)}` : '';
}

/** The text of an address that is not a thing's own lines: an item's or a program's part, a run, a seam, a day's part, and the rest the hub works out. Undefined for a thing read by its lines. */
export async function specialText(ctx: AppContext, p: Principal, a: Address): Promise<string | undefined> {
  const part = partOf(a);
  if (part === STAGE && (a.kind === 'item' || a.kind === 'record')) return a.kind === 'item' ? itemStage(ctx, p, a.key) : recordStage(ctx, p, a.ref);
  if (a.kind === 'catalog-thing' && part !== undefined) return thingItemsText(ctx, p, a.thing, part);
  return a.kind === 'item' && part !== undefined ? await itemPart(ctx, p, a.key, part) : a.kind === 'delegation' && part === 'acts' ? (await standingActs(ctx, p, a.number)).join('\n') : a.kind === 'routine' && part === 'runs' ? (await routineRuns(ctx, p, a.number)).join('\n') : a.kind === 'program' && part !== undefined ? await programPartText(ctx, p, a.scope, part) : a.kind === 'runs' ? await runsThing(ctx, p, a.id, part) : a.kind === 'analytics' ? await analyticsThing(ctx, p, a.id, part) : a.kind === 'utilization' ? await utilizationThing(ctx, p, a.id, part) : a.kind === 'registry' && part !== undefined && isSweepPart(part) ? await sweepText(ctx, p, a.prefix, part, 'read') : a.kind === 'journal-day' && part !== undefined ? await dayPart(ctx, p, a.workspace, a.day, part) : a.kind === 'workspace' && part !== undefined ? await (MAP_PART.test(part) ? mapText : DOCUMENTS_PART.test(part) ? workspaceDocuments : UNUSED_PART.test(part) ? workspaceUnused : RULES_PART.test(part) ? workspaceRules : COVERAGE_PART.test(part) ? coverageText : workspaceGoalsText)(ctx, p, a.workspace, part) : a.kind === 'glossary' && part !== undefined ? await glossaryWord(ctx, p, a.workspace, part) : a.kind === 'day' && part !== undefined ? await yourDayPart(ctx, p, a.day, part) : a.kind === 'goals' && part !== undefined ? await goalsPlaceText(ctx, p, a.cut, part) : a.kind === 'mine' && part !== undefined ? await mineAt(ctx, p, part) : undefined;
}

export interface ReadAnswer {
  readonly text: string;
  readonly isError: boolean;
  /** The pictures the addresses name, in their order. */
  readonly images: readonly ReadImage[];
}

/** The most keys one read titles: a text that names more is a list, and its first ones are enough. */
const NAMED_MAX = 20;

/**
 * The keys a text names, each as its ready link with its title, so the
 * agent that read it names them to a person without a read of each
 * (VAN-0005). A key the text links already, one the reader may not open,
 * and the thing's own stay out.
 */
/** What rests on a record, as its read says it (VAN-3111). */
async function restingOf(ctx: AppContext, p: Principal, ref: string): Promise<string | undefined> {
  const row = await placedByRef(ctx.db, p.orgId, ref);
  return row ? restingLine(ctx, p, { id: row.id, ref: refOf(row), status: row.status }) : undefined;
}

async function namedLine(ctx: AppContext, p: Principal, body: string, own: string): Promise<string> {
  const bare = body.replace(/\[[^\]\n]*\]\([^)\s]*\)/g, ' ');
  const keys = [...new Set(splitKeys(bare).flatMap((k) => ('key' in k && k.key !== own ? [k.key] : [])))].slice(0, NAMED_MAX);
  if (!keys.length) return '';
  const links = await linksFor(ctx, p, keys);
  const named = keys.flatMap((k) => {
    const l = links.get(k);
    return l?.title ? [titledLink(k, l.title, l.url)] : [];
  });
  return namesLine(named);
}

export async function read(ctx: AppContext, p: Principal, addresses: readonly string[], held: Readonly<Record<string, string>> = {}, limit: number = BUDGET.readChars): Promise<ReadAnswer> {
  const out: string[] = [];
  const images: ReadImage[] = [];
  let room = limit;
  let failed = 0;
  const later: string[] = [];
  let retired: RetiredWord[] | undefined;
  for (const raw of addresses) {
    if (room <= 0) {
      later.push(raw);
      continue;
    }
    let placed: Address | undefined;
    try {
      const a = await placeAddress(ctx, p, parseAddress(raw));
      placed = a;
      const part = partOf(a);
      const file = a.kind === 'item' ? fileIn(part) : undefined;
      if (a.kind === 'item' && file) {
        const shown = await itemFile(ctx, p, a.key, file, images.length < PICTURES_PER_READ, room);
        out.push(`=== ${raw} ===\n${shown.text}`);
        if (shown.image) images.push(shown.image);
        room -= shown.text.length;
        continue;
      }
      const special = await specialText(ctx, p, a);
      if (special !== undefined) {
        const body = special.length > room ? `${special.slice(0, room)}\n--- stopped at the size limit ---` : special;
        out.push(`=== ${raw} ===\n${body}`);
        room -= body.length;
        continue;
      }
      if ((a.kind === 'guide' || a.kind === 'schema') && part === undefined) {
        const o = a.kind === 'guide' ? guideOutline(guideDoor(p)) : schemaOutline();
        out.push(`=== ${a.kind}: read it by part ===\n${o}`);
        room -= o.length;
        continue;
      }
      const thing = await readThing(ctx, p, a).catch(async (err: unknown) => {
        if (!(err instanceof NoOwnText)) throw err;
        // An address with no lines of its own reads as its outline, which is what it holds.
        const o = await outline(ctx, p, a);
        return { outlined: o.length > room ? `${o.slice(0, room)}\n--- stopped at the size limit ---` : o };
      });
      if ('outlined' in thing) {
        out.push(`=== ${raw}: no text of its own; its outline ===\n${thing.outlined}`);
        room -= thing.outlined.length;
        continue;
      }
      const mine = held[raw] ?? held[thing.address];
      if (mine !== undefined && mine === thing.version) {
        out.push(`=== ${raw}  version ${thing.version}  unchanged${part === undefined ? await leaseNote(ctx, p, a, thing.version) : ''} ===`);
        continue;
      }
      const piece = partOfThing(thing, part);
      const lines = piece.text.split('\n');
      let taken = 0;
      let used = 0;
      while (taken < lines.length && used + lines[taken]!.length + 1 <= room) used += lines[taken++]!.length + 1;
      // One line longer than the room still answers, cut, so a read always moves forward.
      const body = taken === 0 ? lines[0]!.slice(0, Math.max(200, room)) : lines.slice(0, taken).join('\n');
      if (taken === 0) taken = 1;
      const from = piece.range?.from ?? 1;
      const span = piece.range ? `  lines ${from}-${from + taken - 1} of ${piece.total}` : '';
      // An item or a record as a ready link to copy whole; anything else's page, once: in the header unless the text already names it (VAN-0005).
      const url = headLink(thing.name, thing.link, body);
      const leased = await leaseNote(ctx, p, a, piece.range ? { version: thing.version, from, to: from + taken - 1, total: piece.total } : undefined);
      out.push(`=== ${thing.address}${part ? `#${part}` : ''}  version ${thing.version}${span}${url}${leased} ===\n${body}`);
      room -= body.length;
      const named = await namedLine(ctx, p, body, thing.address);
      if (named) {
        out.push(named);
        room -= named.length;
      }
      const resting = a.kind === 'record' && (part === undefined || part === 'decision' || part === 'context') ? await restingOf(ctx, p, thing.address) : undefined;
      if (resting) {
        out.push(resting);
        room -= resting.length;
      }
      if (WORDED.has(a.kind)) {
        retired ??= await retiredWords(ctx.db, p.orgId);
        const note = retiredLine(wordsUsed(body, retired, a.kind === 'record' ? thing.address : undefined));
        if (note) out.push(note);
      }
      if (taken < lines.length) {
        const next = piece.range ? `${thing.address}#L${from + taken}-${piece.range.to}` : raw;
        out.push(`--- stopped at the size limit, ${lines.length - taken} lines left. more: vantage_read {"addresses":["${next}"]} ---`);
        room = 0;
      }
    } catch (err) {
      failed += 1;
      out.push(`=== ${raw}: ${taught(err, topicOf(placed))} ===`);
    }
  }
  if (later.length) out.push(`--- not read, the answer was full. more: vantage_read {"addresses":${JSON.stringify(later)}} ---`);
  return { text: out.join('\n\n'), isError: failed === addresses.length, images };
}
