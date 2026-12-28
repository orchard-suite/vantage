/**
 * The pages of every guide (VAN-5098), as the catalog holds them: each
 * with the features it explains, so a feature's own page there links the
 * page a person reads about it, and a rule can say which feature has none
 * (ORC-1011). Vantage's own guide goes from every hub, since the release
 * carries it; a program's goes from the space that holds it.
 */
import type { AppContext } from '../context.ts';
import type { DocumentRow } from '../documents/repo.ts';
import { headVersion } from '../documents/repo.ts';
import { chapterNumber, guideHref, type GuideBook } from '../guide/book.ts';
import { documentGuide } from '../guide/of.ts';
import { shippedFeatureKey, shippedFeatures, shippedGuide } from '../guide/shipped.ts';
import { featureKeysOf, lastPart, programKey } from './features.ts';
import { TEAM, kept, withIds, type Entity, type Row, type Where } from './inventory.ts';
import { PREFIX, type FeatureKinds } from './kinds.ts';

interface GuideDocument extends DocumentRow {
  readonly wslug: string;
  readonly program: string | null;
  readonly scope: string | null;
}

/** One guide's pages. `keyOf` answers a feature's key in the catalog from the id a page names it by. */
function pagesOf(w: Where, b: GuideBook, at: { readonly key: string; readonly program?: string; readonly document?: string }, fk: FeatureKinds | undefined, keyOf: (id: string) => readonly string[]): Row[] {
  return [...b.pages.values()].map((p) => {
    const chapter = chapterNumber(b, p.id);
    const entity: Entity = {
      blueprint: `${PREFIX}guide_page`,
      key: w.k('guide', at.key, p.id),
      title: p.title,
      fields: kept({ guide: b.name, program: at.program, line: p.line, chapter, url: w.at(guideHref(b, p.id)) }),
      relations: { document: at.document ?? null, ...(fk ? { features: p.features.flatMap(keyOf).map((x) => `${fk.feature}:${x}`) } : {}) },
    };
    return { ref: '', entity: withIds(entity) };
  });
}

/** Every page of every guide the organization's readers have: the release's, and each program's own. */
export async function guidePagesOf(ctx: AppContext, w: Where, fk: FeatureKinds | undefined): Promise<Row[]> {
  const own = shippedFeatures();
  const out = pagesOf(w, shippedGuide(), { key: 'help', program: own.program }, fk, (id) => [shippedFeatureKey(id)]);
  const docs = await w.db.query<GuideDocument>(`select d.*, w.slug as wslug, w.program, w.scope from documents d join workspaces w on w.id = d.workspace_id where d.org_id = $1 and d.form = 'guide' and ${TEAM} order by w.slug, d.slug`, [w.orgId]);
  for (const d of docs) {
    const head = await headVersion(w.db, d);
    const book = head ? await documentGuide(ctx, d.wslug, d, head) : undefined;
    if (!book) continue;
    const program = programKey(d);
    const keys = fk && program ? await featureKeysOf(ctx, w.orgId, program) : [];
    out.push(...pagesOf(w, book, { key: d.id, ...(program ? { program } : {}), document: w.k(d.wslug, d.slug) }, fk, (id) => keys.filter((k) => lastPart(k) === id)));
  }
  return out;
}
