/**
 * The one conversation a person has on a thing (VAN-5021 point 7): Ask
 * Sprout on a work item, a record, a document, a file, a page of the guide,
 * a job's run, or a thing or a run of the catalog always opens the same one. The thing is known by a lasting
 * key, never its address, so a thing that moves or is renamed keeps its
 * conversation. While the person has a conversation on the step their item
 * stands in, that one is the item's. A run started on an item is never it:
 * a question there would land in the middle of the work.
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { runAtPage } from '../catalog/run-asked.ts';
import { thingName } from '../catalog/thing.ts';
import { requireDecision } from '../decisions/read.ts';
import { deskRun } from '../desk/acts.ts';
import { fileHere } from '../files/home.ts';
import { guideHref, pageNamed } from '../guide/book.ts';
import { helpFor, OWN } from '../guide/own-text.ts';
import { shippedGuide } from '../guide/shipped.ts';
import { HttpError } from '../http.ts';
import { parseAddress } from '../text/address.ts';
import { placeAddress } from '../text/items.ts';
import { documentLink, recordLink } from '../text/links.ts';
import { documentAt } from '../text/things.ts';
import { findReadable } from '../tracking/access.ts';
import { thingPath } from '../tracking/thing-ref.ts';
import { OPENED, openingOf, type Opening } from './about.ts';
import type { AboutRef } from './contract.ts';
import { stepChat } from './on-item.ts';
import { ownConversation, type ConversationRow, type Owner } from './store.ts';

/** A thing Ask Sprout is pressed on, as the person may see it. */
export interface AskedThing {
  readonly key: string;
  readonly title: string;
  /** The item or the run it is, which tell Sprout more than their name. */
  readonly ref?: { readonly item: string } | { readonly run: string };
  readonly itemId?: string;
  /** Where any other thing opens in the hub, and the address Sprout reads it at. */
  readonly href?: string;
  readonly address?: string;
}

/** A link of the hub's as a page of it names it. */
const inHub = (link: string): string => {
  const at = new URL(link);
  return `${at.pathname}${at.search}${at.hash}`;
};

async function itemAsked(ctx: AppContext, p: Principal, key: string): Promise<AskedThing> {
  const { item } = await findReadable(ctx, p, key);
  return { key: `item:${item.id}`, title: `${item.key}: ${item.title}`, ref: { item: item.key }, itemId: item.id };
}

async function runAsked(ctx: AppContext, p: Principal, run: string): Promise<AskedThing> {
  return { key: `run:${run}`, title: `a run of ${(await deskRun(ctx, p, run)).template}`, ref: { run } };
}

/** The thing a conversation is asked for; none for an address that names no single thing. One the person may not see is refused. */
export async function askedThing(ctx: AppContext, p: Principal, ref: AboutRef): Promise<AskedThing | undefined> {
  if ('item' in ref) return itemAsked(ctx, p, ref.item);
  if ('run' in ref) return runAsked(ctx, p, ref.run);
  const run = await runAtPage(ctx, p, ref.thing);
  if (run) return { key: `catalog-run:${run.id}`, title: run.title, href: run.href, address: run.href };
  const a = await placeAddress(ctx, p, parseAddress(ref.thing));
  if (a.kind === 'item') return itemAsked(ctx, p, a.key);
  if (a.kind === 'runs') return runAsked(ctx, p, a.id);
  if (a.kind === 'record') {
    const { row, workspace } = await requireDecision(ctx, p, a.ref, 'viewer');
    return { key: `record:${row.id}`, title: `${a.ref}: ${row.title}`, href: inHub(recordLink(ctx, workspace, a.ref)), address: a.ref };
  }
  // A document and each of its pages and views are one thing to talk about.
  if (a.kind === 'document' || a.kind === 'page') {
    const at = await documentAt(ctx, p, a, 'viewer');
    return at && { key: `doc:${at.doc.id}`, title: at.doc.name, href: inHub(documentLink(ctx, at.ws.slug, at.doc.slug)), address: `${at.ws.slug}/${at.doc.slug}` };
  }
  if (a.kind === 'catalog-thing') {
    const t = await thingName(ctx, p, a.thing);
    return { key: `thing:${t.kind}:${t.key}`, title: t.title, href: t.href, address: thingPath(t) };
  }
  if (a.kind === 'file') {
    const { id, file } = await fileHere(ctx, p, a.id);
    return { key: `file:${id}`, title: file?.name ?? 'A file', href: `/files/${encodeURIComponent(id)}`, address: `files/${id}` };
  }
  if (a.kind === 'help' && a.page?.startsWith(OWN)) {
    const t = await helpFor(ctx, p, a.page);
    return { key: `help:${t.address.slice('help/'.length)}`, title: t.title, href: inHub(t.link), address: t.address };
  }
  if (a.kind === 'help' && a.page) {
    const book = shippedGuide();
    const page = pageNamed(book, a.page);
    return page && { key: `help:${page.id}`, title: page.title, href: guideHref(book, page.id), address: `help/${page.id}` };
  }
  return undefined;
}

/** The thing at an address a page names, or none where it names no thing the person can ask about. */
export async function askedAt(ctx: AppContext, p: Principal, address: string): Promise<AskedThing | undefined> {
  return askedThing(ctx, p, { thing: address }).catch((err: unknown) => {
    if (err instanceof HttpError && err.status < 500) return undefined;
    throw err;
  });
}

/** What a new conversation on the thing starts with. */
export async function openingAsked(ctx: AppContext, p: Principal, t: AskedThing): Promise<Opening> {
  if (t.ref) return openingOf(ctx, p, t.ref);
  const href = t.href ?? '/';
  return { about: { href, title: t.title, text: [`# ${t.title}`, `Link: ${href}`, ...(t.address ? [`Address: ${t.address}`] : []), '', OPENED].join('\n') } };
}

/** The person's conversation on the thing, settled or not; none before their first, or once it is deleted. */
export async function chatOn(db: Db, o: Owner, t: AskedThing): Promise<ConversationRow | undefined> {
  const step = t.itemId ? await stepChat(db, o, t.itemId) : undefined;
  if (step) return ownConversation(db, o, step.id);
  return maybe<ConversationRow>(db, 'select * from sprout_conversations where org_id = $1 and user_id = $2 and about_key = $3', [o.orgId, o.userId, t.key]);
}
