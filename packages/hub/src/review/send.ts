/**
 * A review ends (VAN-3211): its owner finishes it, which sends every
 * comment they left on it, or skips it. Each comment becomes one new item
 * that came from the work it is about, with its words and its picture, in
 * the owner's next draft plan or else the backlog. Nobody is handed it, so
 * nothing starts. Each write carries the comment's id, so a finish that
 * broke off half way goes on where it stopped when it is pressed again.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { anchorLabel, type PageComment } from '../page-comments/contract.ts';
import { draftsOn, pictureKey, sealMade } from '../page-comments/store.ts';
import { workspaceSlug } from '../text/links.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { attach } from '../tracking/attach-write.ts';
import { itemTransaction, lockItems } from '../tracking/feed.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { withRequired } from '../tracking/labels.ts';
import { isOwner } from '../tracking/owner.ts';
import { reviewOpen, type ReviewAct } from '../tracking/review-shape.ts';
import { WRITTEN_TITLE_MAX } from '../tracking/state.ts';
import { append, stateById } from '../tracking/store.ts';
import { actorOf, link, put } from '../tracking/write.ts';
import { itemHref } from '../web/item-href.ts';
import type { ReviewSent } from './contract.ts';
import { nextDraft, reviewLayer } from './read.ts';
import { PLAN_ORDER, SHIPPED_SQL, type ShippedItem } from './screens.ts';

/** The plan, for the person who answers for it: a review is their say on their own finished sprint. */
async function reviewed(ctx: AppContext, p: Principal, ref: string): Promise<Found> {
  const f = await findItem(ctx, p, ref);
  if (!f.item.review) throw badRequest(`${f.item.key} has no review: only a sprint that ran and finished has one`);
  if (!isOwner(f.item.owner, f.caller)) throw forbidden(`only the owner of ${f.item.key} reviews it`);
  return f;
}

const pct = (f: number): string => `${Math.round(f * 100)}%`;

/** A comment's first line as a title, held to the written limit. */
function titleOf(c: PageComment): string {
  const first = c.body.trim().split('\n')[0]?.trim() || `See the picture: ${anchorLabel(c.anchor)}`;
  return first.length <= WRITTEN_TITLE_MAX ? first : `${first.slice(0, WRITTEN_TITLE_MAX - 3).trimEnd()}...`;
}

