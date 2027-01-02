/**
 * The answer Vantage gives a question at once (VAN-3155 point 6): one
 * public note, resting on the help pages of its space and nothing else.
 * The triage job writes it on a request whose type turned it on. What it
 * may rest on is held here, not in the job's words: each page is one its
 * asker may read, and each names the words on it that answer, which the
 * hub finds there or refuses. So nothing the team alone reads, and nothing
 * the agent only thinks, goes out as an answer.
 *
 * It closes nothing. The request goes back to where a person takes it, its
 * asker is asked whether that solved it (solved.ts), and only their yes
 * resolves it. There is one, ever: after it, a person answers.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { backMove, JOB_NAMED, JOB_WORDS, jobOfState } from '../jobs/triage.ts';
import { personPrincipal } from '../models/desk.ts';
import type { Found } from './access.ts';
import { helpPages, type SaidPage } from './help-pages.ts';
import { classOf } from './kinds.ts';
import type { AnswerPage } from './note-events.ts';
import { AUDIENCE_NOW, UNRETRACTED } from './note-sql.ts';
import { typeNamed, typeTitle } from './request-types.ts';
import { isRequest } from './risk.ts';
import type { ItemState } from './state.ts';
import type { Pending } from './write.ts';

/** A help page an answer says it rests on: its address, and the words of it that answer. */
export interface AnswerFrom {
  readonly page: string;
  readonly quote: string;
}

/** The most pages one answer rests on. */
export const ANSWER_PAGES = 3;
/** The fewest letters that say something: a word or two is on every page. */
const QUOTE_MIN = 12;

/** Words as they are compared: with no Markdown in them, however they were wrapped. */
const plain = (s: string): string =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>|]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** The help pages of a request's space, as the person who asked it may read them. */
export async function askersPages(ctx: AppContext, item: Pick<ItemState, 'askerId' | 'workspaceId'>): Promise<readonly SaidPage[]> {
  const asker = item.askerId && !item.askerId.startsWith('app:') ? await personPrincipal(ctx.db, item.askerId) : undefined;
  const ws = asker && (await maybe<{ id: string; slug: string }>(ctx.db, 'select id, slug from workspaces where id = $1', [item.workspaceId]));
  return asker && ws ? helpPages(ctx, asker, ws) : [];
}

/** The answer as its note keeps it: the pages it rests on, and its words with a link to each. Refused when its type takes none, or a page does not say it. */
export async function answerFrom(ctx: AppContext, p: Principal, f: Found, from: readonly AnswerFrom[], text: string): Promise<{ readonly text: string; readonly pages: readonly AnswerPage[] }> {
  const { item, kind } = f;
  const def = kind.definition;
  if (!isRequest(def)) throw badRequest(`answer_from goes with a note on a request, and ${item.key} is a ${kind.name}`);
  if (!isAgent(p)) throw badRequest('answer_from marks what Vantage answered by itself; a person writes a public note');
  if (!item.askerId) throw badRequest(`nobody asked for ${item.key}, so there is nobody to answer`);
  const type = typeNamed(def, item.labels['type']);
  if (!type) throw badRequest(`${item.key} has no type yet; set its type first, since the type says whether it is answered from the help pages`);
  if (!type.answers) throw forbidden(`${kind.name} does not answer ${typeTitle(type)} from the help pages (guide#answers-from-the-help-pages); leave it for a person, with no public note`);
  if (!from.length || from.length > ANSWER_PAGES) throw badRequest(`an answer rests on 1 to ${ANSWER_PAGES} help pages`);
  const may = await askersPages(ctx, item);
  const pages: (AnswerPage & { readonly href: string })[] = [];
  for (const { page, quote } of from) {
    const at = may.find((x) => x.address === page.trim() || x.href === page.trim());
    if (!at) throw badRequest(`${page} is no help page of this space that the person who asked may read; answer only from ${may.length ? may.map((x) => x.address).join(', ') : 'its help pages, and it has none they may read'}. When none answers, write no public note`);
    const said = plain(quote);
    if (said.length < QUOTE_MIN || !plain(at.text).includes(said)) throw badRequest(`${at.address} does not say "${quote.slice(0, 120)}"; quote the words on the page that answer, as they stand there. When none do, write no public note`);
    if (!pages.some((x) => x.page === at.address)) pages.push({ page: at.address, title: at.title, quote: quote.trim(), href: at.href });
  }
  // Each page is linked, whatever the words were when they were last said again in plainer ones.
  const lost = pages.filter((x) => !text.includes(x.href));
  const links = lost.map((x) => `[${x.title.replace(/[[\]]/g, '')}](${x.href})`).join(', ');
  return { text: lost.length ? `${text}\n\nFrom the help pages: ${links}` : text, pages: pages.map(({ href: _, ...x }) => x) };
}

/** What answering adds to the note's own write: a request with the job goes back to where a person takes it. Refused once it was answered, or its team has it. */
export async function answerMoves(tx: Db, f: Found, s: ItemState, draft = false): Promise<{ readonly events: readonly Pending[]; readonly said: string }> {
  const def = f.kind.definition;
  if (s.class !== 'not-started') throw new HttpError(409, `${s.key} is ${s.state}, so its team has it; a person answers it now`);
  const before = await maybe<{ hub: boolean }>(
    tx,
    `select e.data ? 'answer' as hub from item_events e
      where e.item_id = $1 and e.type = 'noted' and (coalesce(${AUDIENCE_NOW('e')}, e.data ->> 'audience') = 'public' or (e.data ? 'answer' and e.data ? 'draft' and ${UNRETRACTED('e')})) and (e.data ? 'answer' or (e.actor_kind in ('person', 'token') and e.agent_id is null and e.actor_id <> $2 and not $3::jsonb ? e.actor_id))
      order by e.position desc limit 1`,
    [s.id, s.askerId, JSON.stringify(s.askers)],
  );
  if (before) throw new HttpError(409, before.hub ? `${s.key} has an answer from the help pages already, sent or waiting as a draft; a person answers it from here` : `a person answered ${s.key} already`);
  const act = jobOfState(def, s.state);
  const back = act && backMove(def, s.state, act);
  if (!back) return { events: [], said: draft ? '' : '; it stays in the queue until they say it solved it, or a person takes it' };
  const note = draft
    ? `${JOB_NAMED[act]} wrote an answer from the help pages. It is a draft on this request, and goes to whoever asked when someone presses Send on it.`
    : `Answered from the help pages by ${JOB_WORDS[act]}. It waits here until the person who asked says it solved it, or someone takes it.`;
  return { events: [{ id: s.id, data: { type: 'moved', from: s.state, to: back.to, class: classOf(def, back.to)!, note, audience: 'team' }, move: back }], said: draft ? `; it is in ${back.to}` : `; it is in ${back.to} until they say it solved it, or a person takes it` };
}
