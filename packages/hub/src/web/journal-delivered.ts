/**
 * What the reader's jobs delivered on a journal day (VAN-5071), shown in
 * the day where it arrived and never written into it: a briefing, a goals
 * update, a restricted report. Each delivery is read from the hub's own
 * record of the run (desk/delivery.ts), and each page it made is drawn as
 * it stood when the run left it, so a briefing that rewrites one page
 * every run still reads as it was delivered. A delivery sits before the
 * first open subject the day did not hold yet when it arrived. They show
 * on their person's own journal, and to an admin viewing as them, who sees
 * that each ran and where, but never what one kept in their area.
 */
import { renderDoc } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { instantOf, wallOf } from '../day.ts';
import { deliveredBetween, deliveryMark, type Delivery, type ThingKind } from '../desk/delivery.ts';
import { readPage } from '../documents/pages.ts';
import type { VersionRow } from '../documents/repo.ts';
import { maybe } from '../db/db.ts';
import { narrowPage, shownPages } from '../access/narrow.ts';
import { readerNarrowing } from '../access/narrowing.ts';
import { dayVersion, type DayState, type DayVersion } from '../journal/store.ts';
import { pagePaths, requireDocumentAt } from '../text/things.ts';

/** One delivery as the journal shows it: folded to a line, opened in place. */
export interface JournalDelivery {
  readonly run: string;
  /** The one page it made, by its title, else the job that ran. */
  readonly title: string;
  readonly job: string;
  /** When it arrived, as the day's writes say it: the wall day and the minute of it. */
  readonly on: string;
  readonly minute: number;
  /** What it made, in plain words: "a page, 3 moves". */
  readonly words: string;
  /** Its moves and ticks the reader has neither undone nor dismissed. */
  readonly review: number;
  /** It made something in the reader's restricted area, which only they read. */
  readonly restricted: boolean;
  /** Shown to an admin viewing as its person: what it made in their area is not shown, only that it ran. */
  readonly kept: boolean;
  /** The subject it sits before; none when it came after every subject. */
  readonly before?: string;
  /** Where it opens whole. */
  readonly href: string;
  /** Its pages, drawn. */
  readonly html: string;
  /** What else it made, each one tap away. */
  readonly things: readonly { readonly kind: ThingKind; readonly title: string; readonly href: string }[];
}

/** The most runs of a day read, as the Today page reads them; the most deliveries one day shows; and the most of a page one shows before it says where the rest is. */
const READ = 200;
const SHOWN = 24;
const PAGE_CHARS = 40_000;
const DAY_MS = 86_400_000;

const isJournal = (href: string): boolean => href.includes('?tab=journal');

