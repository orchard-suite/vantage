/**
 * How a team publishes, worked out from the pages in its space (VAN-5097):
 * a sample of what stands there now, and what people on the team changed
 * in pages an agent wrote. It reads only what the person who asked can
 * open, and never anyone's mail.
 */
import { readerOf, type AccessibleWorkspace } from '../authz.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Attachment } from '../documents/assets.ts';
import { readPage } from '../documents/pages.ts';
import { listDocuments, versionsById, type DocumentRow, type VersionRow } from '../documents/repo.ts';
import type { ReadAsk } from '../sprout/desk-read.ts';
import { askVoice, FIRST_DRAFT, learnedOf, TEAM_SYSTEM } from './ask.ts';
import { isBlankTeam, KINDS, sectionText, withSection, type PageKind, type TeamVoice } from './model.ts';
import { count } from './sorting.ts';
import { addVersion, liveVoice, type Owner } from './store.ts';
import type { Found } from './study.ts';
import type { Told } from './study-person.ts';
import { CannotRead } from './study-person.ts';
import { refusedBefore, suggest, type Suggested } from './suggestions.ts';

const PAGES_MOST = 40;
const EDITS_MOST = 30;
const PAGE_SHOWN = 3000;
const SEEN_LEAST = 2;
const MARKDOWN = /\.(?:md|markdown)$/i;

interface Read {
  readonly doc: DocumentRow;
  readonly text: string;
  readonly by?: string | undefined;
}

/** What kind of page it is, when its name or its folder says. */
const kindOf = (d: DocumentRow, path: string): PageKind | undefined => {
  const at = `${d.slug}/${path}`.toLowerCase();
  return /\b(?:news|announce|release)/.test(at) ? 'news' : /\b(?:blog|post|article|stor(?:y|ies))/.test(at) ? 'blog' : /\b(?:doc|guide|runbook|how|handbook|reference|readme)/.test(at) ? 'docs' : undefined;
};

/** Each document's longest pages, one from each before a second from any, so one big document is not the whole sample. */
async function pagesOf(ctx: AppContext, docs: readonly DocumentRow[], heads: ReadonlyMap<string, VersionRow>): Promise<(Read & { path: string })[]> {
  const turns: { doc: DocumentRow; head: VersionRow; page: Attachment; turn: number }[] = docs.flatMap((doc) => {
    const head = doc.head_version_id ? heads.get(doc.head_version_id) : undefined;
    return head ? head.attachments.filter((a) => MARKDOWN.test(a.path) && !/(?:^|\/)_/.test(a.path)).sort((a, b) => b.size - a.size).map((page, turn) => ({ doc, head, page, turn })) : [];
  });
  const picked = turns.sort((a, b) => a.turn - b.turn || b.doc.updated_at.getTime() - a.doc.updated_at.getTime()).slice(0, PAGES_MOST);
  const read = await Promise.all(picked.map(async ({ doc, head, page }) => ({ doc, path: page.path, text: (await readPage(ctx, head, page.path)) ?? '' })));
  return read.filter((p) => count(p.text) >= 60);
}

/** The lines a person took out of a page an agent wrote, and the ones they put in. */
function edited(was: string, now: string): string {
  const [a, b] = [was, now].map((t) => t.split('\n').map((l) => l.trim()).filter(Boolean)) as [string[], string[]];
  const [had, has] = [new Set(a), new Set(b)];
  return [...a.filter((l) => !has.has(l)).slice(0, 12).map((l) => `- ${l.slice(0, 300)}`), ...b.filter((l) => !had.has(l)).slice(0, 12).map((l) => `+ ${l.slice(0, 300)}`)].join('\n');
}

async function editsOf(ctx: AppContext, docs: readonly DocumentRow[]): Promise<Read[]> {
  const rows = await ctx.db.query<{ id: string; parent_id: string }>(
    `select v.id, v.parent_id from versions v join versions w on w.id = v.parent_id
      where v.document_id = any($1::text[]) and v.surface = 'browser' and w.surface = 'mcp' and v.author_user_id is not null order by v.created_at desc limit $2`,
    [docs.map((d) => d.id), EDITS_MOST],
  );
  const versions = await versionsById(ctx.db, rows.flatMap((r) => [r.id, r.parent_id]));
  const out = await Promise.all(
    rows.map(async (r): Promise<Read[]> => {
      const [now, was] = [versions.get(r.id), versions.get(r.parent_id)];
      const doc = docs.find((d) => d.id === now?.document_id);
      if (!now || !was || !doc) return [];
      const changed = now.attachments.filter((a) => MARKDOWN.test(a.path) && was.attachments.some((b) => b.path === a.path && b.hash !== a.hash)).slice(0, 3);
      const text = (await Promise.all(changed.map(async (a) => edited((await readPage(ctx, was, a.path)) ?? '', (await readPage(ctx, now, a.path)) ?? '')))).filter(Boolean).join('\n');
      return text ? [{ doc, text, by: now.author_user_id ?? undefined }] : [];
    }),
  );
  return out.flat();
}

