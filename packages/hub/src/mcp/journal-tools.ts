/**
 * The journal tool contract on the hub (VAN-5015, VANR-163): the six tools
 * of the journal plugin, with its names, arguments, result words, and
 * refusals, against the caller's personal workspace, so every journal skill
 * runs unchanged against the hub. They are the one set of content tools
 * the hub serves beside the five verbs (an amendment to VAN-5002). Their
 * write tools' definitions are pinned (VAN-5016).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { BUDGET } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { dayOf } from '../day.ts';
import { memberWorkspaces } from '../authz.ts';
import { PERSONAL } from '../text/workspace-at.ts';
import { dayText, isDay, journalDays, journalRevision, writeDay } from '../journal/store.ts';
import { dayLink, journalWorkspace, keepsJournal } from '../journal/text.ts';
import { composed, pageText, staleText, subjectText, writeArgs, writtenText, type Edit } from '../journal/contract.ts';
import { ContractRefusal, PAGES_AT_ONCE, listPages, readContractPage, writeContractPages, type PageWrite } from '../journal/pages.ts';
import { text, type ToolResult } from './run.ts';
import { ownSpace } from '../areas/area.ts';

/** The contract's tools, listed by the hub's own door beside the core. */
export const JOURNAL_TOOLS = ['estate', 'read_journal', 'write_journal', 'list_pages', 'read_page', 'write_page'] as const;

const journalArg = z.string().optional().describe("A section journal's name. Leave out for the main journal.");
const dateArg = z.string().optional().describe('YYYY-MM-DD of the day. Defaults to today.');
const editsArg = z.array(z.object({ old: z.string().describe('A passage on the page, exactly as it reads, found once; empty adds new at the end of the page.'), new: z.string().describe('What replaces it.') })).optional().describe('Passages to replace, in order. Leave out when you pass page.');
const pathArg = z.string().describe('The page\'s path relative to the ops folder, with / between folders, ending in .md. Such as projects/alpha.md.');

/** A refusal in the contract's words: `Error: ` and why, or, for a moved page, the page as it stands. */
async function contract(run: () => Promise<string>): Promise<ToolResult> {
  try {
    return text(await run());
  } catch (err) {
    if (err instanceof ContractRefusal) return text(`Error: ${err.message}`, true);
    if (err instanceof HttpError || err instanceof Error) return text(`Error: ${err.message}`, true);
    throw err;
  }
}

/** The day a call names: today in the estate's time zone unless date names another. */
function dayArg(date: string | undefined): string {
  if (!date?.trim()) return dayOf();
  if (!isDay(date.trim())) throw new HttpError(400, 'date must be YYYY-MM-DD');
  return date.trim();
}

/** The journal a call names, with the label its words use. */
async function journalOf(ctx: AppContext, p: Principal, name: string | undefined, role: 'viewer' | 'author') {
  const n = name?.trim();
  const ws = await journalWorkspace(ctx, p, n || PERSONAL, role);
  return { ws, label: n ? `${n} section journal` : 'journal' };
}

/** Days from..to, oldest first, as many as one answer holds; the answer names the call for the rest. */
async function readRange(ctx: AppContext, p: Principal, name: string | undefined, from: string | undefined, to: string | undefined): Promise<string> {
  const lo = from?.trim() ? dayArg(from) : undefined;
  const hi = to?.trim() ? dayArg(to) : undefined;
  const { ws, label } = await journalOf(ctx, p, name, 'viewer');
  const days = (await journalDays(ctx, ws.id, { from: lo, to: hi }, 5000)).reverse();
  const span = `from ${lo ?? 'the first day'} to ${hi ?? 'the last day'}`;
  if (!days.length) return `No days of the ${label} ${span}.`;
  const out: string[] = [];
  let size = 0;
  let next: string | undefined;
  for (const d of days) {
    const page = pageText(label, d.day, (await dayText(ctx, ws, d.day)).text.trim());
    if (out.length && size + page.length > BUDGET.readChars) {
      next = d.day;
      break;
    }
    out.push(page);
    size += page.length;
  }
  const head = `The ${label} ${span}: ${days.length} ${days.length === 1 ? 'day' : 'days'} written, oldest first${next ? `; this answer holds ${out.length}` : ''}.`;
  const more = next ? `\n\nMore days follow. Read them with read_journal from ${next}${hi ? ` to ${hi}` : ''}.` : '';
  return `${head}\n\n${out.join('\n\n')}${more}`;
}

