/**
 * The doc views of a model as pages: each one's Markdown read from the
 * view or from its file, rendered once, and checked against the model. A
 * page whose file is missing, or that names a box, a view, a heading, or an attached file that does
 * not exist is an error, the way a relation to an unknown node is: the page
 * would point at nothing. So is a picture path that leaves the document's
 * folder: a page reads only its own document's files.
 */
import { assetRefs, citableRef, earlyWords, isLiveView, elsewhereDocument, framesOf, glossaryProblems, isPractice, parseGlossary, practiceOf, quizOf, withoutQuiz, type Diagnostic, type KeyLinks, type Model, type ResolvedProseView, type ResolvedView } from '@vantage/model';
import { assetHref, isFilm, mimeOf, stillOf, type AssetSource, type DeckResources } from './hrefs.ts';
import { PROMPT_MAX_CHARS, type DocPrompt } from './doc-prompt.ts';
import { anchorSlug, renderDoc, type DocAway, type DocPage } from './doc.ts';
import { awayBox, awayHref, awayPicture, awayView, splitAway, type AwaySource } from './away.ts';
import type { ThemeName } from './theme.ts';
import { docCoverage } from './doc-coverage.ts';
import { templateDiagnostics, type TemplateSource } from './doc-template.ts';
import { readerPages } from './doc-readers.ts';
import { deckFiles } from './deck/deck.ts';
import type { Json } from './picture.ts';

type DocView = Extract<ResolvedView, { kind: 'doc' }>;

/** At most this many problems are listed per page; the rest are counted. */
const LISTED = 12;

/** A doc view's or a deck's Markdown: its own text, or its file. Undefined when the file is missing. */
export function docText(view: ResolvedProseView, assets: AssetSource | undefined): string | undefined {
  const text = rawText(view, assets);
  return text === undefined ? undefined : withoutQuiz(text);
}

