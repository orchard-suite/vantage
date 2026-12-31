/**
 * What a run built and has not shown (VAN-3135). Two things no commit can
 * prove: how a screen it changed looks now, which only a picture shows, and
 * a Done when line marked for a picture or a live check on an item it said
 * is done. A third is a page a person asked for (VAN-3143): a marked item
 * these commits finished, or changed once it was done, with no showcase
 * made since. The builder is the one agent with the screen still in front of
 * it, so its session is told before its turn ends (`left.ts`), once for
 * each new commit, and never held past that.
 *
 * A picture on the item since the run began answers a changed screen,
 * unless it says it is from before the change. So does a note that starts
 * `No picture:` and says why nothing on the screen looks different.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, type Reach } from './access.ts';
import { criteriaOf, lineHow } from './criteria.ts';
import { itemsByKey } from './keys.ts';
import type { LeftItem } from './left.ts';
import type { Showcase } from './showcase-shape.ts';
import { bodyOf } from './read.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** How a note begins that says why a changed screen needs no picture. */
export const NO_PICTURE = 'No picture:';
/** How a note begins that says what its builder measured of the finished work, which a sprint's review shows. */
export const MEASURED = 'Measured';

/** What the run's commits left to show on one item. */
interface Owed {
  readonly screens: Set<string>;
  readonly shas: string[];
  closes: boolean;
  /** The work done on the item, and when the hub heard of the newest of it. */
  readonly built: string[];
  at?: Date;
}

/** The items the run's commits changed and it has not shown, each with what is missing, and a mark that moves with each new commit. */
export async function notShown(ctx: AppContext, p: Principal, run: string, since: Date, reach: Reach): Promise<{ readonly items: LeftItem[]; readonly mark: string }> {
  const commits = await ctx.dbRead.query<{ sha: string; work: string[]; closes: string[]; screens: string[]; title: string | null; at: Date }>("select sha, work, closes, screens, title, at from run_commits where org_id = $1 and run_id = $2 and work <> '{}' order by at, sha", [p.orgId, run]);
  if (!commits.length) return { items: [], mark: '' };
  const ids = await itemsByKey(ctx.dbRead, p.orgId, [...new Set(commits.flatMap((c) => c.work))]);
  const pictured = await picturedOf(ctx, [...new Set(ids.values())], since);
  const asked = new Map((await ctx.dbRead.query<{ id: string; showcase: Showcase }>("select id, showcase from items where id = any($1::text[]) and showcase -> 'ask' is not null", [[...new Set(ids.values())]])).map((r) => [r.id, r.showcase]));
  const owed = new Map<string, Owed>();
  const on = (key: string): Owed => {
    const one = owed.get(ids.get(key)!) ?? { screens: new Set<string>(), shas: [], closes: false, built: [] };
    owed.set(ids.get(key)!, one);
    return one;
  };
  for (const c of commits) {
    const work = c.work.filter((k) => ids.has(k));
    for (const key of c.closes.filter((k) => ids.has(k))) on(key).closes = true;
    // Work a page would tell: never a chore, and never an item with no ask.
    if (!c.title || /^(feat|fix|perf)\b/i.test(c.title))
      for (const key of work.filter((k) => asked.has(ids.get(k)!))) {
        const one = on(key);
        one.built.push(c.sha);
        one.at = new Date(c.at);
      }
    // A commit may name items it only mentions: one picture on any of them shows it, and the item it finishes, else the first it names, is asked for one.
    if (!c.screens.length || !work.length || work.some((k) => pictured.has(ids.get(k)!))) continue;
    const one = on(c.closes.find((k) => ids.has(k)) ?? work[0]!);
    for (const s of c.screens) one.screens.add(s);
    one.shas.push(c.sha);
  }
  const items: LeftItem[] = [];
  const marks: string[] = [];
  const keyOf = new Map([...ids].map(([key, id]) => [id, key]));
  for (const [id, o] of owed) {
    const item = (await findItem(ctx, p, keyOf.get(id)!, reach).catch(() => undefined))?.item;
    if (!item || item.class === 'parked') continue;
    const open = o.closes ? criteriaOf(await bodyOf(ctx, item), item.ticks).filter((c) => !c.tick && ['picture', 'live'].includes(lineHow(c.text).how)) : [];
    const page = asked.get(id);
    // A page is owed once the work is said to be done, and again when work after it may have changed what it shows.
    const owes = page && o.at && (o.closes || item.class === 'done' || page.verdict === 'made') && !(page.verdict === 'made' && new Date(page.at) >= o.at);
    const missing = [
      ...(o.screens.size ? [`your commits changed what a person sees (${filesOf([...o.screens])}), and no picture shows it`] : []),
      ...(owes ? [page.verdict === 'made' ? 'a person asked for its showcase, and your commits came after the page: update it where they change what it shows' : `a person asked for its showcase${page.ask?.audience ? `, for ${page.ask.audience}` : ''}, and it has no page`] : []),
      ...open.map((c) => `you said it is done, and line ${c.n} still needs ${lineHow(c.text).how === 'picture' ? 'a picture' : 'a check against the running system'}: ${c.text}`),
    ];
    if (!missing.length) continue;
    const ws = await workspaceById(ctx.dbRead, item.workspaceId);
    items.push({ key: item.key, title: item.title, url: `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(ws?.slug ?? '')}/work/${encodeURIComponent(item.key)}`, why: missing.join('; ') });
    marks.push(`show:${item.key}:${[...o.shas, ...open.map((c) => c.n), ...(owes ? ['page', ...o.built] : [])].join(',')}`);
  }
  return { items, mark: marks.sort().join(' ') };
}

const filesOf = (paths: readonly string[]): string => `${paths.slice(0, 2).join(', ')}${paths.length > 2 ? ` and ${paths.length - 2} more` : ''}`;

/** The items shown since the run began: by a picture not from before the change, or a note that says why there is none. */
async function picturedOf(ctx: AppContext, itemIds: readonly string[], since: Date): Promise<Set<string>> {
  const rows = await ctx.dbRead.query<{ item_id: string }>(
    `select item_id from item_files where item_id = any($1::text[]) and created_at >= $2 and content_type like 'image/%' and coalesce(shot ->> 'when', 'after') <> 'before'
     union
     select item_id from item_events where item_id = any($1::text[]) and at >= $2 and type = 'noted' and data ->> 'text' ilike $3`,
    [itemIds, since, `${NO_PICTURE}%`],
  );
  return new Set(rows.map((r) => r.item_id));
}
