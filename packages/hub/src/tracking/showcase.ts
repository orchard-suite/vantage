/**
 * An item's showcase verdict (VAN-3143): the page a job or a person
 * made, that the item gets none, or that a person asks for one. A job and a person fill the same
 * slot, and the person comes first: a job never replaces a person's page
 * and never puts back one a person removed. Which items are owed a page
 * is worked out in showcase-rules.ts.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { showcaseHref, showcaseNow } from './showcase-rules.ts';
import { SHOWCASE_AUDIENCE_MAX, SHOWCASE_REASON_MAX, SHOWCASE_SENTENCE_MAX, type ShowcaseBy, type ShowcaseVerdict } from './showcase-shape.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import { queueShowcasePass } from '../jobs/showcase-queue.ts';

export interface ShowcaseInput {
  /** The page: an HTML file attached to the item, by its name or id. */
  readonly file?: string | undefined;
  /** The page's first sentence: what a list shows and a search finds. */
  readonly sentence?: string | undefined;
  /** Why the item gets no page. */
  readonly none?: string | undefined;
  /** A person asks for a page of this item, done or not: who the page is for, empty when they named nobody. */
  readonly ask?: string | undefined;
  /** A person takes that ask back. */
  readonly unask?: boolean | undefined;
  /** A person takes its page away; no job puts one back. */
  readonly remove?: boolean | undefined;
}

/** Whether the call belongs to a job's run: the run it names is one an install fired. */
async function isJob(ctx: AppContext, p: Principal): Promise<boolean> {
  return p.run ? (await ctx.db.query('select 1 from job_fires where org_id = $1 and run = $2 limit 1', [p.orgId, p.run])).length > 0 : false;
}

/**
 * Gives a done item its showcase verdict. A job and a person fill the same
 * slot, and the person comes first: a job is refused where a person made
 * or removed the page.
 */
export async function showcase(ctx: AppContext, p: Principal, ref: string, input: ShowcaseInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const given = (['file', 'none', 'remove', 'ask', 'unask'] as const).filter((k) => (k === 'ask' ? input.ask !== undefined : input[k]));
  if (given.length !== 1) throw badRequest('a showcase verdict is one of file (the page, an HTML file attached to the item, with its first sentence), none (why it gets no page), ask (who the page is for, empty for nobody named), unask: true (the ask is taken back), or remove: true (a person takes its page away)');
  const by: ShowcaseBy = (await isJob(ctx, p)) ? 'job' : 'person';
  const sentence = input.sentence?.trim() ?? '';
  const reason = input.none?.trim() ?? '';
  if (input.file && !sentence) throw badRequest('a showcase names its first sentence: one line that says what shipped, for the list and for search');
  if (sentence.length > SHOWCASE_SENTENCE_MAX) throw badRequest(tooLong('sentence', sentence.length, `a showcase's first sentence is at most ${SHOWCASE_SENTENCE_MAX} characters`));
  if (reason.length > SHOWCASE_REASON_MAX) throw badRequest(tooLong('none', reason.length, `the reason for no showcase is at most ${SHOWCASE_REASON_MAX} characters`));
  const audience = input.ask?.trim().replace(/\s+/g, ' ') ?? '';
  const marks = input.ask !== undefined || !!input.unask;
  if (audience.length > SHOWCASE_AUDIENCE_MAX) throw badRequest(tooLong('ask', audience.length, `who a showcase is for is at most ${SHOWCASE_AUDIENCE_MAX} characters`));
  if (marks && (by === 'job' || p.background)) throw new HttpError(403, 'only a person asks for a showcase, or their agent in a session they started');
  if (input.remove && by === 'job') throw badRequest('only a person takes a showcase away; a job says none, with why');
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const was = s.showcase;
    // A page a person asked for is made by the item's builder, whose commits finish it before its release does.
    if (s.class !== 'done' && !marks && !was?.ask) throw new HttpError(409, `${s.key} is not done; a showcase is for finished work, or for work a person asked one for`);
    if (input.none && by === 'job' && was?.ask) throw new HttpError(409, `a person asked for a showcase of ${s.key}; make its page`);
    if (input.unask && !was?.ask) return { events: [], line: `unchanged: nobody asked for a showcase of ${s.key}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
    if (by === 'job' && was?.by === 'person' && was.verdict !== 'asked') throw new HttpError(409, `a person ${was.verdict === 'made' ? 'made' : was.verdict === 'none' && was.removed ? 'removed' : 'ruled out'} the showcase of ${s.key}; a job never replaces it`);
    if (input.remove && was?.verdict !== 'made') throw new HttpError(409, `${s.key} has no showcase to take away`);
    const { version } = await showcaseNow(tx, s.id);
    let verdict: ShowcaseVerdict;
    let line: string;
    if (marks) {
      verdict = input.unask ? { verdict: 'unasked', by, version } : { verdict: 'asked', ...(audience ? { audience } : {}), by, version };
      line = input.unask ? `${s.key} is no longer marked for a showcase` : `${s.key} is marked for a showcase${audience ? `, for ${audience}` : ''}: ${was?.verdict === 'made' ? 'later work updates its page' : 'its builder makes the page when it is done'}`;
    } else if (input.file) {
      const file = (await tx.query<{ id: string; name: string; content_type: string }>('select id, name, content_type from item_files where item_id = $1 and (id = $2 or name = $2) order by created_at desc limit 1', [s.id, input.file.trim()]))[0];
      if (!file) throw badRequest(`${s.key} has no file ${input.file}; attach the page first, in the same call: [{"item": "${s.key}", "attach": {...}}, {"item": "${s.key}", "showcase": {"file": "<its name>", "sentence": "..."}}]`);
      if (!file.content_type.startsWith('text/html')) throw badRequest(`${file.name} on ${s.key} is ${file.content_type}, not a page; a showcase is one HTML file`);
      verdict = { verdict: 'made', fileId: file.id, name: file.name, sentence, by, version };
      line = `${s.key} has its showcase${was?.verdict === 'made' ? `, edition ${(was.edition ?? 1) + 1}` : ''}: ${ctx.config.PUBLIC_URL}${showcaseHref(s.key, file.id)}`;
    } else if (input.remove) {
      verdict = { verdict: 'none', reason: 'removed by a person', by, version, removed: true };
      line = `${s.key} has no showcase now: a person removed it, and no job puts one back`;
    } else {
      verdict = { verdict: 'none', reason, by, version };
      line = `${s.key} gets no showcase: ${reason}`;
    }
    // A job's verdict frees its install for the next item owed a page, at once.
    if (by === 'job') await queueShowcasePass(tx, p.orgId, new Date());
    return { events: [{ id: s.id, data: { type: 'showcased', ...verdict } }], line, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
}
