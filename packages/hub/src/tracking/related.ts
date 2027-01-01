/**
 * An item's place among the others, read once for its page and its card
 * (VAN-5011): its parts in any workspace, its parent chain to the top, and
 * its links in both directions, grouped by relation. A thing the reader may
 * not open is counted, never named. Every entry carries the address of its
 * page, so a person and an agent follow the same links.
 */
import { boxNames } from '@vantage/model';
import { lookOf, type Look } from './look.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import type { Found } from './access.ts';
import { neighboursOf, shown, type Neighbour, type Neighbours } from './neighbours.ts';
import { stateOf } from './kinds.ts';
import { dayOf } from '../day.ts';
import { ownerKey, ownerLabels } from './owner.ts';
import { forecastOf } from '../forecast/plan.ts';
import { documentLink, itemLink, recordLink, thingLink } from '../text/links.ts';
import { commitText, isCarrierTarget, isCommitTarget, isReleaseTarget, isVerifiedTarget, parseCommitTarget } from './commit-target.ts';
import { linkText } from './links.ts';
import { thingOf } from './thing-ref.ts';
import { runPage } from '../catalog/run-page.ts';
import { runItems } from './run-work.ts';
import { isTicketTarget, ticketShown } from './tickets.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import type { ItemState, LinkRel } from './state.ts';
import { workspaceById } from '../workspace-by-id.ts';

/** One part as its parent's page and card list it. */
export interface PartRow {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly workspace: string;
  readonly stateText: string;
  readonly class: ItemState['class'];
  /** What its ring adds to its class (look.ts). */
  readonly look: Look;
  readonly owner: string | null;
  /** The first person working on it, when someone is. */
  readonly holder?: string;
  readonly forecast?: { readonly p50: string; readonly p85: string };
  /** The open part with the latest 85% date: the one its parent finishes with. */
  readonly setsDate?: true;
  /** Its state sets it aside. */
  readonly aside?: true;
  /** The day it came to the state it stands in. */
  readonly since: string;
}

/** A thing a link names, in the words people use, with its page when it has one. */
export interface LinkTarget {
  readonly text: string;
  readonly url?: string;
  readonly title?: string;
  /** For an item: the state it stands in, in its kind's words, and its class. */
  /** It waits on the reader: their yes. */
  readonly yours?: true;
  readonly state?: { readonly text: string; readonly cls: ItemState['class']; /** For an item set aside: the day it was. */ readonly since?: string };
}

/** The links of one relation, in one direction. */
export interface LinkGroup {
  readonly label: string;
  readonly targets: readonly LinkTarget[];
}

export interface Related {
  readonly workspace: string;
  /** From the top down to the item's own parent, each with the state it stands in; the reader sees each one. */
  readonly chain: readonly { readonly key: string; readonly title: string; readonly url: string; readonly workspace: string; readonly state: NonNullable<LinkTarget['state']> }[];
  readonly parts: readonly PartRow[];
  /** Every part the reader may see, past the page. */
  readonly partsTotal: number;
  readonly partsDone: number;
  /** Parts in an area of a space the reader is not cleared for: each shows by its state alone, never its key or title (VAN-2033). */
  readonly partsSealed: readonly { readonly stateText: string; readonly class: ItemState['class'] }[];
  /** Every other part the reader may not see. */
  readonly partsHidden: number;
  readonly links: readonly LinkGroup[];
  /** Links whose other end the reader may not see. */
  readonly linksHidden: number;
}

