/**
 * Queries in the text space (VAN-3042, VAN-5002). `?<query>` is any set
 * of items, read as rows a page at a time, each page naming the read of
 * the next. `queries` lists the saved ones; `queries/<slug>` is one: its
 * read is its text form, which a write or a patch changes, and its outline
 * is its items. No tool of its own: the five verbs carry it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { runQuery, type QueryAnswer } from '../tracking/query-read.ts';
import { listSaved, QUERIES, savedLink, savedQuery, savedQueryText } from '../tracking/saved-query.ts';
import { rowLine } from './items.ts';
import type { TextThing } from './things.ts';

const n = (x: number): string => x.toLocaleString('en-US');

/** An answer's rows as lines, with its columns, and the read that goes on. */
export function answerLines(ctx: Pick<AppContext, 'config'>, a: QueryAnswer, read = 'vantage_outline'): string[] {
  const lines = [`?${a.query}`, `${n(a.total)} item${a.total === 1 ? '' : 's'}${a.pages > 1 ? `, page ${a.page} of ${a.pages}` : ''}`];
  for (const r of a.rows) lines.push(`${rowLine(ctx, r)}${r.columns ? `  ${Object.entries(r.columns).map(([k, v]) => `${k}: ${v}`).join('  ')}` : ''}`);
  if (a.next) lines.push(`more: ${read} "?${a.next}"`);
  if (!a.total) lines.push('none match; a query reads only the items you may see (guide#queries)');
  return lines;
}

/** `?<query>`: a page of the items it names. */
export async function askText(ctx: AppContext, p: Principal, text: string): Promise<string> {
  return answerLines(ctx, await runQuery(ctx, p, text, { publicly: true })).join('\n');
}

/** `queries`: the caller's saved queries first, then the organization's. */
export async function queriesText(ctx: AppContext, p: Principal): Promise<string> {
  const r = await listSaved(ctx, p, 50);
  return [
    `${QUERIES}: ${n(r.total)} saved quer${r.total === 1 ? 'y' : 'ies'}, yours first`,
    ...r.queries.map((q) => `  ${QUERIES}/${q.slug}  ${q.name}  ${q.mine ? 'yours' : `by ${q.owner}`}  ${q.text}  ${savedLink(ctx, q.slug)}`),
    ...(r.total > r.queries.length ? [`${n(r.total - r.queries.length)} more. more: GET /api/v1/queries?offset=${r.queries.length}`] : []),
    '',
    `A new one: vantage_write to ${QUERIES}/<slug> with this text; whoever opens it reads its items as themselves:`,
    '---',
    'name: API work',
    '---',
    '',
    'kind: SW state: open label: area=api sort: age',
  ].join('\n');
}

/** `queries/<slug>`: its text form, the one a write or a patch changes. */
export async function savedThing(ctx: AppContext, p: Principal, slug: string): Promise<TextThing> {
  const q = await savedQuery(ctx, p, slug);
  const link = savedLink(ctx, slug);
  return { address: `${QUERIES}/${slug}`, version: `${q.updated}:${q.text.length}:${q.name.length}${q.plans ? ':plans' : ''}`, text: savedQueryText(q, link), kind: 'markdown', link };
}

/** A saved query's outline: what it is, then its items as its reader sees them. */
export async function savedOutline(ctx: AppContext, p: Principal, slug: string): Promise<string> {
  const q = await savedQuery(ctx, p, slug);
  const a = await runQuery(ctx, p, `saved: ${slug}`, { publicly: true });
  return [`${QUERIES}/${slug}: ${q.name}  ${q.mine ? 'yours' : `by ${q.owner}`}  ${savedLink(ctx, slug)}`, `query: ${q.text}`, ...answerLines(ctx, a).slice(1)].join('\n');
}
