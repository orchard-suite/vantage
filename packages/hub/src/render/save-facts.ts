/**
 * What a save takes from its document's model, read on a render thread in
 * the same pass as the check. The check has just parsed the text there, so
 * the save parses it once, and never on the event loop that answers
 * requests.
 */
import { boardMarks, boxNames, codeTies, evidenceLines, parseGlossary, type Document, type GlossaryScope, type GlossaryTerm, type Model, type SupportLine } from '@vantage/model';
import { docPages, docText, documentFiles, MapAssetSource, parseDeck, splitAway, type AssetSource } from '@vantage/render';
import { documentCites, type Cite } from '../decisions/citations.ts';
import { loadedBindDetail, loadedSources, loadStored, searchText, type BindDetail, type ImportMap } from '../documents/model.ts';
import { documentForm, documentParts, type DocumentForm } from '../documents/form.ts';
import { wordsInViews, type ViewWords } from './view-words.ts';
import { sitesIn } from '../sites/named.ts';
import { boxHash, claimHash, markHash, pageHash, type Part } from '../identity/things.ts';
import { pageNames, type PlaceNames } from '../identity/names-in.ts';
import type { PageFacts } from '../pages/kept.ts';
import { estateFactsOf, type EstateFacts } from '../estate/facts.ts';
import { asideOf, type AsideFacts } from '../pages/aside-model.ts';

export interface SaveFacts {
  readonly title: string | undefined;
  /** The search text that follows the document's name, which the save knows and puts in front. */
  readonly searchAfterName: string;
  /** The files the document names; null when it does not parse, and every file is kept. */
  readonly files: readonly string[] | null;
  /** The sources it draws from, by slug. */
  readonly binds: readonly string[];
  /** What it reads of those sources, so a run redraws it only when that moved. */
  readonly bindDetail: BindDetail;
  readonly cites: readonly Cite[];
  /** The document as written, when it defines a kind: registering the kind reads its views. */
  readonly kindDocument?: Document;
  readonly diagnostics: number;
  /** What its pages and decks name in other documents of the workspace (VAN-3040). */
  readonly away: readonly AwayLink[];
  /** The links its pages write as the path of a page file, by the page's view and file. */
  readonly paths: readonly PageLink[];
  /** The sites its text and its pages link to (VANW-7790). */
  readonly sites: readonly string[];
  /** What other documents may name in it: boxes, views, and `view#heading` for each page's headings. */
  readonly holds: readonly string[];
  /** What it holds, which decides where its workspace shows it (VAN-3041). */
  readonly form: DocumentForm;
  /** How much: picture views, pages, or slides. */
  readonly parts: number | undefined;
  /** What its boxes, sections, and claims rest on, for the index of every line (VAN-3221). */
  readonly grounds: readonly DocumentGround[];
  /** Its views, boxes, claims, pages, and the pages' sections, each a thing with an id of its own (VAN-3045). */
  readonly things: readonly Part[];
  /** Its glossary pages and their terms (VAN-3099). */
  readonly glossaries: readonly GlossaryFacts[];
  /** What each of its pages names, for the link index (VANW-267). */
  readonly names: readonly PlaceNames[];
  /** Whether it is archived, replaced, or for agents (VAN-3046). */
  readonly aside: AsideFacts;
  /** What its pages embed and rest on, which says when they go out of date (VAN-3047); absent when it holds no page. */
  readonly page?: PageFacts;
  /** What it says of the estate: its repository and its boxes, for what they lack (VAN-0004). */
  readonly estate?: EstateFacts;
  /** The words of the views that hold comments on parts of them, so the comments follow the save (VAN-3048). */
  readonly words: ViewWords;
}

/** What one part of a document rests on: a support line, or code at a commit. */
export interface DocumentGround {
  /** The box, the view, or `view#heading`; `claims.<id>` for a claim. */
  readonly place: string;
  /** What the part is called, or what the claim says. */
  readonly about: string;
  readonly line: SupportLine | { readonly repository: string | null; readonly files: readonly string[]; readonly commit: string };
}