/** A relation's name, read from this item outward and from the other item in. Part-of is the chain and the parts, never a link here. */
const OUT: Partial<Record<LinkRel, string>> = {
  'waits-on': 'Waits on',
  relates: 'Relates to',
  duplicates: 'Duplicates',
  toward: 'Toward',
  'came-from': 'Came from',
  threatens: 'Threatens',
  became: 'Became',
  follows: 'Carries on',
  decision: 'Decisions',
  box: 'Boxes',
  view: 'Views',
  adds: 'Adds',
  changes: 'Changes',
  retires: 'Retires',
  about: 'About',
  proof: 'Proof',
};
const IN: Partial<Record<LinkRel, string>> = {
  'waits-on': 'Frees',
  relates: 'Relates to',
  duplicates: 'Duplicated by',
  toward: 'Worked toward by',
  'came-from': 'Led to',
  threatens: 'Threatened by',
  became: 'Came of',
  follows: 'Carried on by',
  proof: 'Proves',
};
/** The order groups read in: the thing it is about, what holds it, what it holds, then what it touches and what proves it. */
const ORDER = ['About', 'Waits on', 'Frees', 'Relates to', 'Duplicates', 'Duplicated by', 'Toward', 'Worked toward by', 'Came from', 'Led to', 'Threatens', 'Threatened by', 'Became', 'Came of', 'Carries on', 'Carried on by', 'Decisions', 'Boxes', 'Views', 'Adds', 'Changes', 'Retires', 'Proof', 'Proves'];

/** An item's state in its kind's words, with its class. */
/** Where a record that work waits on stands: it holds the work until it is ruled. */
const RULED: Readonly<Record<string, NonNullable<LinkTarget['state']>>> = { proposed: { text: 'Waits on a ruling', cls: 'in-progress' }, accepted: { text: 'Accepted', cls: 'done' }, superseded: { text: 'Replaced', cls: 'parked' }, deprecated: { text: 'Dropped', cls: 'parked' } };
/** What a link to a run in the catalog is called. */
export const RUN_TEXT = 'Orrery run';

const stateWords = (r: Neighbour): NonNullable<LinkTarget['state']> => ({ text: stateOf(r.definition, r.state)?.text ?? r.state, cls: r.class, ...(r.class === 'parked' ? { since: dayOf(r.state_since) } : {}) });

/** The chain of parents above an item, top first, stopping below the first one the reader may not see. */
function chainOf(ctx: AppContext, near: Neighbours): Related['chain'] {
  const chain: Related['chain'][number][] = [];
  for (const r of near.above) {
    if (!shown(r)) break;
    chain.push({ key: r.key, title: r.title, url: itemLink(ctx, r.workspace, r.key), workspace: r.workspace, state: stateWords(r) });
  }
  return chain.reverse();
}

