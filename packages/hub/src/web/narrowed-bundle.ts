/**
 * The viewer bundle for a reader from whom part of a document is kept
 * (VAN-2012). The stored bundle holds every page whole, so this reader's
 * copy is drawn from the document as they may read it, with every view's
 * entry inside it. Few readers need one, so each is kept a while in
 * memory, by version and by what was cut.
 */
import { gunzipSync } from 'node:zlib';
import type { AppContext } from '../context.ts';
import type { DocumentRow, VersionRow } from '../documents/repo.ts';
import { renderInput } from '../worker/artifacts.ts';
import { drawDocument, poolRunner } from '../worker/draw.ts';
import { narrowFiles, narrowingKey, narrowYaml, type Narrowing } from '../access/narrow.ts';

const KEPT = 32;
const kept = new Map<string, string>();

/** The bundle as JSON text, its views' entries inside it; undefined when the narrowed document does not draw. */
export async function narrowedBundle(ctx: AppContext, document: DocumentRow, version: VersionRow, n: Narrowing): Promise<string | undefined> {
  const key = `${version.hash}|${narrowingKey(n)}`;
  const hit = kept.get(key);
  if (hit !== undefined) {
    kept.delete(key);
    kept.set(key, hit);
    return hit;
  }
  const started = Date.now();
  const { input } = await renderInput(ctx, document, version, { forReaders: true });
  const out = await drawDocument(poolRunner(ctx, { lane: 'person' }), { ...input, yaml: narrowYaml(n, input.yaml), resources: { ...input.resources, files: narrowFiles(n, input.resources.files) } });
  if (out.kind !== 'rendered') {
    ctx.log.warn('bundle.narrowed.failed', { documentId: document.id, versionId: version.id, kind: out.kind });
    return undefined;
  }
  const views = out.views.map((v) => (v.entryGz ? (JSON.parse(gunzipSync(v.entryGz).toString('utf8')) as unknown) : undefined)).filter((v) => v !== undefined);
  const { lazy: _lazy, ...shell } = JSON.parse(out.shell) as { lazy?: boolean } & Record<string, unknown>;
  const json = JSON.stringify({ ...shell, views });
  kept.set(key, json);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  ctx.log.info('bundle.narrowed', { documentId: document.id, versionId: version.id, views: views.length, pages: n.pages.size, sectionPages: n.sections.size, ms: Date.now() - started });
  return json;
}
