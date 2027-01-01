/**
 * The run of an action as the work of a request (VAN-3163 point 6): its
 * proof names the run, and what the catalog last said of it is the state of
 * that piece. It is under way until it ends, done when it ended well, and
 * set aside when it did not, so a request is resolved by a run that did
 * what was asked and never by one that failed.
 */
import type { Db } from '../db/db.ts';
import type { Grade } from './grade.ts';
import type { ItemState, LinkRel } from './state.ts';

/** A run as a page names it: its action's title, its page in the catalog, and where it stands in words. */
export interface RunWork {
  readonly target: string;
  readonly title: string;
  readonly url?: string;
  readonly says: string;
  /** Whose yes it waits on, by email. */
  readonly decider?: string;
}

interface Row {
  readonly run_id: string;
  readonly state: string | null;
  readonly title: string | null;
  readonly link: string | null;
  readonly asked: string | null;
  readonly decider: string | null;
  readonly ended_at: Date | null;
  readonly read_at: Date;
}

/** Whether a proof link names a run in the catalog. */
export const isRun = (target: string): boolean => target.startsWith('run:');

const SAYS: Readonly<Record<string, string>> = { succeeded: 'Done', declined: 'Declined', cancelled: 'Cancelled', returned: 'Sent back' };

/** Where a run stands, in words anyone reads. */
const saysOf = (r: Pick<Row, 'state' | 'ended_at'> | undefined): string => (!r?.ended_at ? (r?.state === 'awaiting' ? 'Needs a yes' : 'Under way') : (SAYS[r.state ?? ''] ?? 'Did not finish'));

/** Each run an item names as its proof, or as what it waits on when asked for those too, oldest first, as a piece of work. */
export async function runItems(db: Db, item: Pick<ItemState, 'id' | 'links'>, rels: readonly LinkRel[] = ['proof']): Promise<{ key: string; class: ItemState['class']; since: string; grade: Grade | null; run: RunWork }[]> {
  const targets = item.links.filter((l) => rels.includes(l.rel) && isRun(l.target)).map((l) => l.target);
  if (!targets.length) return [];
  const idOf = (target: string): string => target.slice(target.indexOf('#') + 1);
  const rows = await db.query<Row>('select r.run_id, r.state, r.title, r.link, r.asked, r.decider, r.ended_at, r.read_at from catalog_runs r join item_rows i on i.org_id = r.org_id where i.id = $1 and r.run_id = any($2::text[])', [item.id, targets.map(idOf)]);
  const by = new Map(rows.map((r) => [r.run_id, r]));
  return targets.map((target) => {
    const r = by.get(idOf(target));
    const well = !!r?.ended_at && r.state === 'succeeded';
    const title = r?.asked ?? r?.title ?? 'An action in Orrery';
    return { key: title, class: well ? 'done' : r?.ended_at ? 'parked' : 'in-progress', since: new Date(r?.ended_at ?? r?.read_at ?? 0).toISOString(), grade: well ? 'proven' : null, run: { target, title, ...(r?.link ? { url: r.link } : {}), says: saysOf(r), ...(r?.decider && !r.ended_at && r.state === 'awaiting' ? { decider: r.decider } : {}) } };
  });
}

/** The run that fulfils a request now; undefined for one no action works on. */
export const fulfilledBy = async (db: Db, item: Pick<ItemState, 'id' | 'links'>): Promise<Awaited<ReturnType<typeof runItems>>[number] | undefined> => (await runItems(db, item)).at(-1);

/** The line everyone who reads a request sees when actions fulfilled it: what was done, by each action's title. */
export function ranNote(items: readonly { readonly class: ItemState['class']; readonly run?: RunWork }[]): string | undefined {
  const did = [...new Set(items.flatMap((i) => (i.run && i.class === 'done' ? [i.run.title] : [])))];
  return did.length ? `Done: ${did.join(', ')}.` : undefined;
}