/** Studies what a team published, and leaves what it found with its owners. */
export async function studyTeam(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, ask: ReadAsk, told: Told): Promise<Found> {
  const o: Owner = { kind: 'space', ws };
  const v = (await liveVoice(ctx.db, p.orgId, o)).voice as TeamVoice;
  await told('Reading the pages this team published');
  const docs = (await listDocuments(ctx.db, ws.id, readerOf(p))).filter((d) => d.head_version_id);
  const [pages, edits] = await Promise.all([versionsById(ctx.db, docs.map((d) => d.head_version_id!)).then((heads) => pagesOf(ctx, docs, heads)), editsOf(ctx, docs)]);
  if (pages.length < SEEN_LEAST) throw new CannotRead('This space has too few pages to learn from yet.');
  await told('Working out how the team sounds');
  const sent = new Map<string, Read>([...pages.map((x, i) => [`p${i + 1}`, x] as const), ...edits.map((x, i) => [`e${i + 1}`, x] as const)]);
  const sections = ['sound', 'never', ...KINDS.map((k) => `kind:${k}`)];
  const refused = await refusedBefore(ctx.db, p.orgId, o);
  const prompt = [
    ...sections.map((s) => `<section id="${s}">\n${sectionText(v, s)}\n</section>`),
    refused.length ? `<refused>\n${JSON.stringify(refused)}\n</refused>` : '',
    ...pages.map((x, i) => { const k = kindOf(x.doc, x.path); return `<page id="p${i + 1}"${k ? ` kind="${k}"` : ''}>\n${x.text.slice(0, PAGE_SHOWN)}\n</page>`; }),
    ...edits.map((x, i) => `<edits id="e${i + 1}">\n${x.text}\n</edits>`),
    isBlankTeam(v) ? FIRST_DRAFT : '',
  ].filter(Boolean).join('\n\n');
  const learned = learnedOf(await askVoice(ctx, ask, p, TEAM_SYSTEM, prompt), v, sections, new Set(sent.keys()), SEEN_LEAST);
  if (isBlankTeam(v) && !learned.changes.length) throw new CannotRead('These pages do not sound alike enough yet to draft a voice from. Write a line or two of your own, then try again.');
  const found = { mail: 0, chat: 0, groups: [], pages: pages.length, edits: edits.length };
  if (isBlankTeam(v) && learned.changes.length) {
    const draft = learned.changes.reduce<TeamVoice>((x, c) => (c.before ? x : (withSection(x, c.section, [sectionText(x, c.section), `- ${c.after.replace(/^- /, '')}`].filter(Boolean).join('\n')) as TeamVoice)), v);
    const kept = await ctx.db.transaction(async (tx) => {
      const live = await liveVoice(tx, p.orgId, o);
      if (!isBlankTeam(live.voice as TeamVoice)) return false;
      await addVersion(tx, p.orgId, o, draft, p.userId, 'draft', live.version);
      return true;
    });
    if (kept) return { ...found, asks: 0, draft: true };
  }
  const line = (ids: readonly string[]): string => {
    const own = ids.flatMap((id) => (id.startsWith('e') ? [sent.get(id)!] : []));
    const people = new Set(own.map((e) => e.by)).size;
    return people > 1 ? `${people} people on the team made this same edit to ${own.length} drafts.` : own.length > 1 ? `Someone on the team made this edit to ${own.length} drafts.` : `Seen in ${ids.length} of the ${sent.size} pages it read.`;
  };
  const base = ctx.config.PUBLIC_URL;
  const list = learned.changes.map((c): Suggested => ({ kind: 'change', section: c.section, body: { title: c.title, before: c.before, after: c.before ? c.after : `- ${c.after.replace(/^- /, '')}` }, evidence: { line: line(c.seen), seen: [...new Set(c.seen.map((id) => sent.get(id)!.doc))].slice(0, 3).map((d) => ({ label: d.name.slice(0, 80), url: `${base}/w/${encodeURIComponent(ws.slug)}/${encodeURIComponent(d.slug)}` })) } }));
  return { ...found, asks: await suggest(ctx.db, p.orgId, o, 'study', list) };
}