/** How many times edits are applied again to a day another writer changed while they were written. */
const EDIT_TRIES = 4;

export function registerJournalTools(server: McpServer, ctx: AppContext, p: Principal): void {
  server.registerTool(
    'read_journal',
    {
      description: 'Read one day\'s page of the journal, with its revision. With outline, only the day\'s subjects and their sizes; with subject, only that subject\'s text. Before an edit, read the outline and the one subject you change, not the whole page. With from or to, read the days written between them, oldest first, a page of days at a time.',
      inputSchema: {
        journal: journalArg,
        date: dateArg,
        from: z.string().optional().describe('YYYY-MM-DD: read the days from this one on. Leave out to read one day.'),
        to: z.string().optional().describe('YYYY-MM-DD: read the days up to this one.'),
        outline: z.boolean().optional().describe("True for the day's subjects and their sizes, not the page."),
        subject: z.string().optional().describe('One subject of the day, by its heading, without the ##.'),
      },
    },
    async (a: { journal?: string | undefined; date?: string | undefined; from?: string | undefined; to?: string | undefined; outline?: boolean | undefined; subject?: string | undefined }) =>
      contract(async () => {
        if (a.from?.trim() || a.to?.trim()) return readRange(ctx, p, a.journal, a.from, a.to);
        const day = dayArg(a.date);
        const { ws, label } = await journalOf(ctx, p, a.journal, 'viewer');
        const page = (await dayText(ctx, ws, day)).text.trim();
        if (a.outline || a.subject?.trim()) return subjectText(label, day, page, a.subject);
        return pageText(label, day, page);
      }),
  );

  server.registerTool(
    'write_journal',
    {
      description:
        'Write one day\'s page of the journal. A day is one page: the day\'s diary, written as if at the end of the day with everything known so far, and recomposed as the day goes on so it reads as one account. Pass exactly one of edits (passages to replace, each exactly as it reads on the page and found once) or page (the whole page, rewritten). Edits apply to the page as it stands when the write lands, so they need no revision; an edit whose old is empty adds its new text at the end of the page, as a new subject. Send edits to a long page: a page composed from a read the size limit cut is refused. A whole page needs the revision of the page you composed against, from read_journal or your last write: if the page changed since, nothing is written and the result gives you the page as it now stands, so compose against it and write again. When a write takes a "## " subject off the page, the result returns its text: confirm every fact in it was woven in elsewhere. Every write is a version its owner can roll back.',
      inputSchema: { journal: journalArg, date: dateArg, revision: z.string().optional().describe('The revision of the page you composed against. Needed with page; edits need none.'), page: z.string().optional().describe('The whole page, rewritten. Leave out when you pass edits.'), edits: editsArg },
    },
    async (a: { journal?: string | undefined; date?: string | undefined; revision?: string | undefined; page?: string | undefined; edits?: Edit[] | undefined }) =>
      contract(async () => {
        const checked = writeArgs(a.revision, a.page, a.edits);
        const day = dayArg(a.date);
        const { ws, label } = await journalOf(ctx, p, a.journal, 'author');
        // Edits land on the page as it stands: a write that another writer beat to the day applies them again to what it left.
        for (let tries = 1; ; tries++) {
          const now = (await dayText(ctx, ws, day)).text.trim();
          const next = composed(now, a.page, a.edits);
          const w = await writeDay(ctx, p, ws, day, `${next}\n`, { revision: checked ?? journalRevision(now), surface: p.surface, message: 'write_journal' });
          if (w.status === 'moved' && !checked && tries < EDIT_TRIES) continue;
          if (w.status === 'moved') throw new ContractRefusal(staleText(label, day, w.state.text.trim()));
          if (w.state.text.trim() !== next) throw new HttpError(500, `the ${label} for ${day} in Vantage does not match what was written`);
          return writtenText(label, day, dayLink(ctx, ws.slug, day), now, next);
        }
      }),
  );

  server.registerTool(
    'list_pages',
    {
      description:
        'List the Markdown pages of the operating record beside the journal: follow-ups, decisions, projects, people, and any other area. Each page comes with its path relative to the ops folder and its revision. Each page is a document of its own in your workspace, in the folder its path names; pages with no folder, and _system/, sit in the Ops folder. It looks through every folder under dir.',
      inputSchema: { dir: z.string().optional().describe('A folder relative to the ops folder, such as projects. Leave out for the whole ops folder.') },
    },
    async (a: { dir?: string | undefined }) => contract(() => listPages(ctx, p, a.dir)),
  );

  server.registerTool(
    'read_page',
    {
      description: 'Read one Markdown page of the operating record, with its revision. A page not written yet reads as empty, with the revision of an empty page. Read the page before your first write to it, and pass that revision to write_page.',
      inputSchema: { path: pathArg },
    },
    async (a: { path: string }) => contract(() => readContractPage(ctx, p, a.path)),
  );

  server.registerTool(
    'write_page',
    {
      description:
        'Write Markdown pages of the operating record. For one page, pass path, its revision, and exactly one of edits (passages to replace, each exactly as it reads on the page and found once; an edit with no old text adds its new text at the end of the page, as a new subject) or page (the whole page, rewritten). For many at once, such as a set of new pages that link each other, pass pages: a list of those, each with its own path and revision; they are checked against each other and saved in one write, and a page that moved writes none of them. Edits apply to the page as it stands when the write lands, so a page that changed since its revision still takes them; send edits to a long page: a page composed from a read the size limit cut is refused. Pass the revision of the page you composed against, from read_page, list_pages, or your last write. A whole page that changed since its revision is not written, and the result gives you the page as it now stands: compose against it and write again. When a write takes a "## " subject off the page, the result returns its text: confirm every fact in it was woven in elsewhere. A new page makes its own document, in the folders its path names: its slug is its path with .md dropped and / as -, and its title is its first # heading. The result names where each page is. Journal pages are written with write_journal, not here.',
      inputSchema: {
        path: pathArg.optional(),
        revision: z.string().optional().describe('The revision of the page you composed against.'),
        page: z.string().optional().describe('The whole page, rewritten. Leave out when you pass edits.'),
        edits: editsArg,
        pages: z
          .array(z.object({ path: pathArg, revision: z.string().describe('The revision of the page you composed against.'), page: z.string().optional().describe('The whole page, rewritten. Leave out when you pass edits.'), edits: editsArg }))
          .max(PAGES_AT_ONCE)
          .optional()
          .describe(`Many pages in one write, at most ${PAGES_AT_ONCE}. Leave out path, revision, page, and edits when you pass it.`),
      },
    },
    async (a: { path?: string | undefined; revision?: string | undefined; page?: string | undefined; edits?: Edit[] | undefined; pages?: PageWrite[] | undefined }) =>
      contract(() => {
        if (a.pages?.length && (a.path || a.revision || a.page || a.edits)) throw new HttpError(400, 'pass either pages or one page (path, revision, and page or edits), not both');
        return writeContractPages(ctx, p, a.pages?.length ? a.pages : [{ path: a.path ?? '', revision: a.revision, page: a.page, edits: a.edits }], p.surface);
      }),
  );

  server.registerTool(
    'estate',
    {
      description: 'Where your journal is: its Vantage link, its section journals (the team journals you may read), and the hub. Call it before writing the journal.',
      inputSchema: {},
    },
    async () =>
      contract(async () => {
        const mine = await journalWorkspace(ctx, p, PERSONAL, 'viewer');
        const teams = (await memberWorkspaces(ctx.db, p)).filter((w) => !ownSpace(w) && keepsJournal(w)).map((w) => w.slug);
        return [`Journal: ${dayLink(ctx, mine.slug)}`, ...(teams.length ? [`Section journals: ${teams.join(', ')}`] : []), `Vantage hub: ${ctx.config.PUBLIC_URL}`, 'Estate: unknown to the hub; the estate file on a machine says the rest.'].join('\n') + '\n';
      }),
  );
}