/** A page's Markdown as its author wrote it, its questions and their answers with it. */
export function rawText(view: ResolvedProseView, assets: AssetSource | undefined): string | undefined {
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

/** What a page draws its references into the workspace's other documents from (VAN-3040); `file` is the page's own, which its links to page files start from. */
export function docAway(away: AwaySource, theme: ThemeName, file = ''): DocAway {
  return {
    page({ path, heading }) {
      const to = away.page?.(file, path);
      if (!to) return to;
      // A heading the page does not have opens the page at its top.
      const headings = heading === undefined ? undefined : awayHeadings(away, to.document, to.view);
      const target = headings && [heading!, anchorSlug(heading!)].find((h) => headings.some((x) => x.id === h));
      return to.document === away.self ? { view: to.view, ...(target !== undefined ? { target, kind: 'anchor' as const } : {}) } : awayHref(to.document, to.view, target);
    },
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
  const page = docPage(view, assets, true, res.away ? docAway(res.away, res.theme ?? 'light', view.file) : undefined, res.keys);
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
    for (const path of docPage(v, assets)?.files ?? []) {
      refs.add(docFileRef(v, path));
      if (isFilm(path)) refs.add(docFileRef(v, stillOf(path)));
      const practice = isPractice(path) ? practiceOf(assets?.read(docFileRef(v, path))) : undefined;
      if (practice) for (const f of framesOf(docFileRef(v, path), practice)) refs.add(f);
    }
  }
  for (const path of deckFiles(model, { ...(assets ? { assets } : {}) })) refs.add(path);
  // A style keeps its faces, its logos, and its cover picture.
  const st = model.style;
  for (const path of [st?.font?.regular, st?.font?.medium, st?.font?.semibold, st?.logo?.file, st?.logo?.dark, st?.logo?.mark, st?.logo?.markDark, st?.components?.cover?.picture?.file]) if (path !== undefined) refs.add(path);
  return [...refs].sort();
}

/** What a page names in another document that is not there; nothing when no source says what the workspace holds. */
function awayMissing(page: DocPage, away: AwaySource | undefined): string[] {
  if (!away) return [];
  const out: string[] = [];
  for (const m of page.away) {
    // A page links a view of another workspace, and draws and names only its own workspace's (VANW-910).
    if (elsewhereDocument(m.document) && m.kind !== 'link') {
      out.push(`${m.kind} ${m.document}>${m.id} (a page only links a view of another space: [words](view:${m.document}>view))`);
      continue;
    }
    const model = away.model(m.document);
    if (!model) {
      if (!away.partial) out.push(elsewhereDocument(m.document) ? `document ${m.document} (no document you can open has that address)` : `document ${m.document} (no document of this space has that slug)`);
      continue;
    }
    const at = `${m.document}>`;
    if (m.kind === 'box') {
      if (!model.nodes.has(m.id)) out.push(`box ${at}${m.id}`);
      continue;
    }
    const view = awayView(away, m.document, m.id);
    if (!view) out.push(`view ${at}${m.id}`);
    else if (m.kind === 'figure' && (view.kind === 'doc' || view.kind === 'deck' || isLiveView(view.kind))) out.push(`view ${at}${m.id} as a figure`);
    else if (m.targetKind === 'node' && m.target !== undefined && !model.nodes.has(m.target)) out.push(`box ${m.target} in view ${at}${m.id}`);
    else if (m.targetKind === 'anchor' && m.target !== undefined && !awayHeadings(away, m.document, m.id)?.some((h) => h.id === m.target)) out.push(`heading ${m.target} of ${at}${m.id}`);
  }
  return out;
}

/** The picture a page walks in another document, when it is not there or is no picture; nothing when no source says what the workspace holds. */
function besideMissing(view: DocView, away: AwaySource | undefined): string[] {
  const at = view.beside !== undefined ? splitAway(view.beside) : undefined;
  if (at && elsewhereDocument(at.document)) return [`view ${view.beside} as the picture beside the page (the picture is of this space's own)`];
  if (!at || !away) return [];
  if (!away.model(at.document)) return away.partial ? [] : [`document ${at.document} (no document of this space has that slug)`];
  const walked = awayView(away, at.document, at.ref);
  if (!walked) return [`view ${view.beside}`];
  return walked.kind === 'doc' || walked.kind === 'deck' || isLiveView(walked.kind) || walked.kind === 'walkthrough' ? [`view ${view.beside} as the picture beside the page`] : [];
}

/** Prompts a reader could not read whole before they send them, or could not send at all. */
function promptProblems(id: string, prompts: readonly DocPrompt[]): Diagnostic[] {
  const named = (list: readonly DocPrompt[]): string => list.slice(0, LISTED).map((p) => p.title ?? (p.words.slice(0, 40).trim() || 'one with no words')).join(', ') + (list.length > LISTED ? `, and ${list.length - LISTED} more` : '');
  const hidden = prompts.filter((p) => p.hidden);
  const size = prompts.filter((p) => !p.words || p.words.length > PROMPT_MAX_CHARS);
  return [
    ...(hidden.length ? [{ severity: 'error' as const, code: 'doc-prompt-hidden', message: `page ${id} holds a prompt with characters a reader cannot see: ${named(hidden)}`, path: `views.${id}`, hint: 'Type the prompt again without them: a reader sends exactly what they read' }] : []),
    ...(size.length ? [{ severity: 'error' as const, code: 'doc-prompt-size', message: `page ${id} holds a prompt that is empty or over ${PROMPT_MAX_CHARS} characters: ${named(size)}`, path: `views.${id}`, hint: 'Write what Sprout is asked, and leave the detail on the page for it to read' }] : []),
  ];
}

/** Boxes, views, headings, and files the pages point at that do not exist, here or in another document of the workspace, picture paths that leave the document, and how well the pages cover the model. */
export function docDiagnostics(model: Model, res: { readonly assets?: AssetSource | undefined; readonly away?: AwaySource | undefined; readonly templates?: TemplateSource | undefined }): Diagnostic[] {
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
    const unmade: string[] = [];
    const view = views.get(id) as DocView;
    for (const f of page.files) {
      if (!mimeOf(f) && !isFilm(f) && !isPractice(f)) found.push(`file ${f} (not a picture, a film, or a practice; use svg, png, jpg, gif, webp, mp4, or practices/<name>.json)`);
      // A guide's films, pictures, and practices are made after its words, from the walks beside them, and a page stands without one until then.
      else if (assets?.read(docFileRef(view, f)) === undefined) (model.guide && (isFilm(f) || f.startsWith('pictures/')) ? unmade : found).push(`file ${f}`);
    }
    if (unmade.length) out.push({ severity: 'info', code: 'guide-film-unmade', message: `page ${id} shows a film, a picture, or a practice that is not made yet: ${unmade.join(', ')}`, path: `views.${id}`, hint: 'The page is read without it. Make it with vantage film' });
    if (page.refused.length) {
      out.push({ severity: 'error', code: 'doc-file-outside', message: `page ${id} reads pictures outside its document: ${page.refused.slice(0, LISTED).join(', ')}${page.refused.length > LISTED ? ` and ${page.refused.length - LISTED} more` : ''}`, hint: 'A page embeds a web address or a file attached to its document, by a path inside the document folder (assets/screen.png); no `..`, no leading `/`' });
    }
    out.push(...promptProblems(id, page.prompts));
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
    // A folder of pages may arrive a few at a time, so a page not there yet warns, and the link opens it once it is.
    const nowhere = [...new Set(page.paths.map((p) => p.path))].filter((path) => res.away?.page?.(view.file ?? '', path) === null);
    if (nowhere.length) out.push({ severity: 'warning', code: 'doc-unknown-page', message: `page ${view.file ?? id} links to ${nowhere.slice(0, LISTED).join(', ')}${nowhere.length > LISTED ? ` and ${nowhere.length - LISTED} more` : ''}, and no page is there`, path: `views.${id}`, targets: nowhere, hint: 'Write the page at that path, and the link opens it; or fix the path' });
    if (!found.length) continue;
    const listed = found.slice(0, LISTED).join(', ') + (found.length > LISTED ? ` and ${found.length - LISTED} more` : '');
    out.push({ severity: 'error', code: 'doc-unknown-target', message: `page ${id} points at what does not exist: ${listed}`, path: `views.${id}`, targets: found, hint: 'Name a node id, a view id, a heading anchor, or an attached file that exists, here or as document>id in another document of the space, or remove the reference' });
  }
  // The contract's pages in other documents (VAN-3110): each asked for by name is there, and the checks read them.
  const away = res.away;
  (model.docs?.pages ?? []).forEach((id, i) => {
    const at = splitAway(id);
    if (!at || !away || (!elsewhereDocument(at.document) && awayView(away, at.document, at.ref)?.kind === 'doc')) return;
    out.push({ severity: 'error', code: 'docs-page-missing', message: `the contract asks for page ${id}, and ${away.model(at.document) ? `document ${at.document} has no doc view ${at.ref}` : `no document of this space has the slug ${at.document}`}`, path: `docs.pages[${i}]`, hint: 'Write the page in that document as a kind: doc view, or take it out of docs.pages' });
  });
  const readers = readerPages(model, away, (theirs, document) => docPages(theirs, away?.resources(document).assets));
  return [...out, ...glossaryDiagnostics(model, assets), ...guideWords(model, assets), ...quizFaults(model, assets), ...(model.guide ? [] : elsewhere(model)), ...templateDiagnostics(model, pages, res.templates), ...docCoverage(model, pages, readers)];
}

