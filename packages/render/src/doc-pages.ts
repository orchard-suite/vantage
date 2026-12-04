/**
 * The doc views of a model as pages: each one's Markdown read from the
 * view or from its file, rendered once, and checked against the model. A
 * page whose file is missing, or that names a box, a view, a heading, or an attached file that does
 * not exist is an error, the way a relation to an unknown node is: the page
 * would point at nothing. So is a picture path that leaves the document's
 * folder: a page reads only its own document's files.
 */
import { assetRefs, citableRef, glossaryProblems, parseGlossary, type Diagnostic, type KeyLinks, type Model, type ResolvedProseView, type ResolvedView } from '@vantage/model';
import { assetHref, mimeOf, type AssetSource, type DeckResources } from './hrefs.ts';
import { renderDoc, type DocAway, type DocPage } from './doc.ts';
import { awayBox, awayHref, awayPicture, awayView, splitAway, type AwaySource } from './away.ts';
import type { ThemeName } from './theme.ts';
import { docCoverage } from './doc-coverage.ts';
import { deckFiles } from './deck/deck.ts';
import type { Json } from './picture.ts';

type DocView = Extract<ResolvedView, { kind: 'doc' }>;

/** At most this many problems are listed per page; the rest are counted. */
const LISTED = 12;

/** A doc view's or a deck's Markdown: its own text, or its file. Undefined when the file is missing. */
export function docText(view: ResolvedProseView, assets: AssetSource | undefined): string | undefined {
  if (view.text !== undefined) return view.text;
  const bytes = view.file !== undefined ? assets?.read(view.file) : undefined;
  return bytes ? new TextDecoder().decode(bytes) : undefined;
}

/** Where a file the page embeds is read: beside the document file on disk, or the attachment's own path. */
export function docFileRef(view: ResolvedProseView, path: string): string {
  return view.dir !== undefined ? `${view.dir.replace(/\/$/, '')}/${path}` : path;
}

/** A doc view's page. With `draw`, its attached pictures are drawn from `assets`, and what it names in other documents from `away`. */
export function docPage(view: DocView, assets: AssetSource | undefined, draw = false, away?: DocAway, keys?: KeyLinks): DocPage | undefined {
  const text = docText(view, assets);
  if (text === undefined) return undefined;
  return renderDoc(view.id, text, draw ? (path) => assetHref(docFileRef(view, path), assets) : undefined, away, keys);
}

/** The headings of another document's page, to check a link to one. */
function awayHeadings(away: AwaySource, document: string, id: string): readonly { id: string }[] | undefined {
  const v = awayView(away, document, id);
  return v?.kind === 'doc' ? docPage(v, away.resources(document).assets)?.headings : undefined;
}

/** What a page draws its references into the workspace's other documents from (VAN-3040). */
export function docAway(away: AwaySource, theme: ThemeName): DocAway {
  return {
    box: (document, id) => awayBox(away, document, id),
    link(document, l) {
      const model = away.model(document);
      if (!model || !awayView(away, document, l.view)) return undefined;
      if (l.kind === 'node' && l.target !== undefined && !model.nodes.has(l.target)) return undefined;
      if (l.kind === 'anchor' && l.target !== undefined && !awayHeadings(away, document, l.view)?.some((h) => h.id === l.target)) return undefined;
      return awayHref(document, l.view, l.target);
    },
    figure: (document, id) => awayPicture(away, document, id, theme)?.svg,
  };
}

/** What a doc view's bundle entry carries beside the fields every view has. */
export function docEntry(view: DocView, res: { readonly assets?: AssetSource | undefined; readonly away?: AwaySource | undefined; readonly theme?: ThemeName; readonly keys?: KeyLinks | undefined }): Json {
  const assets = res.assets;
  const page = docPage(view, assets, true, res.away ? docAway(res.away, res.theme ?? 'light') : undefined, res.keys);
  return {
    doc: { html: page?.html ?? '', headings: page?.headings ?? [], nodes: page?.nodes ?? [], figures: page?.figures ?? [], decisions: page?.decisions ?? [] },
    ...(view.beside !== undefined ? { beside: view.beside } : {}),
  };
}