/** What the other end of each link is, for this reader: an item, a record, a box or view, or a commit. */
async function targetsOf(ctx: AppContext, p: Principal, near: Neighbours, itemId: string, links: readonly { rel: LinkRel; target: string }[]): Promise<{ targets: (LinkTarget | undefined)[]; hidden: number }> {
  const items = new Map([...near.out].filter(([, n]) => shown(n)));
  // A discarded item the reader may see is named as discarded, never counted as hidden (VAN-3109).
  const discarded = new Set([...near.out].filter(([, n]) => n.seen && n.discarded).map(([id]) => id));
  const open = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.id, w.slug]));
  const recIds = links.filter((l) => l.rel === 'decision' || l.target.startsWith('record:')).map((l) => l.target.replace(/^record:/, ''));
  const records = recIds.length ? await ctx.dbRead.query<{ id: string; prefix: string; number: number; title: string; status: string; workspace_id: string }>('select d.id, g.prefix, d.number, d.title, d.status, g.workspace_id from decisions d join decision_registries g on g.id = d.registry_id where d.id = any($1::text[])', [recIds]) : [];
  const recById = new Map(records.map((r) => [r.id, r]));
  const docIds = links.filter((l) => l.target.includes('#') && !l.target.includes(':')).map((l) => l.target.split('#')[0]!);
  const docs = docIds.length ? await ctx.dbRead.query<{ id: string; slug: string; workspace_id: string; yaml: string | null; imports: ImportMap | null }>('select d.id, d.slug, d.workspace_id, v.yaml, v.imports from documents d left join versions v on v.id = d.head_version_id where d.id = any($1::text[])', [docIds]) : [];
  const docById = new Map(docs.map((d) => [d.id, d]));
  // What each linked document holds now: a box or view deleted since the link was made is marked gone, never dropped.
  const runs = new Map((await runItems(ctx.dbRead, { id: itemId, links }, ['proof', 'waits-on'])).map((x) => [x.run.target, x]));
  const holds = new Map(docs.map((d) => {
    const model = d.yaml === null ? undefined : loadStored(d.yaml, d.imports ?? {}).model;
    return [d.id, { boxes: new Set(model ? boxNames(model).keys() : []), views: new Set(model?.views.map((v) => v.id)) }];
  }));
  const reader = runs.size ? (await ctx.dbRead.query<{ email: string }>('select lower(email) as email from users where id = $1', [p.userId]))[0]?.email : undefined;
  let hidden = 0;
  const targets = await Promise.all(
    links.map(async (l): Promise<LinkTarget | undefined> => {
      const t = l.target;
      if (isCommitTarget(t)) {
        const c = parseCommitTarget(t);
        return { text: commitText(t), ...(c ? { url: `https://${c.repository}/commit/${c.sha}` } : {}) };
      }
      const rec = recById.get(t.replace(/^record:/, ''));
      if (rec) {
        const slug = open.get(rec.workspace_id);
        const ref = `${rec.prefix}-${String(rec.number).padStart(4, '0')}`;
        if (!slug) return void hidden++;
        return { text: ref, url: recordLink(ctx, slug, ref), title: rec.title, ...(l.rel === 'waits-on' ? { state: RULED[rec.status] ?? RULED['deprecated']! } : {}) };
      }
      const it = items.get(t);
      if (it) return { text: it.key, url: itemLink(ctx, it.workspace, it.key), title: it.title, state: stateWords(it) };
      const [docId, id] = t.split('#');
      const doc = docId ? docById.get(docId) : undefined;
      if (doc && id && !t.includes(':')) {
        const slug = open.get(doc.workspace_id);
        if (!slug) return void hidden++;
        const held = holds.get(doc.id);
        const view = l.rel === 'view';
        if (held && !(view ? held.views : held.boxes).has(id)) return { text: `${slug}/${doc.slug}#${id} (${view ? 'view' : 'box'} deleted)`, url: documentLink(ctx, slug, doc.slug) };
        return { text: `${slug}/${doc.slug}#${id}`, url: `${documentLink(ctx, slug, doc.slug)}#${encodeURIComponent(id)}` };
      }
      // A thing in the catalog, by its kind and its key: its page here says the rest, read as whoever opens it.
      const thing = l.rel === 'about' ? thingOf(t) : undefined;
      if (thing) return { text: `${thing.kind}/${thing.key}`, url: thingLink(ctx, thing) };
      if (discarded.has(t)) return { text: await linkText(ctx, l.rel, t) };
      if (!t.includes(':') && !t.includes('#')) return void hidden++;
      // A ticket: named in the hub's words, with its title, its page there, and where it stands, as its connector last read it.
      if (isTicketTarget(t)) return { text: await linkText(ctx, l.rel, t), ...(await ticketShown(ctx.dbRead, itemId, l.rel, t)) };
      // A run, of the action that fulfils it or one it waits on: by the action's title, with its page and where it stands.
      const ran = l.rel === 'proof' || l.rel === 'waits-on' ? runs.get(t) : undefined;
      if (ran) {
        const url = runPage(ctx, ran.run);
        return { text: RUN_TEXT, ...(url ? { url } : {}), title: ran.run.title, state: { text: ran.run.says, cls: ran.class }, ...(l.rel === 'waits-on' && ran.run.decider && ran.run.decider.toLowerCase() === reader ? { yours: true as const } : {}) };
      }
      // An incident: named in the hub's words, with no page of its own here.
      return { text: await linkText(ctx, l.rel, t) };
    }),
  );
  return { targets, hidden };
}

function grouped(entries: readonly { label: string; target: LinkTarget }[]): LinkGroup[] {
  const by = new Map<string, LinkTarget[]>();
  for (const e of entries) {
    const list = by.get(e.label) ?? [];
    if (!list.some((x) => x.text === e.target.text && x.url === e.target.url && x.title === e.target.title)) list.push(e.target);
    by.set(e.label, list);
  }
  return ORDER.filter((l) => by.has(l)).map((label) => ({ label, targets: by.get(label)! }));
}

