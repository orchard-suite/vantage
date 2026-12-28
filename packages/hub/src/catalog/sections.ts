/**
 * The parts a catalog push is built from (VAN-3123 point 3). A change
 * marks the parts it moves, from a trigger on the table it wrote
 * (`catalog_marks`, `migrations/0296_catalog_marks.sql`), and a push
 * builds again only what is marked: a part whole, or, for items and
 * runs, only the ones a change named. A space's counts of what nobody
 * moves follow its items and goals; what else it holds, and what changes
 * with the clock alone (a claim that lapses, a token that expires, a day
 * of Sprout's use), the hourly whole build carries.
 */
import type { AppContext } from '../context.ts';
import { moversOf, type ItemMover } from '../tracking/movers.ts';
import { pricesOf } from '../revise/prices.ts';
import { approvalsOf } from './approvals.ts';
import { goalIds } from './goals.ts';
import { guidePagesOf } from './guides.ts';
import { aroundOf, runsOf } from './hub-rows.ts';
import { delegationsOf, documentsOf, goalRowsOf, kindsOf, recordsOf, standardsOf, termsOf, workspacesOf, type Entity, type Row, type Where } from './inventory.ts';
import { itemsOf } from './items.ts';
import { laborOf } from './labor.ts';
import { peopleOf } from './people.ts';
import { runnersOf } from './runners.ts';
import type { CatalogPush } from './setting.ts';
import { sproutUseOf } from './sprout-use.ts';

/** Every part, in the order a whole push sends them. */
export const SECTIONS = ['workspaces', 'documents', 'terms', 'records', 'standards', 'kinds', 'items', 'goals', 'delegations', 'runners', 'runs', 'around', 'people', 'labor', 'sprout', 'approvals'] as const;
export type Section = (typeof SECTIONS)[number];

/** The parts a change may name one thing of: an item or a run by its id. */
export const BY_REF: ReadonlySet<Section> = new Set<Section>(['items', 'runs']);

/** The mark that asks for everything, built whole. */
export const ALL = '*';

export const isSection = (s: string): s is Section => (SECTIONS as readonly string[]).includes(s);

/** What one push builds with: the hub, read on its primary, so a change a mark names is there to read. */
export class Builder {
  private all: Promise<ItemMover[]> | undefined;
  constructor(
    readonly ctx: AppContext,
    readonly w: Where,
    readonly setting: CatalogPush,
  ) {}

  /** Who moves the open items named, or every open item; read once for everything. */
  movers(ids?: readonly string[]): Promise<ItemMover[]> {
    if (this.all) return ids ? this.all.then((m) => m.filter((x) => ids.includes(x.item.id))) : this.all;
    if (!ids) return (this.all = moversOf(this.ctx, this.w.orgId));
    return moversOf(this.ctx, this.w.orgId, ids);
  }

  /** One part's rows: whole, or for a part by ref, only the things named. */
  async build(section: Section, refs?: readonly string[]): Promise<Row[]> {
    const { ctx, w, setting } = this;
    const db = ctx.dbRead;
    const members = setting.people?.members === true;
    const plain = (entities: readonly Entity[]): Row[] => entities.map((entity) => ({ ref: '', entity }));
    switch (section) {
      case 'workspaces':
        // The counts of what nobody moves are laid on after, from the items and goals as they stand.
        return workspacesOf(w, members, undefined);
      case 'documents':
        return [...(await documentsOf(w)), ...(await guidePagesOf(ctx, w, setting.features))];
      case 'terms':
        return termsOf(w);
      case 'records':
        return recordsOf(w);
      case 'standards':
        return standardsOf(w);
      case 'kinds':
        return kindsOf(w);
      case 'items':
        return itemsOf(w, { movers: await this.movers(refs), ...(refs ? { ids: refs } : {}), ...(setting.features ? { features: setting.features } : {}) });
      case 'goals':
        return goalRowsOf(w, await this.movers(this.all ? undefined : [...(await goalIds(db, w.orgId))]));
      case 'delegations':
        return delegationsOf(w);
      case 'runners':
        return plain(await runnersOf(db, w.orgId, w.hub));
      case 'runs':
        return runsOf(db, w.orgId, w.hub, refs);
      case 'around':
        return aroundOf(db, w.orgId, w.hub, { members });
      case 'people':
        return plain(await peopleOf(db, w.orgId));
      case 'labor':
        return plain(await laborOf(ctx, w.orgId));
      case 'sprout':
        return plain(await sproutUseOf(db, w.orgId, pricesOf(ctx.config)));
      case 'approvals':
        return plain(setting.approvals ? await approvalsOf(db, w.orgId, w.hub, setting.approvals) : []);
    }
  }
}