/** Every doc view's page, by view id. */
export function docPages(model: Model, assets: AssetSource | undefined): Map<string, DocPage> {
  const out = new Map<string, DocPage>();
  for (const v of model.views) {
    const page = v.kind === 'doc' ? docPage(v, assets) : undefined;
    if (page) out.set(v.id, page);
  }
  return out;
}

/** The files a model reads: what {@link assetRefs} names, and the files its pages embed. A save keeps these attachments and drops the rest. */
export function documentFiles(model: Model, assets: AssetSource | undefined): string[] {
  const refs = new Set(assetRefs(model));
  for (const v of model.views) {
    if (v.kind !== 'doc') continue;
    for (const path of docPage(v, assets)?.files ?? []) refs.add(docFileRef(v, path));
  }
  for (const path of deckFiles(model, { ...(assets ? { assets } : {}) })) refs.add(path);
  // A style keeps its faces and its logo.
  const st = model.style;
  for (const path of [st?.font?.regular, st?.font?.medium, st?.font?.semibold, st?.logo?.file]) if (path !== undefined) refs.add(path);
  return [...refs].sort();
}

/** What a page names in another document that is not there; nothing when no source says what the workspace holds. */
function awayMissing(page: DocPage, away: AwaySource | undefined): string[] {
  if (!away) return [];
  const out: string[] = [];
  for (const m of page.away) {
    const model = away.model(m.document);
    if (!model) {
      out.push(`document ${m.document} (no document of this workspace has that slug)`);
      continue;
    }
    const at = `${m.document}>`;
    if (m.kind === 'box') {
      if (!model.nodes.has(m.id)) out.push(`box ${at}${m.id}`);
      continue;
    }
    const view = awayView(away, m.document, m.id);
    if (!view) out.push(`view ${at}${m.id}`);
    else if (m.kind === 'figure' && (view.kind === 'doc' || view.kind === 'deck' || view.kind === 'roadmap')) out.push(`view ${at}${m.id} as a figure`);
    else if (m.targetKind === 'node' && m.target !== undefined && !model.nodes.has(m.target)) out.push(`box ${m.target} in view ${at}${m.id}`);
    else if (m.targetKind === 'anchor' && m.target !== undefined && !awayHeadings(away, m.document, m.id)?.some((h) => h.id === m.target)) out.push(`heading ${m.target} of ${at}${m.id}`);
  }
  return out;
}

/** The picture a page walks in another document, when it is not there or is no picture; nothing when no source says what the workspace holds. */
function besideMissing(view: DocView, away: AwaySource | undefined): string[] {
  const at = view.beside !== undefined ? splitAway(view.beside) : undefined;
  if (!at || !away) return [];
  if (!away.model(at.document)) return [`document ${at.document} (no document of this workspace has that slug)`];
  const walked = awayView(away, at.document, at.ref);
  if (!walked) return [`view ${view.beside}`];
  return walked.kind === 'doc' || walked.kind === 'deck' || walked.kind === 'roadmap' || walked.kind === 'walkthrough' ? [`view ${view.beside} as the picture beside the page`] : [];
}

