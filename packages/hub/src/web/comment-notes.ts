/**
 * The notes on a record, a page, or a diagram as their page draws them
 * (VAN-5017), from their comments: each thread open until someone settles
 * it, then under what came of it. The rows are the same ones a work item's
 * notes answer (notes-model.ts), so one component draws both.
 */
import type { KeyLinks } from '@vantage/model';
import { keysIn } from '@vantage/model';
import { agentShort, type AgentShown } from '../auth/agent-shown.ts';
import { agentsShown, type ShownOf } from '../auth/agents-shown.ts';
import { personLabels } from '../auth/people.ts';
import type { Principal } from '../auth/principal.ts';
import { commentKey, mentionTokens, type CommentRow } from '../comments.ts';
import type { AppContext } from '../context.ts';
import { userLabels } from '../mentions.ts';
import { anchorLabel } from '../page-comments/contract.ts';
import { overrides } from '../roles.ts';
import { askedOf, type Asked } from '../sprout/comment-ask.ts';
import { keysOf } from './decisions-page.ts';
import { namedWords, noteRow, notesSay, shortName, type NotePart, type NoteRow, type NotesModel, type NoteWriter, type Talked, type Word } from './notes-model.ts';
import { nameOf } from './people.ts';
import { firstUnder } from '../writing/first-words.ts';

/** A thing's comments, read and named, before the keys in their words are looked up. */
export interface CommentTalk {
  readonly threads: readonly Talked[];
  /** The keys their words name, for one look at what each is. */
  readonly keys: readonly string[];
}

const SPROUT: AgentShown = { label: 'Sprout', job: 'Sprout' };

/** Newest first within what waits and within what is settled. */
const newest = (a: Talked, b: Talked): number => (b.settled?.at ?? b.said[0]!.at).localeCompare(a.settled?.at ?? a.said[0]!.at);

/** The part a thread is on. A slide's own label counts slides, which move; its words do not. */
const partOf = (c: CommentRow): NotePart | undefined => {
  const a = c.anchor;
  if (!a) return undefined;
  return { on: a, words: c.place === 'changed' && a.kind === 'slide' && !a.whole && a.words ? a.words : a.kind === 'slide' && a.whole ? `Slide ${a.slide + 1}` : anchorLabel(a), place: c.place };
};

/** What a thread nobody settled waits for; `asked` is how Sprout stands where its last word called it. */
function waiting(root: CommentRow, replies: readonly CommentRow[], last: Word, canEdit: boolean, asked: Asked | undefined): NonNullable<Talked['waits']> {
  if ([root, ...replies].some((c) => c.edit_state === 'open')) return canEdit ? { says: 'A change waits for your yes', you: true } : { says: 'A change waits for someone who can edit this', you: false };
  if (asked) return asked.coming ? { says: 'Sprout is reading it', you: false, sprout: true } : { says: 'Sprout stopped without an answer', you: !!asked.chat, ...(asked.chat ? { chat: asked.chat } : {}) };
  return replies.length ? { says: `${shortName(last.writer)} replied`, you: false } : { says: 'Nobody has answered it', you: true };
}

/** Every comment on a thing, oldest first, as its threads for one reader. */
export async function commentTalk(ctx: AppContext, p: Principal, rows: readonly CommentRow[], canEdit: boolean): Promise<CommentTalk> {
  if (!rows.length) return { threads: [], keys: [] };
  const people = rows.flatMap((c) => [c.author_user_id, c.resolved_by]);
  const agents = rows.flatMap((c) => (c.agent && c.agent !== 'sprout' ? [{ agent: c.agent, user: c.author_user_id }] : []));
  const [labels, addresses, shown, asked, firsts] = await Promise.all([
    userLabels(ctx.dbRead, [...people, ...rows.flatMap((c) => mentionTokens(c.text))]),
    personLabels(ctx.dbRead, people),
    agents.length ? agentsShown(ctx.dbRead, p.orgId, agents) : ((() => SPROUT) satisfies ShownOf),
    askedOf(ctx.dbRead, p, rows),
    firstUnder(ctx.dbRead, p.orgId, rows.flatMap((c) => (c.agent ? [commentKey(c.id)] : []))),
  ]);
  const person = (id: string | null): NoteWriter => ({ by: 'person', who: (id && addresses.get(id)) ?? 'a person', name: id !== null && id === p.userId ? 'You' : nameOf((id && labels.get(id)) ?? 'Someone') });
  const writer = (c: CommentRow): NoteWriter => {
    if (!c.agent) return person(c.author_user_id);
    const a = c.agent === 'sprout' ? SPROUT : shown({ agent: c.agent, user: c.author_user_id });
    return { by: 'agent', who: a.label, name: agentShort(a), shown: a };
  };
  const word = (c: CommentRow, alone: boolean): Word => {
    const { text, names } = namedWords(c.text, labels);
    const first = firsts.get(commentKey(c.id))?.[0]?.text;
    return {
      id: c.id,
      at: c.created_at.toISOString(),
      writer: writer(c),
      mine: !c.agent && c.author_user_id === p.userId,
      text,
      ...(names.length ? { names } : {}),
      ...(first ? { first } : {}),
      ...(c.edited_at ? { edited: true } : {}),
      ...(c.author_user_id === p.userId || overrides(p) ? { edit: text, drop: alone } : {}),
      ...(c.edit && c.edit_state ? { proposes: { ...c.edit, state: c.edit_state } } : {}),
    };
  };
  const threads = rows
    .filter((c) => !c.reply_to)
    .map((root): Talked => {
      const replies = rows.filter((c) => c.reply_to === root.id);
      const said = [word(root, replies.every((c) => c.author_user_id === root.author_user_id && !c.agent)), ...replies.map((c) => word(c, true))];
      const part = partOf(root);
      return {
        id: root.id,
        anchor: `note-${root.id}`,
        ask: false,
        said,
        ...(root.resolved_at
          ? { settled: { by: person(root.resolved_by), at: root.resolved_at.toISOString(), mine: root.resolved_by === p.userId, ...(root.settled ? { outcome: root.settled } : {}) } }
          : { waits: waiting(root, replies, said.at(-1)!, canEdit, asked.get((replies.at(-1) ?? root).id)) }),
        ...(root.targets.length ? { targets: root.targets } : {}),
        ...(root.view_id ? { view: root.view_id } : {}),
        ...(part ? { part } : {}),
      };
    });
  const texts = threads.flatMap((t) => t.said.map((w) => w.text));
  return { threads: threads.sort((a, b) => Number(!!b.waits) - Number(!!a.waits) || newest(a, b)), keys: [...keysOf(...texts), ...keysIn(...threads.flatMap((t) => (t.settled?.outcome ? [t.settled.outcome] : [])))] };
}

export const commentRows = (talk: CommentTalk, keys: KeyLinks): NoteRow[] => talk.threads.map((t) => noteRow(t, keys));

/** The section a record's page draws. */
export function commentNotesModel(talk: CommentTalk, api: string, keys: KeyLinks, { reach, since, canEdit }: { readonly reach: string; readonly since?: string | undefined; readonly canEdit: boolean }): NotesModel {
  const rows = commentRows(talk, keys);
  const says = notesSay(rows);
  return { port: 'comments', api, rows, ...(says ? { says } : {}), write: { as: 'note', reach }, ...(since ? { since } : {}), ...(canEdit ? { canEdit: true as const } : {}) };
}
