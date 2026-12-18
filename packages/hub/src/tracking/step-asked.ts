/**
 * A step is never a second ask for what the hub already asks (VAN-3188).
 * A clash between records, a challenge to one, and a record that waits
 * for its ruling each meet their rulers in the Inbox, on a page that
 * holds the whole case and its own presses. A step that names one makes
 * its person find it there, rule, and come back to say they did. The hub
 * refuses that step and hands the agent the links to name in its reply.
 */
import type { AppContext } from '../context.ts';
import { waits } from '../decisions/authority.ts';
import { recordUrl } from '../decisions/read.ts';
import { placedByRef, refOf, type PlacedRow } from '../decisions/repo.ts';
import { HttpError } from '../http.ts';
import type { StepLine } from './step-ask.ts';

/** The most citations read out of one card's words. */
const NAMED_MAX = 12;

const CONFLICT = /\bconflicts\/(\d+)\b/g;
const CITATION = /\b[A-Z][A-Z0-9]*-\d+\b/g;

/** Whether the step says the act is the hub's own: one it keeps for people, or one that names no reason at all. */
const hubAct = (l: StepLine): boolean => !l.act && (l.needs === 'act' || l.needs === undefined);

/** What a step names that the hub already asks, each with its link. */
interface Asked {
  readonly step: string;
  readonly what: string;
  readonly url: string;
}

const wordsOf = (l: StepLine): string => `${l.title}\n${l.body ?? ''}`;

/** Refuses the steps whose words name an open clash, or a record with one, or a record that waits for its ruling. */
export async function refuseAsked(ctx: AppContext, orgId: string, lines: readonly StepLine[]): Promise<void> {
  const numbers = [...new Set(lines.flatMap((l) => [...wordsOf(l).matchAll(CONFLICT)].map((m) => Number(m[1]))))];
  const cited = [...new Set(lines.filter(hubAct).flatMap((l) => wordsOf(l).match(CITATION) ?? []))].slice(0, NAMED_MAX);
  if (!numbers.length && !cited.length) return;
  const records = new Map<string, PlacedRow>();
  for (const ref of cited) {
    const row = await placedByRef(ctx.db, orgId, ref);
    if (row) records.set(ref, row);
  }
  const ids = [...records.values()].map((r) => r.id);
  const open = await ctx.db.query<{ number: number; lines: string[] }>(
    "select number, lines from standard_conflicts where org_id = $1 and kind = 'records' and state = 'open' and (number = any($2::int[]) or lines ?| $3::text[]) order by number",
    [orgId, numbers, ids],
  );
  const slugs = new Map((await ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where id = any($1::text[])', [[...new Set([...records.values()].map((r) => r.workspace_id))]])).map((w) => [w.id, w.slug]));
  const at = ctx.config.PUBLIC_URL;
  const found: Asked[] = [];
  for (const l of lines) {
    const words = wordsOf(l);
    const named = new Set([...words.matchAll(CONFLICT)].map((m) => Number(m[1])));
    const mine = hubAct(l) ? [...records].filter(([ref]) => words.includes(ref)).map(([, row]) => row) : [];
    for (const c of open) {
      if (named.has(c.number) || mine.some((r) => c.lines.includes(r.id))) found.push({ step: l.title, what: `conflicts/${c.number}`, url: `${at}/conflicts/${c.number}` });
    }
    for (const r of mine) {
      if (waits(r) && slugs.has(r.workspace_id)) found.push({ step: l.title, what: `${refOf(r)}, which waits for its ruling`, url: `${at}${recordUrl(slugs.get(r.workspace_id)!, refOf(r))}` });
    }
  }
  if (!found.length) return;
  const links = [...new Map(found.map((f) => [f.url, f])).values()];
  const steps = [...new Set(found.map((f) => `"${f.step}"`))];
  throw new HttpError(
    409,
    `${steps.join(' and ')} ${steps.length === 1 ? 'asks' : 'ask'} for what the hub already asks its rulers, in their Inbox, on a page with the whole case and its own presses. A step would have them find it there and come back to say so. Send no step for it. Name each to your person as its link, and say it is one press there: ${links.map((f) => `${f.what} ${f.url}`).join('; ')}. A record's challenges are ruled together, in one press (guide#challenging-a-record)`,
  );
}
