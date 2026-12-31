/**
 * Who changed what on a YouTrack issue, and when, from its activity stream:
 * its fields, title, text, links, files, tags, boards, readers, and the
 * project moves that gave it a new key. A comment is not here, as the ticket
 * carries it whole, and neither is the resolved date, which only repeats
 * what the state's own change says.
 */
import { HISTORY_CHANGES_MAX, historyValue, isoOf, type TicketHistory } from './ticket.ts';
import { all, ask, USER, ytPerson, type YtCtx, type YtProject, type YtUser } from './youtrack-client.ts';

const CHANGES = ['CustomFieldCategory', 'SummaryCategory', 'DescriptionCategory', 'LinksCategory', 'AttachmentsCategory', 'TagsCategory', 'SprintCategory', 'ProjectCategory', 'IssueVisibilityCategory', 'CommentTextCategory'] as const;
/** What makes a ticket worth reading again: every change above, and a comment written, deleted, or shown to others. */
const TOUCHED = [...CHANGES, 'IssueCreatedCategory', 'CommentsCategory', 'CommentVisibilityCategory', 'CommentAttachmentsCategory', 'IssueResolvedCategory'];

/** The key a project move took away: YouTrack sends the number and the project, never the readable key. */
interface YtIssueKey {
  numberInProject?: number;
  project?: { shortName?: string };
}

interface YtSide extends YtUser, YtIssueKey {
  $type?: string;
  presentation?: string;
  idReadable?: string;
  text?: string;
}

export interface YtActivity {
  id: string;
  timestamp?: number;
  category?: { id?: string };
  author?: YtUser | null;
  field?: { name?: string; presentation?: string; customField?: { fieldType?: { id?: string } } | null } | null;
  added?: YtSide[] | YtSide | string | number | null;
  removed?: YtSide[] | YtSide | string | number | null;
}

const SIDE = `${USER},presentation,idReadable,text,numberInProject,project(shortName)`;
const FIELDS = `id,timestamp,category(id),author(${USER}),field(name,presentation,customField(fieldType(id))),added(${SIDE}),removed(${SIDE})`;

export const activitiesOf = (ctx: YtCtx, issue: string): Promise<YtActivity[]> => all<YtActivity>(ctx, `/issues/${encodeURIComponent(issue)}/activities?categories=${CHANGES.join(',')}&fields=${FIELDS}`);

const keyOf = (k: YtIssueKey): string => (k.project?.shortName && k.numberInProject !== undefined ? `${k.project.shortName}-${k.numberInProject}` : '');
const sides = (v: YtActivity['added']): YtSide[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);

/** The keys an issue had before it moved here, as its moves say. */
export const formerKeysOf = (activities: readonly YtActivity[], now: string): string[] =>
  [...new Set(activities.filter((a) => a.category?.id === undefined || a.category.id === 'ProjectCategory').flatMap((a) => sides(a.removed).map(keyOf)).filter((k) => k && k !== now))];

/** A length of time in hours and minutes. */
const hours = (minutes: number): string => [minutes >= 60 ? `${Math.floor(minutes / 60)}h` : '', minutes % 60 || !minutes ? `${minutes % 60}m` : ''].filter(Boolean).join(' ');

/** One side of a change in a few words: a day, a length, a key, a name. */
function wordsOf(v: YtActivity['added'], type: string | undefined): string | undefined {
  if (typeof v === 'number') return historyValue(type?.startsWith('date') ? isoOf(v).slice(0, 10) : type === 'period' ? hours(v) : v);
  if (typeof v === 'string') return historyValue(v);
  return historyValue(sides(v).map((x) => x.idReadable ?? (keyOf(x) || (x.fullName ?? x.name ?? x.presentation ?? x.text ?? ''))).filter(Boolean).join(', '));
}

/** What each kind of change is of, for one that is no field of the project's own. */
const OF: Readonly<Record<string, string>> = { SummaryCategory: 'Summary', DescriptionCategory: 'Description', AttachmentsCategory: 'Attachment', TagsCategory: 'Tags', ProjectCategory: 'Project', IssueVisibilityCategory: 'Visible to', CommentTextCategory: 'Comment' };

/** The issue's changes as a ticket's history, oldest first. */
export function historyOf(activities: readonly YtActivity[]): TicketHistory[] {
  return activities
    .flatMap((a): TicketHistory[] => {
      if (a.timestamp === undefined || !a.category?.id) return [];
      const field = OF[a.category.id] ?? a.field?.presentation ?? a.field?.name;
      if (!field) return [];
      const type = a.field?.customField?.fieldType?.id;
      const from = wordsOf(a.removed, type);
      const to = wordsOf(a.added, type);
      const by = ytPerson(a.author);
      return [{ id: a.id, ...(by ? { by } : {}), at: isoOf(a.timestamp), changes: [{ field, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) }].slice(0, HISTORY_CHANGES_MAX) }];
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

interface YtTouch {
  target?: YtTarget | YtTarget[] | null;
}
interface YtTarget {
  id?: string;
  $type?: string;
  issue?: { id?: string } | null;
}

/**
 * The ids of the project's issues anything changed on since a time. It asks
 * the project's one stream of changes: an issue's own time of last update
 * stands still when a comment is reworded or a workflow changes a field.
 */
export async function changedSince(ctx: YtCtx, project: YtProject, since: number): Promise<string[]> {
  const out = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await ask<{ activities?: YtTouch[]; hasAfter?: boolean; afterCursor?: string }>(
      ctx,
      `/activitiesPage?issueQuery=${encodeURIComponent(`project: {${project.shortName}}`)}&categories=${TOUCHED.join(',')}&start=${since}&fields=activities(target(id,$type,issue(id))),hasAfter,afterCursor&$top=${ctx.config.pageSize}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    for (const a of page.activities ?? []) {
      for (const t of Array.isArray(a.target) ? a.target : a.target ? [a.target] : []) {
        const id = t.issue?.id ?? (t.$type === undefined || t.$type === 'Issue' ? t.id : undefined);
        if (id) out.add(id);
      }
    }
    cursor = page.hasAfter ? page.afterCursor : undefined;
  } while (cursor);
  return [...out];
}