/** The new item's body: the person's words, what they were said of, and what its builder shows when it is done. */
function bodyFor(c: PageComment, plan: string, about: { readonly key: string; readonly title: string }): string {
  const a = c.anchor;
  const region = a.kind === 'picture' ? a.region : undefined;
  const where = `Said in the review of ${plan}, about ${about.key} (${about.title}): ${anchorLabel(a)}${region ? `, ${pct(region.x)} across and ${pct(region.y)} down, ${pct(region.w)} wide and ${pct(region.h)} high` : ''}.`;
  const screen = a.kind === 'picture' ? a.screen : undefined;
  return [
    c.body.trim() || 'The picture on this item says it.',
    where,
    `## Done when\n\n- ${screen ? `${screen} does what the comment asks` : 'What the comment asks is done'} (picture)`,
    `## For the agent\n\n${screen ? `The picture on this item from before the change is what the comment is about. Name your own picture's screen \`${screen}\`, so the next review shows the two side by side. ` : ''}When what the comment asks holds for every screen and not only this one, also propose one line to the program's standard that says so.`,
  ].join('\n\n');
}

/** The work a comment is about, and the list its new item goes in: the same as the work's own, or, for an epic, as the first work that shipped under it. */
async function sourceOf(ctx: AppContext, p: Principal, plan: Found, c: PageComment): Promise<{ readonly about: Found; readonly like: Found }> {
  const a = c.anchor;
  if (a.kind !== 'picture' && a.kind !== 'epic') throw badRequest('a comment on a review is on a picture, a part of one, or an epic');
  const about = await findItem(ctx, p, a.kind === 'picture' ? a.item : a.key);
  if (a.kind === 'picture') return { about, like: about };
  const [part] = await ctx.db.query<ShippedItem>(`${SHIPPED_SQL} and i.parent_id = $3 ${PLAN_ORDER} limit 1`, [plan.item.orgId, plan.item.id, about.item.id]);
  return { about, like: part ? await findItem(ctx, p, part.key) : about };
}

/** Makes the item one comment becomes. Made twice with one comment, it is one item. */
async function makeWork(ctx: AppContext, p: Principal, plan: Found, c: PageComment, into: { readonly key: string } | undefined): Promise<{ readonly id: string; readonly key: string; readonly title: string; readonly href: string }> {
  const { about, like } = await sourceOf(ctx, p, plan, c);
  const idem = `review:${c.id}`;
  const a = await put(ctx, p, { kind: like.kind.address, title: titleOf(c), byHub: true, labels: withRequired(like.kind.definition, {}, 'bug'), body: bodyFor(c, plan.item.title, about.item), owner: 'me', ...(into ? { plan: into.key } : {}) }, `${idem}:put`);
  await link(ctx, p, a.key, { rel: 'came-from', target: about.item.key }, `${idem}:from`);
  if (c.anchor.kind === 'picture') {
    const [file] = await ctx.db.query<{ name: string; content_type: string; blob_key: string }>('select name, content_type, blob_key from item_files where id = $1 and item_id = $2', [c.anchor.file, about.item.id]);
    const bytes = file && (await ctx.blob.get(file.blob_key));
    if (file && bytes) await attach(ctx, p, a.key, { name: file.name, contentType: file.content_type, body: bytes, shot: { screen: c.anchor.screen, when: 'before' } }, `${idem}:on`);
  }
  for (const [i, pic] of c.pictures.entries()) {
    const bytes = await ctx.blob.get(pictureKey(p.userId, pic.id));
    if (!bytes) throw new HttpError(409, `${pic.name} is no longer in your store; add it to its comment again`);
    await attach(ctx, p, a.key, { name: pic.name, contentType: pic.mimeType, body: bytes }, `${idem}:p${i}`);
  }
  const made = await findItem(ctx, p, a.key);
  return { id: made.item.id, key: made.item.key, title: made.item.title, href: itemHref(await workspaceSlug(ctx, made.item.workspaceId), made.item.key) };
}

/** Writes the review's end on its plan, once. */
async function end(ctx: AppContext, p: Principal, f: Found, act: Exclude<ReviewAct, 'open'>, made: readonly string[], note: string | undefined): Promise<void> {
  await itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [f.item.id]);
    const s = await stateById(tx, f.item.id, true);
    // Work sent after a skip is the finish of that review, never a second one.
    if (!s?.review || (!reviewOpen(s.review) && !(act === 'finish' && s.review.ended?.how === 'skipped'))) return;
    const members = await membersOf(tx, p.orgId, f.kind.definition);
    await append(tx, { orgId: p.orgId, itemId: s.id, before: s, data: { type: 'review', act, by: p.userId, ...(made.length ? { made } : {}), ...(note ? { note } : {}) }, actor: actorOf(p), key: undefined, answer: `${s.key}: its review ${act === 'finish' ? 'is finished' : 'was skipped'}`, named: (x) => namedBy(f.kind.definition, x, members) });
  });
}

/** Finishes a review: every comment its owner left on it becomes work, then it ends. A finish with no comment only ends it. */
export async function finishReview(ctx: AppContext, p: Principal, ref: string, note?: string): Promise<ReviewSent> {
  const f = await reviewed(ctx, p, ref);
  const layer = reviewLayer(await workspaceSlug(ctx, f.item.workspaceId), f.item.key);
  const drafts = await draftsOn(ctx.db, p.userId, layer);
  const into = await nextDraft(ctx.db, p.orgId, p.userId);
  const made: { readonly id: string; readonly key: string; readonly title: string; readonly href: string; readonly comment: string }[] = [];
  for (const c of drafts) made.push({ ...(await makeWork(ctx, p, f, c, into)), comment: c.id });
  await sealMade(ctx.db, { orgId: p.orgId, userId: p.userId }, layer, made.map((m) => ({ comment: m.comment, itemId: m.id, answer: `It became ${m.key} (${m.title}).` })));
  // What an earlier press made before it broke off counts too.
  const all = await ctx.db.query<{ id: string }>('select item_id as id from page_comments c join comment_batches b on b.id = c.batch_id where c.user_id = $1 and c.page = $2 and c.item_id is not null and b.sent_at >= $3 order by b.sent_at, c.n', [p.userId, layer, f.item.review!.at]);
  await end(ctx, p, f, 'finish', all.map((r) => r.id), note);
  const n = made.length;
  return { made: made.map(({ key, href }) => ({ key, href })), line: `The review of ${f.item.title} is finished.${n ? ` ${n} comment${n === 1 ? '' : 's'} became work${into ? ` in ${into.title}` : ' in the backlog'}: ${made.map((m) => m.key).join(', ')}.` : ''}` };
}

/** Skips a review: its person did not look. What they wrote on it stays, unsent. */
export async function skipReview(ctx: AppContext, p: Principal, ref: string, note?: string): Promise<ReviewSent> {
  const f = await reviewed(ctx, p, ref);
  await end(ctx, p, f, 'skip', [], note);
  return { made: [], line: `You skipped the review of ${f.item.title}.` };
}