/** Boxes, views, headings, and files the pages point at that do not exist, here or in another document of the workspace, picture paths that leave the document, and how well the pages cover the model. */
export function docDiagnostics(model: Model, res: { readonly assets?: AssetSource | undefined; readonly away?: AwaySource | undefined }): Diagnostic[] {
  const assets = res.assets;
  const pages = docPages(model, assets);
  const kinds = new Map(model.views.map((v) => [v.id, v.kind]));
  const out: Diagnostic[] = [];
  const views = new Map(model.views.map((v) => [v.id, v]));
  if (assets) {
    for (const v of model.views) {
      if (v.kind !== 'doc' || v.text !== undefined || v.file === undefined || assets.read(v.file) !== undefined) continue;
      out.push({ severity: 'error', code: 'doc-file-missing', message: `page ${v.id} reads ${v.file}, which the document does not carry`, hint: 'Attach the page with the save (pages, path to Markdown), fix the path in `file`, or give the view its text' });
    }
  }
  for (const [id, page] of pages) {
    const found: string[] = [];
    const view = views.get(id) as DocView;
    for (const f of page.files) {
      if (!mimeOf(f)) found.push(`file ${f} (not a picture; use svg, png, jpg, gif, or webp)`);
      else if (assets?.read(docFileRef(view, f)) === undefined) found.push(`file ${f}`);
    }
    if (page.refused.length) {
      out.push({ severity: 'error', code: 'doc-file-outside', message: `page ${id} reads pictures outside its document: ${page.refused.slice(0, LISTED).join(', ')}${page.refused.length > LISTED ? ` and ${page.refused.length - LISTED} more` : ''}`, hint: 'A page embeds a web address or a file attached to its document, by a path inside the document folder (assets/screen.png); no `..`, no leading `/`' });
    }
    for (const n of page.nodes) if (!model.nodes.has(n)) found.push(`box ${n}`);
    for (const d of page.decisions) if (!citableRef(d)) found.push(`decision ${d} (cite it as PREFIX-NNNN or adr:<ULID>)`);
    for (const f of page.figures) if (!kinds.has(f) || kinds.get(f) === 'doc') found.push(`view ${f} as a figure`);
    for (const l of page.links) {
      const kind = kinds.get(l.view);
      if (kind === undefined) found.push(`view ${l.view}`);
      else if (l.kind === 'node' && l.target !== undefined && !model.nodes.has(l.target)) found.push(`box ${l.target} in view ${l.view}`);
      else if (l.kind === 'anchor' && l.target !== undefined && !pages.get(l.view)?.headings.some((h) => h.id === l.target)) found.push(`heading ${l.target} of ${l.view}`);
    }
    found.push(...awayMissing(page, res.away), ...besideMissing(view, res.away));
    if (!found.length) continue;
    const listed = found.slice(0, LISTED).join(', ') + (found.length > LISTED ? ` and ${found.length - LISTED} more` : '');
    out.push({ severity: 'error', code: 'doc-unknown-target', message: `page ${id} points at what does not exist: ${listed}`, hint: 'Name a node id, a view id, a heading anchor, or an attached file that exists, here or as document>id in another document of the workspace, or remove the reference' });
  }
  return [...out, ...glossaryDiagnostics(model, assets), ...elsewhere(model, pages), ...docCoverage(model, pages)];
}

/** A picture of the model: any view but a page, a deck, or a roadmap. */
export function isPictureView(v: ResolvedView): boolean {
  return v.kind !== 'doc' && v.kind !== 'deck' && v.kind !== 'roadmap';
}

/**
 * A page in a diagram's document that names none of its boxes and none of
 * its pictures is about something else: a document of its own, linking to
 * the diagram, reads better and keeps the diagram's document to its
 * subject (VAN-3041). A page that walks a picture (`beside`), or one the
 * document's docs contract requires, stays.
 */
function elsewhere(model: Model, pages: ReadonlyMap<string, DocPage>): Diagnostic[] {
  const pictures = new Set(model.views.filter(isPictureView).map((v) => v.id));
  if (!pictures.size) return [];
  // A page the document's docs contract requires belongs to it by that contract.
  const required = new Set(model.docs?.pages ?? []);
  const out: Diagnostic[] = [];
  for (const v of model.views) {
    const page = v.kind === 'doc' && v.beside === undefined && !required.has(v.id) ? pages.get(v.id) : undefined;
    if (!page || page.nodes.length || page.figures.some((f) => pictures.has(f)) || page.links.some((l) => pictures.has(l.view))) continue;
    out.push({ severity: 'warning', code: 'doc-elsewhere', message: `page ${v.id} names none of this document's boxes or pictures`, path: `views.${v.id}`, hint: 'A page about another subject is a document of its own; move it there and link back with [[document>box]]' });
  }
  return out;
}

/** A glossary page's terms that one word names twice, and terms that say nothing (VAN-3099). */
function glossaryDiagnostics(model: Model, assets: AssetSource | undefined): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const v of model.views) {
    if (v.kind !== 'doc' || v.glossary === undefined) continue;
    const text = docText(v, assets);
    if (text === undefined) continue;
    for (const p of glossaryProblems(parseGlossary(text))) {
      out.push({ severity: 'warning', code: p.code, message: `glossary ${v.id}, line ${p.line}: ${p.message}`, path: `views.${v.id}`, hint: p.code === 'glossary-duplicate' ? 'Give each meaning one term on the page; a word that means something else at another scope belongs in that scope\'s glossary' : 'Write what the term means under its heading, or mark it Status: not yet defined with what is known' });
    }
  }
  return out;
}