/** A picture of the model: any view but a page, a deck, or a roadmap. */
export function isPictureView(v: ResolvedView): boolean {
  return v.kind !== 'doc' && v.kind !== 'deck' && !isLiveView(v.kind);
}

/**
 * A document holds one form (VAN-3110): a diagram holds its model and its
 * pictures, and a page is a document of its own that names the diagram's
 * boxes and walks its pictures from there. A page in a diagram's document
 * is the old shape, and the check names the move. So is a document that
 * holds more than one page or deck: each is a document of its own, and
 * folders group them.
 */
function elsewhere(model: Model): Diagnostic[] {
  const held = model.views.filter((v) => v.kind === 'doc' || v.kind === 'deck');
  if (!model.views.some(isPictureView)) {
    if (held.length < 2 || held.length !== model.views.length || model.nodes.size) return [];
    return [{ severity: 'warning', code: 'doc-many', message: `the document holds ${held.length} pages and decks (${held.slice(0, 5).map((v) => v.id).join(', ')}${held.length > 5 ? ', and more' : ''}), and a page is a document of its own`, path: 'views', hint: 'Give each page a document of its own, and group them in a folder; a link between them is view:document>page' }];
  }
  return model.views
    .filter((v) => v.kind === 'doc')
    .map((v) => ({ severity: 'warning' as const, code: 'doc-elsewhere', message: `page ${v.id} sits in a diagram's document, and a document holds one form`, path: `views.${v.id}`, hint: 'Move the page to a document of its own: name this document\'s boxes as [[document>box]] and keep a picture beside it with beside: document>view' }));
}

/** A page of a guide whose basics use a word no page before it taught, on any path a reader may take. */
function guideWords(model: Model, assets: AssetSource | undefined): Diagnostic[] {
  if (!model.guide) return [];
  const pages = new Map(model.views.flatMap((v) => (v.kind === 'doc' ? [[v.id, { text: `${v.line ?? ''}\n\n${docText(v, assets) ?? ''}`, teaches: v.teaches ?? [] }] as const] : [])));
  return earlyWords(model.guide, pages).map((e) => ({
    severity: 'error',
    code: 'guide-early-word',
    message: `page ${e.page} uses "${e.word}" in its basics before the reader of "${e.path}" was taught it${e.taughtIn ? `; ${e.taughtIn} teaches it later` : ', and no page of that path teaches it'}`,
    path: `views.${e.page}`,
    hint: 'Say it in words the reader knows by then, link the words to the page that explains them, or teach the word earlier',
  }));
}

/** The questions of a guide's pages that cannot be read, or that explain a word the page does not teach (VAN-5102). */
function quizFaults(model: Model, assets: AssetSource | undefined): Diagnostic[] {
  return model.views.flatMap((v): Diagnostic[] => {
    if (v.kind !== 'doc') return [];
    const text = rawText(v, assets) ?? '';
    if (!text.includes('```quiz')) return [];
    const { words, faults } = quizOf(text);
    const told = [...faults, ...(model.guide ? words.filter((w) => !v.teaches?.includes(w.word)).map((w) => `it says what "${w.word}" means, and the page does not teach that word`) : ['only a page of a guide asks questions'])];
    return told.map((message) => ({ severity: 'error', code: 'guide-quiz', message: `the questions of page ${v.id}: ${message}`, path: `views.${v.id}`, hint: 'Each entry has ask, right, wrong (two to four), and why; or word and means, for a word in the page\'s teaches' }));
  });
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
