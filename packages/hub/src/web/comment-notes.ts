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
import { mentionTokens, type CommentRow } from '../comments.ts';
import type { AppContext } from '../context.ts';
import { userLabels } from '../mentions.ts';
import { overrides } from '../roles.ts';
import { keysOf } from './decisions-page.ts';
import { namedWords, noteRow, notesSay, shortName, type NoteRow, type NotesModel, type NoteWriter, type Talked, type Word } from './notes-model.ts';
import { nameOf } from './people.ts';

/** A thing's comments, read and named, before the keys in their words are looked up. */
export interface CommentTalk {
  readonly threads: readonly Talked[];
  /** The keys their words name, for one look at what each is. */
  readonly keys: readonly string[];
}

const SPROUT: AgentShown = { label: 'Sprout', job: 'Sprout' };

/** Newest first within what waits and within what is settled. */
const newest = (a: Talked, b: Talked): number => (b.settled?.at ?? b.said[0]!.at).localeCompare(a.settled?.at ?? a.said[0]!.at);

/** Every comment on a thing, oldest first, as its threads for one reader. */
export async function commentTalk(ctx: AppContext, p: Principal, rows: readonly CommentRow[]): Promise<CommentTalk> {
  if (!rows.length) return { threads: [], keys: [] };
  const people = rows.flatMap((c) => [c.author_user_id, c.resolved_by]);
  const agents = rows.flatMap((c) => (c.agent && c.agent !== 'sprout' ? [{ agent: c.agent, user: c.author_user_id }] : []));
  const [labels, addresses, shown] = await Promise.all([
    userLabels(ctx.dbRead, [...people, ...rows.flatMap((c) => mentionTokens(c.text))]),
    personLabels(ctx.dbRead, people),
    agents.length ? agentsShown(ctx.dbRead, p.orgId, agents) : ((() => SPROUT) satisfies ShownOf),
  ]);
  const person = (id: string | null): NoteWriter => ({ by: 'person', who: (id && addresses.get(id)) ?? 'a person', name: id !== null && id === p.userId ? 'You' : nameOf((id && labels.get(id)) ?? 'Someone') });
  const writer = (c: CommentRow): NoteWriter => {
    if (!c.agent) return person(c.author_user_id);
    const a = c.agent === 'sprout' ? SPROUT : shown({ agent: c.agent, user: c.author_user_id });
    return { by: 'agent', who: a.label, name: agentShort(a), shown: a };
  };
  const word = (c: CommentRow, alone: boolean): Word => {
    const { text, names } = namedWords(c.text, labels);
    return {
      id: c.id,
      at: c.created_at.toISOString(),
      writer: writer(c),
      mine: !c.agent && c.author_user_id === p.userId,
      text,
      ...(names.length ? { names } : {}),
      ...(c.edited_at ? { edited: true } : {}),
      ...(c.author_user_id === p.userId || overrides(p) ? { edit: text, drop: alone } : {}),
    };
  };
  const threads = rows
    .filter((c) => !c.reply_to)
    .map((root): Talked => {
      const replies = rows.filter((c) => c.reply_to === root.id);
      const said = [word(root, replies.every((c) => c.author_user_id === root.author_user_id && !c.agent)), ...replies.map((c) => word(c, true))];
      return {
        id: root.id,
        anchor: `note-${root.id}`,
        ask: false,
        said,
        ...(root.resolved_at
          ? { settled: { by: person(root.resolved_by), at: root.resolved_at.toISOString(), mine: root.resolved_by === p.userId, ...(root.outcome ? { outcome: root.outcome } : {}) } }
          : { waits: replies.length ? { says: `${shortName(said.at(-1)!.writer)} replied`, you: false } : { says: 'Nobody has answered it', you: true } }),
        ...(root.targets.length ? { targets: root.targets } : {}),
        ...(root.view_id ? { view: root.view_id } : {}),
      };
    });
  const texts = threads.flatMap((t) => t.said.map((w) => w.text));
  return { threads: threads.sort((a, b) => Number(!!b.waits) - Number(!!a.waits) || newest(a, b)), keys: [...keysOf(...texts), ...keysIn(...threads.flatMap((t) => (t.settled?.outcome ? [t.settled.outcome] : [])))] };
}

export const commentRows = (talk: CommentTalk, keys: KeyLinks): NoteRow[] => talk.threads.map((t) => noteRow(t, keys));

/** The section a record's page draws. */
export function commentNotesModel(talk: CommentTalk, api: string, keys: KeyLinks, { reach, since }: { readonly reach: string; readonly since?: string | undefined }): NotesModel {
  const rows = commentRows(talk, keys);
  const says = notesSay(rows);
  return { port: 'comments', api, rows, ...(says ? { says } : {}), write: { as: 'note', reach }, ...(since ? { since } : {}) };
}