/** Every line a document holds, in the order it is written. */
export function groundsOf(model: Model, document: Document | undefined): DocumentGround[] {
  const views = new Map(model.views.map((v) => [v.id, v.title]));
  const named = (to: string): string => model.nodes.get(to)?.name ?? views.get(to) ?? views.get(to.split('#')[0]!) ?? to;
  const repository = document?.docs?.repository ?? null;
  return [
    ...codeTies(document?.evidence).map((t) => ({ place: t.to, about: named(t.to), line: { repository, files: t.files, commit: t.commit } })),
    ...evidenceLines(document?.evidence).map((e) => ({ place: e.to, about: named(e.to), line: e.line })),
    ...model.claims.flatMap((c) => c.rests_on.map((line) => ({ place: `claims.${c.id}`, about: c.says, line }))),
  ];
}

/** One glossary page of a document: its doc view, its file, where its terms belong, and the terms. */
export interface GlossaryFacts {
  readonly view: string;
  /** The page's file; absent for a page written in the YAML. */
  readonly file?: string;
  readonly mode: GlossaryScope;
  readonly terms: readonly GlossaryTerm[];
}

/** Each doc view that says it is a glossary, with its page read as terms. */
function glossariesOf(model: Model, assets: AssetSource): GlossaryFacts[] {
  const out: GlossaryFacts[] = [];
  for (const v of model.views) {
    if (v.kind !== 'doc' || v.glossary === undefined) continue;
    const text = docText(v, assets);
    if (text === undefined) continue;
    out.push({ view: v.id, ...(v.file !== undefined ? { file: v.file } : {}), mode: v.glossary === true ? 'owner' : v.glossary, terms: parseGlossary(text) });
  }
  return out;
}

/** One reference into another document, as the link index keeps it. */
export interface AwayLink {
  readonly view: string;
  readonly document: string;
  readonly kind: 'box' | 'link' | 'figure' | 'beside';
  /** A box id; a view id, `view/box`, or `view#heading`; an embedded view id; the view a page is read beside. */
  readonly ref: string;
}

/** Every reference its pages and decks make into other documents. */
function awayLinks(model: Model, assets: AssetSource): AwayLink[] {
  const out: AwayLink[] = [];
  for (const [view, page] of docPages(model, assets)) {
    for (const m of page.away) out.push({ view, document: m.document, kind: m.kind, ref: m.target === undefined ? m.id : `${m.id}${m.targetKind === 'anchor' ? '#' : '/'}${m.target}` });
  }
  for (const v of model.views) {
    // The picture a page walks, in another document (VAN-3110): that document's readers find the page as the picture's Story.
    const walked = v.kind === 'doc' && v.beside !== undefined ? splitAway(v.beside) : undefined;
    if (walked) out.push({ view: v.id, document: walked.document, kind: 'beside', ref: walked.ref });
    if (v.kind !== 'deck') continue;
    const text = docText(v, assets);
    if (text === undefined) continue;
    const parsed = parseDeck(text, () => undefined);
    for (const [kind, ids] of [['box', parsed.nodes], ['figure', parsed.figures]] as const) {
      for (const id of new Set(ids)) {
        const at = splitAway(id);
        if (at) out.push({ view: v.id, document: at.document, kind, ref: at.ref });
      }
    }
  }
  return out;
}

/** A link a page writes as the path of a page file. */
export interface PageLink {
  readonly view: string;
  /** The page's own file; empty for a page written in the YAML. */
  readonly file: string;
  readonly path: string;
}

/** Every link its pages write as the path of a page file, each path once a page. */
export function pageLinks(model: Model, assets: AssetSource): PageLink[] {
  const files = new Map(model.views.map((v) => [v.id, v.kind === 'doc' && v.text === undefined ? (v.file ?? '') : '']));
  return [...docPages(model, assets)].flatMap(([view, page]) => [...new Set(page.paths.map((p) => p.path))].map((path) => ({ view, file: files.get(view) ?? '', path })));
}

/** What another document may name here: every box, every view, and each page's headings as `view#heading`. */
function holdings(model: Model, assets: AssetSource): string[] {
  const out = [...boxNames(model).keys(), ...model.views.map((v) => v.id)];
  for (const [view, page] of docPages(model, assets)) for (const h of page.headings) out.push(`${view}#${h.id}`);
  return out;
}

/** What each page of a document names. */
export const namesOf = (model: Model, assets: AssetSource): PlaceNames[] => [...docPages(model, assets)].map(([view, page]) => pageNames(view, page));

