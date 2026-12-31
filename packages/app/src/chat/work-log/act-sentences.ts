/**
 * What a call to an app reads as, from the name of its tool or from the
 * method and path it was sent to: `list_chats` is "Listed chats", and
 * `GET /{}/_apis/test/runs` is "Read runs" (VAN-0006). A name that says no
 * act this file knows is only "Used" something, never guessed to be a
 * change. Pure.
 */
import type { WorkStatus } from './entry.ts';

export type ActKind = 'read' | 'search' | 'edit' | 'other';
/** The verb as an order, at work, and done, and what it does to the thing. */
export type Verb = readonly [base: string, running: string, done: string, kind: ActKind];

const READ: Verb = ['read', 'Reading', 'Read', 'read'];
const OPEN: Verb = ['open', 'Opening', 'Opened', 'read'];
const LIST: Verb = ['list', 'Listing', 'Listed', 'read'];
const SEARCH: Verb = ['search', 'Searching', 'Searched', 'search'];
const LOOK: Verb = ['look for', 'Looking for', 'Looked for', 'search'];
const RUN: Verb = ['run', 'Running', 'Ran', 'other'];
const CHANGE: Verb = ['change', 'Changing', 'Changed', 'edit'];
const DELETE: Verb = ['delete', 'Deleting', 'Deleted', 'edit'];
const ADD: Verb = ['add', 'Adding', 'Added', 'edit'];
const USE: Verb = ['use', 'Using', 'Used', 'other'];

const VERBS: ReadonlyMap<string, Verb> = new Map<string, Verb>([
  ...(['read', 'get', 'fetch', 'show', 'view', 'describe', 'traverse', 'download', 'export'] as const).map((w) => [w, READ] as const),
  ['open', OPEN],
  ['list', LIST],
  ['search', SEARCH],
  ['query', ['query', 'Querying', 'Queried', 'read']],
  ['find', LOOK],
  ['lookup', ['look up', 'Looking up', 'Looked up', 'search']],
  ['ask', ['ask', 'Asking', 'Asked', 'read']],
  ['check', ['check', 'Checking', 'Checked', 'read']],
  ['validate', ['check', 'Checking', 'Checked', 'read']],
  ['count', ['count', 'Counting', 'Counted', 'read']],
  ['compare', ['compare', 'Comparing', 'Compared', 'read']],
  ['render', ['draw', 'Drawing', 'Drew', 'read']],
  ['preview', ['preview', 'Previewing', 'Previewed', 'read']],
  ...(['run', 'execute', 'invoke'] as const).map((w) => [w, RUN] as const),
  ...(['change', 'update', 'patch', 'edit', 'set'] as const).map((w) => [w, CHANGE] as const),
  ...(['delete', 'remove'] as const).map((w) => [w, DELETE] as const),
  ['add', ADD],
  ['create', ['create', 'Creating', 'Created', 'edit']],
  ['write', ['write', 'Writing', 'Wrote', 'edit']],
  ['save', ['save', 'Saving', 'Saved', 'edit']],
  ['upload', ['upload', 'Uploading', 'Uploaded', 'edit']],
  ['draft', ['draft', 'Drafting', 'Drafted', 'edit']],
  ['send', ['send', 'Sending', 'Sent', 'edit']],
  ['reply', ['reply to', 'Replying to', 'Replied to', 'edit']],
  ['post', ['post', 'Posting', 'Posted', 'edit']],
  ['forward', ['forward', 'Forwarding', 'Forwarded', 'edit']],
  ['move', ['move', 'Moving', 'Moved', 'edit']],
  ['copy', ['copy', 'Copying', 'Copied', 'edit']],
  ['restore', ['restore', 'Restoring', 'Restored', 'edit']],
  ['share', ['share', 'Sharing', 'Shared', 'edit']],
  ['merge', ['merge', 'Merging', 'Merged', 'edit']],
  ['start', ['start', 'Starting', 'Started', 'edit']],
  ['stop', ['stop', 'Stopping', 'Stopped', 'edit']],
  ['cancel', ['cancel', 'Canceling', 'Canceled', 'edit']],
  ['withdraw', ['withdraw', 'Withdrawing', 'Withdrew', 'edit']],
  ['approve', ['approve', 'Approving', 'Approved', 'edit']],
  ['propose', ['propose', 'Proposing', 'Proposed', 'edit']],
  ['publish', ['publish', 'Publishing', 'Published', 'edit']],
  ['install', ['install', 'Installing', 'Installed', 'edit']],
]);
const METHODS: Readonly<Record<string, Verb>> = { GET: READ, HEAD: READ, POST: ADD, PUT: CHANGE, PATCH: CHANGE, DELETE };