/** An item's parts, parent chain, and links both ways, as this reader may see them; `limit` caps the parts listed. */
export async function relatedOf(ctx: AppContext, p: Principal, f: Found, limit: number): Promise<Related> {
  const { item } = f;
  const [ws, near] = await Promise.all([workspaceById(ctx.dbRead, item.workspaceId), neighboursOf(ctx, p, item)]);
  const chain = chainOf(ctx, near);
  // Parts are every item linked part-of this one: a goal is part of several goals (VAN-3104), and work's one link is its parent.
  // The parts the reader sees, and, by their state alone, those in an area of a space the reader is not cleared for.
  const partsRead = near.parts.filter((r) => !r.discarded && (r.seen || r.sealable));
  const partRows = partsRead.filter((r) => r.seen);
  const sealedRows = partsRead.filter((r) => !r.seen);
  const fc = await forecastOf(ctx.db, item.orgId);
  const owners = await ownerLabels(ctx.dbRead, [...partRows.map((r) => (r.owner_kind && r.owner_id ? { kind: r.owner_kind, id: r.owner_id } : null)), ...partRows.flatMap((r) => r.holders.map((id) => ({ kind: 'user' as const, id })))]);
  const rows: PartRow[] = partRows.map((r) => {
    const x = fc.items[r.id];
    const holder = r.holders.map((id) => owners.get(`user:${id}`)).find(Boolean);
    return {
      key: r.key,
      title: r.title,
      url: itemLink(ctx, r.workspace, r.key),
      workspace: r.workspace,
      stateText: stateOf(r.definition, r.state)?.text ?? r.state,
      class: r.class,
      since: dayOf(r.state_since),
      ...(stateOf(r.definition, r.state)?.aside ? { aside: true as const } : {}),
      look: lookOf({ class: r.class, grade: r.grade, live: r.holders.length > 0 }),
      owner: r.owner_kind && r.owner_id ? (owners.get(ownerKey({ kind: r.owner_kind, id: r.owner_id })) ?? 'a person') : null,
      ...(holder ? { holder } : {}),
      ...(x ? { forecast: { p50: x.p50, p85: x.p85 } } : {}),
    };
  });
  // The part the parent finishes with: the open one whose 85% date is last.
  const open = rows.filter((r) => r.forecast && (r.class === 'not-started' || r.class === 'in-progress'));
  const last = open.reduce<PartRow | undefined>((a, b) => (!a || b.forecast!.p85 > a.forecast!.p85 || (b.forecast!.p85 === a.forecast!.p85 && b.forecast!.p50 > a.forecast!.p50) ? b : a), undefined);
  const parts = rows.map((r) => (r === last ? { ...r, setsDate: true as const } : r));
  const outgoing = item.links.filter((l) => OUT[l.rel] && !isReleaseTarget(l.target) && !isCarrierTarget(l.target) && !isVerifiedTarget(l.target));
  const incoming = near.into;
  const fromItems = new Map(incoming.filter(shown).map((r) => [r.id, r]));
  const out = await targetsOf(ctx, p, near, item.id, outgoing);
  const entries = [
    ...outgoing.flatMap((l, i) => (out.targets[i] ? [{ label: OUT[l.rel]!, target: out.targets[i]! }] : [])),
    ...incoming.flatMap((l) => {
      const r = fromItems.get(l.id);
      return r && IN[l.rel] ? [{ label: IN[l.rel]!, target: { text: r.key, url: itemLink(ctx, r.workspace, r.key), title: r.title, state: stateWords(r) } }] : [];
    }),
  ];
  return {
    workspace: ws?.slug ?? '',
    chain,
    parts: parts.slice(0, limit),
    partsTotal: rows.length,
    partsDone: rows.filter((r) => r.class === 'done').length,
    partsSealed: sealedRows.map((r) => ({ stateText: stateOf(r.definition, r.state)?.text ?? r.state, class: r.class })),
    partsHidden: near.parts.length - rows.length - sealedRows.length,
    links: grouped(entries),
    linksHidden: out.hidden + incoming.filter((l) => IN[l.rel] && !fromItems.has(l.id)).length,
  };
}
