/**
 * Draws and checks a document the hub holds, named by its address, with
 * its imports, its pictures, and its workspace's icons, so an agent never
 * sends back text the hub already has.
 */
import type { SavedDocuments, SavedDrawing } from '@vantage/mcp';
import { formatDiagnostic } from '@vantage/model';
import type { SavedDrawInput } from '../render/saved-draw-task.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { checkDocument, describeFinding } from '../documents/check.ts';
import { resourceInputs } from '../documents/assets.ts';
import { badRequest } from '../http.ts';
import { DOCUMENTS_PART, parseAddress } from '../text/address.ts';
import { checkWorkspace } from '../text/check-workspace.ts';
import { requireDocumentAt } from '../text/things.ts';
import { freshnessDays, observedForDocument } from '../worker/artifacts.ts';
import { liveFor } from '../publishing/producer.ts';
import { refusalText, text } from './run.ts';

export function savedDocuments(ctx: AppContext, p: Principal): SavedDocuments {
  const at = async (address: string) => {
    const a = parseAddress(address);
    if (a.kind !== 'document') throw badRequest(`${address} is not a document; a document's address is workspace/document`);
    return requireDocumentAt(ctx, p, a, 'viewer');
  };
  const guarded = async <T>(run: () => Promise<T>): Promise<T | ReturnType<typeof text>> => {
    try {
      return await run();
    } catch (err) {
      return text(refusalText(err), true);
    }
  };
  const draw = async (address: string, what: SavedDrawInput['draw'], signal: AbortSignal | undefined): Promise<SavedDrawing> => {
    const started = performance.now();
    const ms: Record<string, number> = {};
    const lap = (name: string): void => void (ms[name] = Math.round(performance.now() - started - Object.values(ms).reduce((a, b) => a + b, 0)));
    try {
      const { doc, head } = await at(address);
      lap('read');
      // `deck#slide` draws one slide, so only that slide's picture is drawn now, ahead of any drawn in the background,
      // at the slide's own size unless the look asks for twice it: the size a reader sees it at, and a quarter of the export's pixels.
      const [view, slide] = 'view' in what ? (what.view.view ?? '').split('#') : [];
      const one = view && slide ? { view, slide } : undefined;
      const scale = one && 'view' in what && (what.view.scale ?? 0) < 2 ? 1 : 2;
      // What the sources hold and what this reader may see are read while the pictures are drawn.
      const reading = (async () => {
        const observed = await observedForDocument(ctx, doc, head);
        const thresholdDays = await freshnessDays(ctx, doc.workspace_id);
        // A roadmap or a goals view draws what this reader may see, as an export does (VAN-3036, VAN-5054).
        const live = 'view' in what ? await liveFor(ctx, head.yaml, p, () => undefined, doc.id) : {};
        return { observed, thresholdDays, live };
      })();
      reading.catch(() => undefined);
      const gathered: Record<string, number> = {};
      const resources = await resourceInputs(ctx, { orgId: doc.org_id, workspaceId: doc.workspace_id, attachments: head.attachments, yaml: head.yaml, read: 'live', slide: one, scale, signal, waiting: true, laps: gathered });
      lap('resources');
      const { observed, thresholdDays, live } = await reading;
      lap('observed');
      const ahead = ctx.render.stats();
      const out = await ctx.render.run('savedDraw', { yaml: head.yaml, imports: head.imports, resources, observed: observed.model, thresholdDays, live, draw: what });
      lap('draw');
      // Where a look's time goes, so a slow one says which part was slow.
      ctx.log.info('render.saved', { documentId: doc.id, view: 'view' in what ? what.view.view : undefined, ms: Math.round(performance.now() - started), parts: ms, gathered, pool: { running: ahead.running, queued: ahead.queued }, bytes: out.drawn?.bytes.byteLength });
      return out.drawn ? { drawn: out.drawn } : { refused: text(out.diagnostics.map(formatDiagnostic).join('\n') || `${address} drew nothing`, true) };
    } catch (err) {
      return { refused: text(refusalText(err), true) };
    }
  };
  return {
    validate: (address) =>
      guarded(async () => {
        const named = parseAddress(address);
        if (named.kind === 'workspace') {
          const from = named.part === undefined ? 1 : DOCUMENTS_PART.exec(named.part)?.[1];
          if (from === undefined) throw badRequest(`${address}: name a space, or space#documents:<n> to check on from the nth document`);
          const all = await checkWorkspace(ctx, p, named.workspace, Number(from));
          return text(all.text, all.failed);
        }
        const { ws, doc, head } = await at(address);
        const out = await checkDocument(ctx, { orgId: p.orgId, workspaceId: ws.id, attachments: head.attachments, self: doc.slug }, { yaml: head.yaml, imports: head.imports, scores: true });
        const lines = [
          ...out.errors.map((f) => `error ${describeFinding(f)}`),
          ...out.warnings.map((f) => `warning ${describeFinding(f)}`),
          ...out.notes.map((f) => `note ${describeFinding(f)}`),
          ...out.views.flatMap((v) => [`${v.id}: ${v.score === undefined ? v.kind : `score ${v.score}`}`, ...(v.notes ?? []).map((n) => `  - ${n}`)]),
          out.errors.length ? 'errors found; fix them' : `ok: ${ws.slug}/${doc.slug} version ${head.id}, ${out.views.length} views`,
        ];
        return text(lines.join('\n'), out.errors.length > 0);
      }),
    drawView: (address, view, signal) => draw(address, { view }, signal),
    drawExplore: (address, explore, signal) => draw(address, { explore }, signal),
    drawDocument: (address, document, signal) => draw(address, { document }, signal),
  };
}