/** Path words that say a thing in a way nobody does, and those sent as a change that only read. */
const PATH_WORDS: Readonly<Record<string, { readonly verb?: Verb; readonly says: string }>> = {
  wiql: { verb: SEARCH, says: 'work items' },
  workitemsbatch: { verb: READ, says: 'work items' },
  workitems: { says: 'work items' },
  sendmail: { verb: VERBS.get('send')!, says: 'email' },
  getschedule: { verb: READ, says: 'calendars' },
};
/** Things nobody counts, so none is "a" thing. */
const MASS = /^(?:mail|email|access|content|data|health|help|history|info|inventory|load|metadata|text|time|usage|feedback|work|status|activity)$/;

const wordsOf = (name: string): string[] => name.replace(/^[_$]+/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_.-]+/).filter(Boolean).map((w) => w.toLowerCase());

/** One thing as a person says it: a report, chats, repos by project. */
function thing(words: readonly string[], verb: Verb): string {
  const said = words.join(' ');
  const by = words.findIndex((w, i) => i > 0 && /^(?:by|for|in|of|from|to|with)$/.test(w));
  const noun = words[(by < 0 ? words.length : by) - 1] ?? '';
  if (verb[3] === 'search' || verb === USE || /s$|people$/.test(noun) || MASS.test(noun)) return said;
  return `${/^[aeiou]/.test(said) ? 'an' : 'a'} ${said}`;
}

interface Said {
  readonly verb: Verb;
  readonly object: string;
}

function ofName(words: readonly string[]): Said | undefined {
  // A server that groups its tools names the group first: `pipelines_get_builds`.
  const at = words.slice(0, 3).findIndex((w) => VERBS.has(w));
  if (at < 0) return undefined;
  const verb = VERBS.get(words[at]!)!;
  const rest = words.slice(at + 1);
  const object = rest.length ? rest : words.slice(0, at);
  return { verb, object: object.length ? thing(object, verb) : 'something' };
}

function said(act: string): Said {
  const [, method, path] = /^([A-Z]+) (\/.*)$/.exec(act) ?? [];
  if (method === undefined || path === undefined) {
    const words = wordsOf(act);
    return ofName(words) ?? { verb: USE, object: words.join(' ') || 'a tool' };
  }
  const parts = path.split('/').filter((p) => p && p !== '{}' && !/^v\d/.test(p));
  const last = parts.at(-1);
  if (last === undefined) return { verb: METHODS[method] ?? USE, object: 'something' };
  const known = PATH_WORDS[last.toLowerCase()];
  const sent = METHODS[method] ?? USE;
  if (known) return { verb: known.verb ?? sent, object: known.says };
  const words = wordsOf(last);
  const named = method === 'POST' && VERBS.has(words[0] ?? '') ? VERBS.get(words[0]!)! : undefined;
  if (!named) return { verb: sent, object: thing(words, sent) };
  const before = wordsOf(parts.at(-2) ?? '');
  const again = VERBS.get(before[0] ?? '');
  // `/search/query` is a search, however it is asked.
  if (words.length === 1 && again) return { verb: again, object: again === SEARCH ? 'for things' : 'something' };
  const about = words.length > 1 ? words.slice(1) : before;
  return { verb: named, object: about.length ? thing(about, named) : 'something' };
}

/** What an act does to the thing it names. */
export const actKind = (act: string): ActKind => said(act).verb[3];

/** A verb and its object as one line, in the words of where the step stands. */
export function inTense([base, running, done]: readonly [base: string, running: string, done: string, ...rest: unknown[]], object: string, status: WorkStatus): string {
  const verb = status === 'inProgress' ? running : status === 'completed' ? done : status === 'failed' ? `Failed to ${base}` : `Stopped ${running.toLowerCase()}`;
  return `${verb} ${object}`;
}

/** An act as one line. */
export function actSentence(act: string, status: WorkStatus): string {
  const { verb, object } = said(act);
  return inTense(verb, object, status);
}
