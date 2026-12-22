/**
 * A record's whole case on the Inbox's card (VAN-5013): its sections, and
 * what it rests on, so the person who rules reads why it was proposed and
 * what was rejected without leaving the queue. The records it supersedes,
 * inherits, and names; the documents it governs; the notes left on
 * it; and every link its text holds, files among them. Read with the
 * decision the card already reads, plus one read of its notes.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Alternative, Decision, DecisionStub, Stance } from '../decisions/types.ts';
import { recordUrl } from '../decisions/read.ts';
import { listComments, mentionTokens, onRecord } from '../comments.ts';
import { renderMentions, userLabels } from '../mentions.ts';
import { linksFor, type Links } from '../text/links.ts';
import { keysOf } from '../web/decisions-page.ts';

/** One thing a record rests on: what it is to the record, its key or place, its title, and where it opens. */
export interface Rest {
  readonly rel: string;
  readonly key: string;
  readonly title: string;
  readonly href: string;
}

/** What a record rests on, in the groups a person reads it by. */
export interface Rests {
  readonly records: readonly Rest[];
  readonly documents: readonly Rest[];
  readonly links: readonly Rest[];
}

/** A note on the record: who left it, when, and its words. */
export interface CaseNote {
  readonly who: string;
  readonly at: string;
  readonly text: string;
}

export interface RecordCase {
  readonly title: string;
  readonly context: string;
  readonly consequences: string;
  readonly alternatives: readonly Alternative[];
  readonly rests: Rests;
  readonly notes: readonly CaseNote[];
  /** Every open note thread, when more than the card lists. */
  readonly notesAll: number;
  /** Every key its text names, resolved for the reader. */
  readonly links: Links;
}

/** How many notes the card lists before the record's page holds the rest. */
const NOTES = 5;

const STANCE: Record<Stance, string> = { builds: 'builds on this rule', refines: 'makes this rule stricter', departs: 'an exception to this rule' };

/** A Markdown link whose target is a page or a file, with its words; a key is no link here, the text resolves it. */
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;

function linksIn(markdown: string): Rest[] {
  return [...markdown.matchAll(LINK)].map((m) => ({ rel: /\/files?\//.test(m[2]!) ? 'a file' : 'a link', key: m[2]!, title: m[1]!, href: m[2]! }));
}

const once = <T extends Rest>(rows: readonly T[], seen = new Set<string>()): T[] => rows.filter((r) => !seen.has(r.href) && seen.add(r.href));

/** The record's whole case, as its reader may see it. */
export async function recordCase(ctx: AppContext, p: Principal, d: Decision): Promise<RecordCase> {
  const text = [d.context, d.decision, d.consequences, ...d.alternatives.map((a) => a.rejected)];
  const [links, comments] = await Promise.all([linksFor(ctx, p, keysOf(...text)), listComments(ctx.dbRead, onRecord(d.id), { open: true })]);
  const stub = (s: DecisionStub, rel: string): Rest => ({ rel, key: s.ref, title: s.title, href: recordUrl(d.workspace, s.ref) });
  const named = [...links].filter(([k, l]) => l.kind === 'record' && k !== d.ref).map(([k, l]): Rest => ({ rel: 'named in its text', key: k, title: l.title, href: l.url }));
  const records = once(
    [...(d.supersedes ? [stub(d.supersedes, 'it supersedes')] : []), ...d.inherits.map((x) => stub(x.line, STANCE[x.stance])), ...d.related.map((s) => stub(s, 'related')), ...named],
    new Set([recordUrl(d.workspace, d.ref)]),
  );
  const documents = once(d.governs.map((g) => ({ rel: g.box ? `box ${g.box}` : g.view ? `view ${g.view}` : 'the document', key: g.document, title: g.documentName, href: `/w/${encodeURIComponent(g.workspace)}/${encodeURIComponent(g.document)}${g.view ? `#${encodeURIComponent(g.view)}` : ''}` })));
  const roots = comments.filter((c) => !c.reply_to);
  const shown = roots.slice(-NOTES);
  const labels = shown.length ? await userLabels(ctx.dbRead, shown.flatMap((c) => [c.author_user_id, ...mentionTokens(c.text)])) : new Map<string, string>();
  return {
    title: d.title,
    context: d.context,
    consequences: d.consequences,
    alternatives: d.alternatives,
    rests: { records, documents, links: once(text.flatMap(linksIn)) },
    notes: shown.map((c) => ({ who: (c.author_user_id && labels.get(c.author_user_id)) || 'Someone', at: c.created_at.toISOString(), text: renderMentions(c.text, labels) })),
    notesAll: roots.length,
    links,
  };
}

/** Opening words that read the same in the middle of a sentence. */
const PLAIN = new Set(['a', 'an', 'the', 'every', 'each', 'no', 'only', 'all', 'any', 'one', 'some', 'our', 'its', 'their', 'this', 'that']);

/**
 * The ask a record's card heads with, written from its title. A title that
 * opens with a plain word reads on as a sentence (Accept that the Inbox
 * shows the approvals that wait on you?); any other opening word may be a
 * name, so the title is quoted as it stands. A revision asks about the
 * change, and one that came back to its proposer says so.
 */
export function recordAsk(title: string, what: string): string {
  const t = title.trim().replace(/[.!?]+$/, '');
  if (what === 'clash') return `Your change to "${t}" needs writing again.`;
  if (what === 'revision') return `Accept this change to "${t}"?`;
  const first = t.split(/\s/, 1)[0] ?? '';
  return PLAIN.has(first.toLowerCase()) ? `Accept that ${first.toLowerCase()}${t.slice(first.length)}?` : `Accept "${t}"?`;
}
