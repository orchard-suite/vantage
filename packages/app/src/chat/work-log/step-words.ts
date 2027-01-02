/**
 * What an agent at work does now, in a few plain words, for a surface that
 * shows one line of it: the step its own list says it is on, else the
 * newest thing it did. A program it runs is said by what the agent wrote it
 * is for, never as a command.
 */
import { spanText } from '@vantage/layout/folded-lane';
import type { Conversation, EntryOf } from '../state/conversation.ts';
import { deriveThreadNow } from '../timeline/status-line.logic.ts';
import { workEntryOf } from './entry.ts';
import { liveWorkEntryLabel } from './presentation.ts';

/** Before its first step. */
export const READY = 'Getting ready';

/** The newest thing of its own work: a line of what shipped is none of it. */
const newest = (c: Conversation): Conversation['entries'][number] | undefined => c.entries.findLast((e) => e.kind !== 'news');

/** Its step now, in words. */
export function stepNow(c: Conversation): string {
  const line = deriveThreadNow(c).line;
  if (line) return line.title;
  if (c.state !== 'working') return READY;
  const todo = c.todos.find((t) => t.status === 'in_progress');
  if (todo) return todo.activeForm || todo.content;
  const last = newest(c);
  if (last?.kind === 'text') return 'Writing';
  if (last?.kind === 'thinking') return 'Thinking';
  const tool = c.entries.findLast((e): e is EntryOf<'tool'> => e.kind === 'tool');
  return tool ? liveWorkEntryLabel(workEntryOf(tool, true, true), true) : READY;
}

/** Words that open a step as an order, as people and agents write one. */
const ORDERS = new Set('add apply ask build change check clean commit compare copy create delete deploy draft edit find fix get install land list look make measure merge move open plan prove push read record remove render replace review run save search send set show start stop test take try update verify view wait watch write'.split(' '));
const DOUBLED = /^(commit|get|plan|run|set|stop)$/;

/** A step as what it is doing, inside a sentence: `Run the tests` reads `running the tests`. */
export function doing(step: string): string {
  const said = step.trim().replace(/[.\s]+$/, '');
  const [first = '', ...rest] = said.split(' ');
  const low = first.toLowerCase();
  if (ORDERS.has(low)) return [`${DOUBLED.test(low) ? low + low.at(-1) : low.replace(/([^e])e$/, '$1')}ing`, ...rest].join(' ');
  return /^[A-Z][a-z']*$/.test(first) ? said.charAt(0).toLowerCase() + said.slice(1) : said;
}

/** What it does now, for the end of a sentence, and since when where that is known. A job it started and waits for is what it does, once its own turn has nothing running. */
export function nowOf(c: Conversation): { readonly text: string; readonly since?: string } {
  const tool = c.entries.findLast((e): e is EntryOf<'tool'> => e.kind === 'tool' && e.parent === undefined);
  const busy = c.state === 'working' && tool !== undefined && !tool.ended;
  const job = busy || deriveThreadNow(c).line ? undefined : c.tasks.findLast((t) => t.background && !t.ended);
  if (job && (c.state !== 'working' || newest(c)?.kind === 'tool')) return { text: doing(job.description), since: job.startedAt };
  return { text: doing(stepNow(c)), ...(busy ? { since: tool.at } : {}) };
}

/** How long a step has run, once that is a minute: `, 8 min so far`. */
export function soFar(since: string, now: number): string {
  const m = Math.floor((now - Date.parse(since)) / 60_000);
  return m < 1 ? '' : `, ${spanText(m)} so far`;
}

/** A length of work in a row: whole minutes, and never less than one. */
export function minutesText(ms: number): string {
  const m = Math.max(1, Math.floor(ms / 60_000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}