/** What a document's pages and whiteboards embed, and the evidence its pages rest on; undefined when it holds neither. */
export function pageFactsOf(model: Model, document: Document | undefined, assets: AssetSource): PageFacts | undefined {
  const embeds: { view: string; address: string }[] = [];
  const pages = docPages(model, assets);
  for (const v of model.views) if (v.kind === 'board') for (const m of v.marks) if (m.embed !== undefined) embeds.push({ view: v.id, address: m.embed });
  if (!pages.size && !model.views.some((v) => v.kind === 'board')) return undefined;
  for (const [view, page] of pages) {
    for (const address of page.embeds) embeds.push({ view, address });
  }
  const repository = document?.docs?.repository;
  return { embeds, ...(repository !== undefined ? { repository } : {}), ties: codeTies(document?.evidence) };
}

/** The parts a version holds: every view, box, and claim, each page file, each page's headings, and each deck's slides. */
export function partsOf(model: Model, assets: AssetSource): Part[] {
  const out: Part[] = [...[...model.nodes.values()].map((n): Part => ({ kind: 'box', name: n.id, hash: boxHash(n) })), ...model.claims.map((c): Part => ({ kind: 'claim', name: `claims.${c.id}`, hash: claimHash(c.says) })), ...boardMarks(model).map((m): Part => ({ kind: 'box', name: m.id, hash: markHash(m) }))];
  const files = new Map<string, string>();
  for (const v of model.views) {
    // A slide sits in its deck's view as a heading sits in its page, so an embed of one finds it after a rename.
    const deck = v.kind === 'deck' ? docText(v, assets) : undefined;
    if (deck !== undefined) for (const s of parseDeck(deck, () => undefined).slides) out.push({ kind: 'section', name: s.id, in: { view: v.id } });
    const file = v.kind === 'doc' && v.text === undefined ? v.file : undefined;
    if (file !== undefined) files.set(v.id, file);
    const text = v.kind === 'doc' ? docText(v, assets) : undefined;
    out.push({ kind: 'view', name: v.id, path: file, title: v.title, hash: text === undefined ? undefined : pageHash(text) });
  }
  for (const file of new Set(files.values())) out.push({ kind: 'page', name: file });
  for (const [view, page] of docPages(model, assets)) {
    const file = files.get(view);
    for (const h of page.headings) out.push({ kind: 'section', name: h.id, in: file !== undefined ? { page: file } : { view } });
  }
  return out;
}

/** `commented` names the views whose words the save's comments are looked for in. */
export function saveFacts(yaml: string, imports: ImportMap, files: Readonly<Record<string, Uint8Array>>, commented: readonly string[] = []): SaveFacts {
  const loaded = loadStored(yaml, imports);
  const model = loaded.model;
  const assets = new MapAssetSource({ ...files });
  const form = documentForm(model, loaded.document);
  const page = model ? pageFactsOf(model, loaded.document, assets) : undefined;
  const estate = model ? estateFactsOf(model, loaded.document, assets, form) : undefined;
  const pages = Object.fromEntries(Object.entries(files).filter(([path]) => /\.md$/i.test(path)));
  return {
    title: model?.title,
    searchAfterName: searchText(model, ''),
    files: model ? documentFiles(model, assets) : null,
    binds: loadedSources(loaded),
    bindDetail: loadedBindDetail(loaded),
    cites: documentCites(model, pages),
    ...(loaded.document?.kind ? { kindDocument: loaded.document } : {}),
    diagnostics: loaded.diagnostics.length,
    away: model ? awayLinks(model, assets) : [],
    paths: model ? pageLinks(model, assets) : [],
    sites: sitesIn([yaml, ...Object.values(pages).map((p) => new TextDecoder().decode(p))].join('\n')),
    holds: model ? holdings(model, assets) : [],
    form,
    parts: documentParts(model, form, assets),
    grounds: model ? groundsOf(model, loaded.document) : [],
    things: model ? partsOf(model, assets) : [],
    aside: asideOf(loaded.document),
    glossaries: model ? glossariesOf(model, assets) : [],
    names: model ? namesOf(model, assets) : [],
    ...(page ? { page } : {}),
    ...(estate ? { estate } : {}),
    words: model && commented.length ? wordsInViews(model, assets, commented) : {},
  };
}