/** The workspace and document a delivery's page opens at. */
function documentOf(href: string): { workspace: string; document: string } | undefined {
  const m = /^\/w\/([^/?#]+)\/([^/?#]+)$/.exec(href);
  return m ? { workspace: decodeURIComponent(m[1]!), document: decodeURIComponent(m[2]!) } : undefined;
}

/** A page's headings lose their anchors, so the day's subjects stay the only anchors on it. */
const unanchored = (html: string): string => html.replace(/<(h[1-6])([^>]*)>/g, (_, tag: string, attrs: string) => `<${tag}${attrs.replace(/\s(?:id|data-anchor)="[^"]*"/g, '')}>`);

/** The pages of a document as they stood just before `until`, or as they stand. */
async function pagesAsDelivered(ctx: AppContext, p: Principal, href: string, until: Date | undefined): Promise<{ html: string; restricted: boolean } | undefined> {
  const at = documentOf(href);
  if (!at) return undefined;
  try {
    const { ws, doc, head } = await requireDocumentAt(ctx, p, at, 'viewer');
    const then = until ? await maybe<VersionRow>(ctx.db, 'select * from versions where document_id = $1 and created_at < $2 order by created_at desc limit 1', [doc.id, until]) : undefined;
    const version = then ?? head;
    const n = await readerNarrowing(ctx.db, p, doc);
    const texts = await Promise.all(shownPages(n, pagePaths(version)).map(async (path) => narrowPage(n, path, (await readPage(ctx, version, path)) ?? '') ?? ''));
    const text = texts.filter(Boolean).join('\n\n');
    const cut = text.length > PAGE_CHARS ? `${text.slice(0, PAGE_CHARS)}\n\n…` : text;
    return { html: cut ? unanchored(renderDoc(`delivery-${doc.id}`, cut).html) : '', restricted: ws.kind === 'area' };
  } catch {
    // A page taken away or moved out of the reader's reach since shows only as its link.
    return undefined;
  }
}

/** The subjects of the day as it stood at `at`: the heading texts of the version then current. */
async function subjectsAt(ctx: AppContext, ws: AccessibleWorkspace, day: string, versions: readonly DayVersion[], at: Date, cache: Map<string, Promise<Set<string>>>): Promise<Set<string>> {
  const then = versions.find((v) => v.createdAt.getTime() <= at.getTime());
  if (!then) return new Set();
  const had = cache.get(then.id);
  if (had) return had;
  const read = dayVersion(ctx, ws, day, then.id).then(({ text }) => new Set(renderDoc('then', text).headings.filter((h) => h.level === 2).map((h) => h.text)));
  cache.set(then.id, read);
  return read;
}

/** The journal job's run, and a run that only wrote the journal, are already the journal's own writing. */
function shown(d: Delivery): boolean {
  return !d.writesJournal && (d.things.some((t) => !isJournal(t.href)) || d.acts.length > 0);
}

/**
 * The reader's deliveries on `day`, oldest first, each placed among the
 * day's subjects. None for anyone but the journal's owner.
 */
export async function journalDelivered(
  ctx: AppContext,
  p: Principal,
  ws: AccessibleWorkspace,
  day: string,
  state: DayState,
  versions: readonly DayVersion[],
  subjects: readonly { readonly id: string; readonly text: string }[],
): Promise<JournalDelivery[]> {
  if (ws.kind !== 'personal' || ws.owner_user_id !== p.userId) return [];
  const start = instantOf(Date.parse(`${day}T00:00:00Z`));
  const end = instantOf(Date.parse(`${day}T00:00:00Z`) + DAY_MS);
  // The journal job runs after every turn, so its runs are left out before the day's deliveries are counted.
  const all = (await deliveredBetween(ctx, p, start, end, READ)).filter(shown).sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, SHOWN);
  const cache = new Map<string, Promise<Set<string>>>();
  const newestFirst = [...versions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  // Only a subject of the open day has a time it was written; one kept in the restricted area is placed by its neighbors.
  const open = new Set(renderDoc('now', state.text).headings.filter((h) => h.level === 2).map((h) => h.text));
  const timed = subjects.filter((s) => open.has(s.text));
  return Promise.all(
    all.map(async (d, i): Promise<JournalDelivery> => {
      const pageThings = d.things.filter((t) => (t.kind === 'page' || t.kind === 'report') && !isJournal(t.href));
      // A page the same job made again later reads as this run left it: its version from before the next run.
      const until = (href: string): Date | undefined => all.slice(i + 1).find((x) => x.things.some((t) => t.href === href))?.at;
      const [pages, held] = await Promise.all([Promise.all(pageThings.map((t) => pagesAsDelivered(ctx, p, t.href, until(t.href)))), state.text.trim() ? subjectsAt(ctx, ws, day, newestFirst, d.at, cache) : Promise.resolve(new Set<string>())]);
      const before = timed.find((s) => !held.has(s.text))?.id;
      const wall = wallOf(d.at);
      const mark = deliveryMark(d);
      const [only] = pageThings.length === 1 ? pageThings : [];
      return {
        run: d.run,
        title: only && only.kind === 'page' && !d.kept ? only.title : d.template,
        job: d.space ? `${d.template} for ${d.space}` : d.template,
        on: wall.toISOString().slice(0, 10),
        minute: wall.getUTCHours() * 60 + wall.getUTCMinutes(),
        words: d.words,
        review: d.acts.length,
        restricted: d.kept || pages.some((x) => x?.restricted) || d.things.some((t) => t.kind === 'report'),
        kept: d.kept,
        ...(before ? { before } : {}),
        href: d.kept ? '' : mark.href,
        html: d.kept ? '' : pages.map((x) => x?.html ?? '').join(''),
        things: d.kept ? [] : [...d.things.filter((t) => !pageThings.includes(t) && !isJournal(t.href)), ...d.acts.map((a) => ({ kind: 'move' as const, title: a.title, href: a.href }))],
      };
    }),
  );
}
