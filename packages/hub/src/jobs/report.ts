/**
 * A fenced job's run report (VAN-2026, GRF-5014): the runtime keeps none
 * of a fenced run's words, and hands them here when the run ends. The hub
 * keeps them as the run's page in its person's restricted area, in a
 * folder named for the job, and the Desk links the run to it. Only the
 * run's own person, calling with the run's headers, hands one in, and
 * only for a run this hub fired from a fenced install. A run keeps one
 * report: a second hand-in answers the first.
 */
import { z } from 'zod';
import { slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { badRequest, conflict, forbidden } from '../http.ts';
import { requireWorkspace } from '../authz.ts';
import { areaOf } from '../areas/area.ts';
import { clockOf } from '../day.ts';
import { whoOf } from '../decisions/write.ts';
import { folderIn } from '../documents/folders.ts';
import { write } from '../text/change.ts';
import { OWN } from './fence.ts';
import { installById } from './install.ts';

const line = z.string().trim().min(1).max(1000);

export const ReportSchema = z
  .object({
    summary: z.string().trim().max(4000).default(''),
    left: z.array(line).max(50).default([]),
    review: z.array(line).max(50).default([]),
    /** Text files the run left, each kept as a page beside the report. */
    files: z.array(z.object({ name: z.string().trim().min(1).max(120), text: z.string().max(200_000) }).strict()).max(10).default([]),
  })
  .strict();

export type ReportInput = z.output<typeof ReportSchema>;

/** Where a run's report is kept: its page in the area, and the pages of the files beside it. */
export interface Kept {
  readonly url: string;
  readonly files: readonly string[];
}

interface Fire {
  readonly install_id: string;
  readonly template: string;
  readonly person: string | null;
  readonly at: Date;
  readonly report: string | null;
}

const PAGE = 'pages/page.md';

/** Keeps a fenced run's report in its person's restricted area, or answers the one it already keeps. */
export async function keepReport(ctx: AppContext, p: Principal, run: string, input: ReportInput): Promise<Kept> {
  if (p.run !== run || p.background?.kind !== 'routine') throw forbidden(`a run's report is handed in by its own run: call with ${run} as the run and the install it belongs to as the run's kind`);
  const fire = await maybe<Fire>(ctx.db, 'select f.install_id, i.template, f.person, f.at, f.report from job_fires f join job_installs i on i.id = f.install_id where f.org_id = $1 and f.run = $2', [p.orgId, run]);
  if (!fire || fire.install_id !== p.background.ref) throw forbidden(`${run} is not a run this hub fired for that install`);
  if (fire.person !== p.userId) throw forbidden(`${run} works for another person; only its own person's call hands in its report`);
  if ((await installById(ctx.db, p.orgId, fire.install_id))?.fence !== OWN) throw badRequest(`${fire.template} is not fenced: its runs' reports are not kept in an area`);
  const area = await areaOf(ctx.db, p.orgId, p.userId);
  if (!area || area.disabled_at) throw conflict('its person has no restricted area to keep the report in');
  const ws = await requireWorkspace(ctx.db, p, area.slug, 'author');
  const base = `${ctx.config.PUBLIC_URL}/w/${encodeURIComponent(ws.slug)}/`;
  if (fire.report) return { url: base + encodeURIComponent(fire.report), files: [] };

  const slug = `${slugOf(fire.template) || 'job'}-run-${clockOf(fire.at).slice(0, 16).replace(/[^0-9]/g, '')}`.slice(0, 56);
  const files = input.files.map((f) => ({ name: f.name, slug: `${slug}-${slugOf(f.name.replace(/\.[^.]+$/, '')) || 'file'}`.slice(0, 64), text: /\.md$/i.test(f.name) ? f.text : fenced(f.text) }));
  const title = `${fire.template} run, ${clockOf(fire.at)}`;
  const writes = [
    ...pageDocument(ws.slug, slug, title, reportText(input, files.map((f) => f.name))),
    ...files.flatMap((f) => pageDocument(ws.slug, f.slug, `${f.name}, from the ${title}`, f.text)),
  ];
  const saved = await write(ctx, p, writes, undefined, { surface: 'api', message: `the report of ${fire.template} run ${run}` });
  const failed = saved.find((r) => r.status === 'conflict' || r.status === 'refused');
  if (failed) throw conflict(`the report was not kept: ${failed.message}`);
  const actor = { orgId: p.orgId, who: whoOf(p), surface: 'api' as const };
  await ctx.db.transaction(async (tx) => {
    const folder = await folderIn(tx, ctx.log, actor, ws.id, null, `${fire.template} runs`);
    await tx.query('update documents set folder_id = $3 where workspace_id = $1 and slug = any($2::text[])', [ws.id, [slug, ...files.map((f) => f.slug)], folder]);
    await tx.query('update job_fires set report = $3 where org_id = $1 and run = $2', [p.orgId, run, slug]);
  });
  ctx.log.info('job.report', { run, template: fire.template, files: files.length, review: input.review.length, left: input.left.length });
  return { url: base + encodeURIComponent(slug), files: files.map((f) => base + encodeURIComponent(f.slug)) };
}

/** Text that is not Markdown, in a code fence longer than any run of backticks inside it. */
function fenced(text: string): string {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return `${fence}\n${text}\n${fence}`;
}

/** The writes that make one page document: its YAML, which names it, and its page. */
function pageDocument(workspace: string, slug: string, title: string, text: string): { address: string; text: string }[] {
  const name = JSON.stringify(title);
  return [
    { address: `${workspace}/${slug}`, text: `title: ${name}\nviews:\n  - { id: page, kind: doc, title: ${name}, file: ${PAGE} }\n` },
    { address: `${workspace}/${slug}/${PAGE}`, text: `${text.trim()}\n` },
  ];
}

/** The report's page. The document's title heads it, so the page does not repeat it. */
function reportText(r: ReportInput, files: readonly string[]): string {
  const list = (head: string, lines: readonly string[]): string => (lines.length ? `\n## ${head}\n\n${lines.map((l) => `- ${l}`).join('\n')}\n` : '');
  const kept = files.length ? `\n## Files it left\n\nEach is a page in this folder: ${files.join(', ')}.\n` : '';
  return `${r.summary || 'The run said nothing of what it did.'}\n${list('For you to review', r.review)}${list('Left undone', r.left)}${kept}`;
}
