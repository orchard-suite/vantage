/**
 * A refusal teaches (VAN-5004): every refusal the five verbs answer
 * names the guide topic that explains the rule it broke. A refusal that
 * already names one keeps it; any other is taught by what it was about.
 */
import { isMap, parseDocument } from 'yaml';
import { HttpError } from '../http.ts';
import type { Address } from './address.ts';

/** The guide's topic for the rules of a kind of thing; its headings are its topics. */
export type Topic = 'page-templates' | 'working-in-a-hub' | 'steering-a-department' | 'decision-records-in-a-hub' | 'working-with-items' | 'scopes-and-owners' | 'standards' | 'delegations-and-proposals' | 'routines' | 'status-editions' | 'running-a-program' | 'runs' | 'analytics' | 'queries' | 'journal' | 'time-and-timesheets' | 'load-and-budgets' | 'hub-settings' | 'how-a-desk-works' | 'glossary' | 'shaping-sprout' | 'your-comments-on-a-page' | 'messages-between-chats' | 'dashboards' | 'whether-a-wake-landed' | 'your-friction-score' | 'what-work-needs-an-item' | 'one-thing-in-the-catalog' | 'help-pages' | 'a-reading-list' | 'claims-and-what-they-rest-on';

/** The topic that explains what an address names. A document, a page, and the rest of the text space are working in a hub. */
export function topicOf(a: Pick<Address, 'kind'> | undefined): Topic {
  switch (a?.kind) {
    case 'record':
    case 'registry':
    case 'policies':
    case 'governance':
      return 'decision-records-in-a-hub';
    case 'item':
    case 'kind':
      return 'working-with-items';
    case 'scopes':
    case 'scope':
      return 'scopes-and-owners';
    case 'standards':
    case 'standard':
    case 'conflicts':
    case 'conflict':
    case 'exceptions':
    case 'exception':
      return 'standards';
    case 'delegations':
    case 'delegation':
      return 'delegations-and-proposals';
    case 'routines':
    case 'routine':
    case 'budgets':
      return 'routines';
    case 'status':
      return 'status-editions';
    case 'program':
      return 'running-a-program';
    case 'steering':
      return 'steering-a-department';
    case 'runs':
      return 'runs';
    case 'analytics':
    case 'analytics-grants':
    case 'utilization':
      return 'analytics';
    case 'journal':
    case 'journal-day':
      return 'journal';
    case 'time':
    case 'timesheet':
      return 'time-and-timesheets';
    case 'load':
    case 'load-budgets':
      return 'load-and-budgets';
    case 'playbook':
      return 'how-a-desk-works';
    case 'hub-settings':
      return 'hub-settings';
    case 'wakes':
      return 'whether-a-wake-landed';
    case 'features':
    case 'feature':
      return 'what-work-needs-an-item';
    case 'catalog-thing':
      return 'one-thing-in-the-catalog';
    case 'friction':
    case 'friction-points':
    case 'friction-point':
      return 'your-friction-score';
    case 'glossary':
      return 'glossary';
    case 'page-templates':
      return 'page-templates';
    case 'sprout':
      if ('path' in a && typeof a.path === 'string' && /^chats(\/|$)/.test(a.path)) return 'messages-between-chats';
      return 'path' in a && typeof a.path === 'string' && /^comments(\/|$)/.test(a.path) ? 'your-comments-on-a-page' : 'shaping-sprout';
    case 'request':
      return 'help-pages';
    case 'reading':
      return 'a-reading-list';
    case 'why':
    case 'breaks':
    case 'stale':
      return 'claims-and-what-they-rest-on';
    case 'ask':
    case 'queries':
    case 'query':
      return 'queries';
    case 'dashboards':
    case 'dashboard':
      return 'dashboards';
    default:
      return 'working-in-a-hub';
  }
}

/** A refusal's words, ending with the guide topic it teaches. */
export function taught(err: unknown, topic: Topic): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/guide#[a-z0-9-]+/.test(message)) return message;
  const own = err instanceof HttpError && typeof err.details?.['topic'] === 'string' ? err.details['topic'] : topic;
  return `${message} (guide#${own})`;
}

/** The same refusal, carrying its topic in its words, for a door that answers the message. */
export function teach(err: unknown, topic: Topic): unknown {
  if (!(err instanceof HttpError)) return err instanceof Error ? new HttpError(400, taught(err, topic)) : err;
  return new HttpError(err.status, taught(err, topic), err.details);
}

/** The results of one change that did not save. */
export function notSaved<R extends { status: string }>(results: readonly R[]): R[] {
  return results.filter((r) => r.status === 'refused' || r.status === 'conflict');
}

/** The first line of a change where some things saved and some did not, so one refusal never reads as the whole change lost. */
export function mixedLine(results: readonly { address: string }[], failed: readonly { address: string }[]): string[] {
  if (failed.length === 0 || failed.length === results.length) return [];
  return [`${results.length - failed.length} of ${results.length} saved. Not saved: ${failed.map((r) => r.address).join(', ')}. The rest below is saved; send only ${failed.length === 1 ? 'that one' : 'those'} again.`];
}

/** A page's Markdown sent where a document's YAML goes: the refusal that names the page's own address. Undefined when the text is YAML. */
export function pageSentAsDocument(text: string, address = ''): string | undefined {
  if (!isPageMarkdown(text)) return undefined;
  return `${address} is a document, and its text is YAML. What you sent is a page's Markdown: write it to ${address}/pages/<name>.md, and the hub makes the document for it (guide#working-in-a-hub)`;
}

/** Markdown a page holds: it opens with a heading, or with a front matter block whose body is no YAML map. A document's YAML is a map, even one that opens with `---`. */
function isPageMarkdown(text: string): boolean {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() !== '');
  if (start < 0) return false;
  if (/^#{1,6}[ \t]+\S/.test(lines[start]!)) return !isMap(parseDocument(text).contents);
  if (lines[start]!.trimEnd() !== '---') return false;
  const close = lines.findIndex((line, i) => i > start && /^(---|\.\.\.)\s*$/.test(line));
  if (close < 0) return false;
  const body = lines.slice(close + 1).join('\n');
  if (body.trim() === '') return false;
  return !isMap(parseDocument(body).contents);
}
