/**
 * The pictures a deck's HTML slides lack, drawn after the render that
 * showed them live (VAN-3033). A render never waits on the renderer: a
 * reader sees each HTML slide's own page at once, and this job draws the
 * pictures in the background, behind any draw a caller waits on, then
 * draws the document again so its exports and its card carry them. A job
 * that draws nothing new (the renderer is down, or a slide will not draw)
 * draws nothing again, so a slide that fails is tried once a render.
 */
import type { AppContext } from '../context.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { readAttachments } from '../documents/assets.ts';
import { htmlSlidesFor } from '../documents/html-slides.ts';
import type { JobLog, JobRow } from './jobs.ts';
import { renderVersion, type RenderOutcome } from './artifacts.ts';

export async function runPictures(ctx: AppContext, job: JobRow, jlog: JobLog): Promise<RenderOutcome | { skipped: string }> {
  const doc = await documentById(ctx.db, String(job.payload['documentId'] ?? ''));
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!head) return { skipped: 'no document or head' };
  const files = await readAttachments(ctx, head.org_id, head.attachments);
  const kept = Object.keys(await htmlSlidesFor(ctx, head.yaml, files, 'kept')).length;
  const all = Object.keys(await htmlSlidesFor(ctx, head.yaml, files, 'live')).length;
  jlog.add('info', 'slide pictures drawn', { kept, drawn: all - kept });
  if (all === kept) return { skipped: 'no picture drawn' };
  return renderVersion(ctx, head, { replace: true, jlog, trigger: 'pictures' });
}
