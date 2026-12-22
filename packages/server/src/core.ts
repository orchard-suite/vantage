/**
 * The operations every surface shares: CLI, HTTP API, and MCP all call
 * these. Text in, diagnostics and pictures out.
 */
import { loadModelFromFile, loadModelFromText, documentJsonSchema, pictureViews, type Diagnostic, type DocumentTransform, type Model, type ResolvedDeckView, type ResolvedGoalsView, type ResolvedRoadmapView, type RoadmapLook } from '@vantage/model';
import { exploreLayouts, layoutGoals, layoutRoadmap, layoutView, RULES, type GoalTreeData, type Layout, type QualityMetrics, type RoadmapData, type ScheduleData } from '@vantage/layout';
import { contactSheet, declaredSize, deckSheet, drawDeck, drawGoals, drawRoadmap, renderSvg, renderPng, buildBundle, standaloneHtml, fontCss, FileAssetSource, FileIconSource, modelResources, resourceDiagnostics, slideFiles, type AwaySource, type DeckResources, type IconSource, type Resources, type SlideSource, type TitleBlock } from '@vantage/render';
import { drawHtmlSync, findChrome } from '@vantage/renderer';
import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { renderDrawio, renderPdf, renderPptx, renderSlidesPdf, renderVsdx, type Orientation, type PageSize } from '@vantage/export';

export type Theme = 'light' | 'dark' | 'print' | 'colorblind';
export type Format = 'svg' | 'png' | 'html' | 'json';
/** Whole-document formats: every view (or a chosen list) in one file. */
export type DocumentFormat = 'pdf' | 'drawio' | 'vsdx' | 'pptx';
export type { TitleBlock, PageSize, Orientation, Resources, DeckResources };

export interface Source {
  readonly text?: string | undefined;
  readonly file?: string | undefined;
  /** Rewrites each parsed document before it resolves, for example to lay observed values over it. */
  readonly transform?: DocumentTransform | undefined;
}

export interface ViewReport {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly group?: string;
  /** A part other views extend; skipped by whole-document renders and exports unless named. */
  readonly hidden?: boolean;
  readonly width: number;
  readonly height: number;
  readonly metrics: QualityMetrics;
}

export interface Validation {
  readonly ok: boolean;
  readonly diagnostics: readonly Diagnostic[];
  readonly views: readonly ViewReport[];
  readonly nodes: number;
  readonly relations: number;
}

let icons: IconSource | undefined;
/** The shipped icon packs. */
export function defaultIcons(): IconSource {
  icons ??= new FileIconSource();
  return icons;
}

/** Icons and pictures for a model on this machine: its own icons and files from disk, then the shipped packs; with its file, the documents beside it. */
export function resourcesFor(model: Model, file?: string): Required<Resources> & DeckResources {
  const away = file !== undefined ? diskAway(file) : undefined;
  return { ...modelResources(model, defaultIcons(), new FileAssetSource()), slides: localSlides(), ...(away ? { away } : {}) };
}

const DOCUMENT = /\.vantage\.ya?ml$/;

/**
 * On a disk, the documents beside a file are its workspace (VAN-3110):
 * `map>seam` reads `map.vantage.yaml` in the same folder, or in a
 * folder `map`, as a checkout lays them out. A folder may hold
 * only some of a workspace, so a document it lacks is left for the hub.
 */
function diskAway(file: string): AwaySource {
  const at = resolve(file);
  const self = basename(at).replace(DOCUMENT, '');
  const dir = dirname(at);
  // A checkout keeps each document in a folder of its own name, so the folder above holds the rest.
  const roots = basename(dir) === self ? [dir, dirname(dir)] : [dir];
  const pathOf = (slug: string): string | undefined => roots.flatMap((r) => [join(r, `${slug}.vantage.yaml`), join(r, slug, `${slug}.vantage.yaml`)]).find((p) => existsSync(p));
  const held = new Map<string, { model: Model; res: Required<Resources> } | undefined>();
  const get = (slug: string): { model: Model; res: Required<Resources> } | undefined => {
    if (!held.has(slug)) {
      const path = /^[a-z0-9][a-z0-9-]*$/.test(slug) ? pathOf(slug) : undefined;
      const model = path ? loadModelFromFile(path).model : undefined;
      held.set(slug, model ? { model, res: modelResources(model, defaultIcons(), new FileAssetSource()) } : undefined);
    }
    return held.get(slug);
  };
  const beside = (): string[] => {
    const names = roots.flatMap((r) => readdirSync(r, { withFileTypes: true }).flatMap((e) => (e.isFile() && DOCUMENT.test(e.name) ? [e.name.replace(DOCUMENT, '')] : e.isDirectory() && existsSync(join(r, e.name, `${e.name}.vantage.yaml`)) ? [e.name] : [])));
    return [...new Set(names)].filter((n) => n !== self).sort();
  };
  return { model: (slug) => get(slug)?.model, resources: (slug) => get(slug)?.res ?? {}, self, partial: true, readers: beside };
}

/**
 * HTML slides on a disk, drawn by the Chromium on this machine as they are
 * needed (VAN-3033). With none, an HTML slide shows as an empty frame, as
 * it does in a hub with no renderer.
 */
function localSlides(): SlideSource {
  const chrome = findChrome();
  const drawn = new Map<string, Uint8Array | undefined>();
  const disk = new FileAssetSource();
  return {
    get(path) {
      if (!chrome) return undefined;
      if (!drawn.has(path)) {
        const html = disk.read(path);
        // Paths go to the renderer from the root, so a slide's ../style/deck.css resolves as it does on the disk.
        const at = path.replace(/^\/+/, '');
        const read = (p: string): Uint8Array | undefined => disk.read(`/${p}`);
        try {
          const files = Object.fromEntries(html ? slideFiles(at, read).flatMap((p) => { const b = read(p); return b ? [[p, b] as const] : []; }) : []);
          drawn.set(path, html ? drawHtmlSync({ html: new TextDecoder().decode(html), path: at, files, width: 1920, height: 1080, scale: 2 }, chrome) : undefined);
        } catch {
          drawn.set(path, undefined);
        }
      }
      return drawn.get(path);
    },
  };
}

export function load(src: Source): { model?: Model; diagnostics: readonly Diagnostic[] } {
  if (src.file) return loadModelFromFile(src.file, src.transform);
  if (src.text !== undefined) return loadModelFromText(src.text, undefined, src.transform);
  return { diagnostics: [{ severity: 'error', code: 'no-source', message: 'provide text or file' }] };
}

export function validate(src: Source): Validation {
  const loaded = load(src);
  const diagnostics = [...loaded.diagnostics];
  const model = loaded.model;
  if (!model) return { ok: false, diagnostics, views: [], nodes: 0, relations: 0 };
  diagnostics.push(...resourceDiagnostics(model, resourcesFor(model, src.file)));
  const views: ViewReport[] = [];
  for (const view of model.views) {
    try {
      const layout = layoutView(model, view);
      views.push({ id: view.id, title: view.title, kind: view.kind, ...(view.group !== undefined ? { group: view.group } : {}), ...(view.hidden ? { hidden: true } : {}), width: layout.width, height: layout.height, metrics: layout.metrics });
    } catch (err) {
      diagnostics.push({ severity: 'error', code: 'layout-failed', message: `view ${view.id}: ${(err as Error).message}` });
    }
  }
  return { ok: !diagnostics.some((d) => d.severity === 'error'), diagnostics, views, nodes: model.nodes.size, relations: model.relations.length };
}

export interface RenderRequest extends Source {
  readonly view?: string | undefined;
  readonly format?: Format | undefined;
  readonly theme?: Theme | undefined;
  readonly scale?: number | undefined;
  /** Header band above the picture (svg and png). */
  readonly titleBlock?: TitleBlock | undefined;
  /** Leave the canvas unpainted (svg and png), for pasting over other content. */
  readonly transparent?: boolean | undefined;
  /** Inline the Inter faces so the svg looks the same everywhere. */
  readonly embedFonts?: boolean | undefined;
  /** A deck's slide by id; a deck rendered without one is a contact sheet of every slide. */
  readonly slide?: string | undefined;
  /** A roadmap view's items as a hub answers them, and the look to draw; a roadmap holds no item of its own (VAN-3036). */
  readonly roadmap?: { readonly data: RoadmapData; readonly look?: RoadmapLook | undefined; readonly schedule?: ScheduleData | undefined } | undefined;
  /** A goals view's goals as a hub answers them; a goals view holds no goal of its own (VAN-5054). */
  readonly goals?: GoalTreeData | undefined;
}

export interface RenderResult {
  readonly viewId: string;
  readonly layout: Layout;
  readonly svg: string;
  readonly png?: Uint8Array<ArrayBuffer>;
  readonly html?: string;
}

export function render(req: RenderRequest): { result?: RenderResult; diagnostics: readonly Diagnostic[] } {
  const { model, diagnostics } = load(req);
  if (!model) return { diagnostics };
  return renderModel(model, resourcesFor(model, req.file), req, diagnostics);
}

/** What a render or an export draws once its source is loaded: the options, without the text or the file. */
export type DrawOptions<R> = Omit<R, keyof Source>;

/** Draws a loaded model with the icons and pictures it was given: a file's from disk, a saved document's from its hub. */
export function renderModel(model: Model, res: DeckResources, req: DrawOptions<RenderRequest>, diagnostics: readonly Diagnostic[] = []): { result?: RenderResult; diagnostics: readonly Diagnostic[] } {
  const theme = req.theme ?? (model.theme === 'auto' ? 'light' : model.theme);
  if (req.format === 'html') {
    const bundle = buildBundle(model, { theme, ...res, diagnostics });
    const first = model.views.find((v) => !v.hidden) ?? model.views[0];
    if (!first) return { diagnostics: [...diagnostics, { severity: 'error', code: 'no-views', message: 'the document has no views' }] };
    const layout = layoutView(model, first);
    return { result: { viewId: first.id, layout, svg: '', html: standaloneHtml(bundle) }, diagnostics };
  }
  const view = req.view ? model.views.find((v) => v.id === req.view) : (model.views.find((v) => !v.hidden) ?? model.views[0]);
  if (!view) {
    return { diagnostics: [...diagnostics, { severity: 'error', code: 'unknown-view', message: `no view ${req.view ?? ''}; views: ${model.views.map((v) => v.id).join(', ')}` }] };
  }
  if (view.kind === 'deck') return renderDeckView(model, view, res, theme, req, diagnostics);
  if (view.kind === 'roadmap') return renderRoadmapView(model, view, theme, req, diagnostics);
  if (view.kind === 'goals') return renderGoalsView(model, view, theme, req, diagnostics);
  const layout = layoutView(model, view);
  const svg = renderSvg(layout, {
    theme,
    ...res,
    ...(req.titleBlock ? { titleBlock: req.titleBlock } : {}),
    ...(req.transparent ? { background: false } : {}),
    ...(req.embedFonts ? { fontCss: fontCss() } : {}),
  });
  const png = req.format === 'png' ? renderPng(svg, { scale: req.scale ?? 2 }).bytes : undefined;
  return { result: { viewId: view.id, layout, svg, ...(png ? { png } : {}) }, diagnostics };
}

export interface ExportRequest extends Source {
  readonly format: DocumentFormat;
  /** View ids to include, in order; defaults to every view. */
  readonly views?: readonly string[] | undefined;
  readonly theme?: Theme | undefined;
  /** Title block on every page; the subtitle defaults to the view title. `true` fills it from the document. */
  readonly titleBlock?: TitleBlock | true | undefined;
  readonly page?: PageSize | undefined;
  readonly orientation?: Orientation | undefined;
}

export interface ExportResult {
  readonly format: DocumentFormat;
  readonly viewIds: readonly string[];
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly contentType: string;
  readonly extension: string;
}

const DOCUMENT_TYPES: Record<DocumentFormat, { contentType: string; extension: string }> = {
  pdf: { contentType: 'application/pdf', extension: 'pdf' },
  drawio: { contentType: 'application/xml', extension: 'drawio' },
  vsdx: { contentType: 'application/vnd.ms-visio.drawing', extension: 'vsdx' },
  pptx: { contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extension: 'pptx' },
};

async function exportDeck(model: Model, res: DeckResources, req: DrawOptions<ExportRequest>, deck: ResolvedDeckView | undefined, diagnostics: readonly Diagnostic[]): Promise<{ result?: ExportResult; diagnostics: readonly Diagnostic[] }> {
  if (!deck) return { diagnostics: [...diagnostics, { severity: 'error', code: 'unknown-view', message: `${req.format} exports a deck, and the document has none; views: ${model.views.map((v) => v.id).join(', ')}` }] };
  if (req.format !== 'pptx' && req.format !== 'pdf') return { diagnostics: [...diagnostics, { severity: 'error', code: 'unknown-view', message: `a deck exports as pptx or pdf, not ${req.format}` }] };
  const theme = req.theme ?? (model.theme === 'dark' ? 'dark' : 'light');
  let bytes: Uint8Array<ArrayBuffer>;
  if (req.format === 'pptx') bytes = renderPptx(model, deck, { ...res, theme });
  else {
    const drawn = drawDeck(model, deck, { ...res, theme });
    if (!drawn) return { diagnostics: [...diagnostics, { severity: 'error', code: 'deck-file-missing', message: `deck ${deck.id} reads ${deck.file ?? 'its text'}, which the document does not carry` }] };
    bytes = await renderSlidesPdf(drawn.slides.map((s) => s.svg.replace('<style>', `<style>${drawn.style?.fontCss ?? ''}`)), { title: deck.title, style: drawn.style });
  }
  return { diagnostics, result: { format: req.format, viewIds: [deck.id], bytes, ...DOCUMENT_TYPES[req.format] } };
}

/** A deck as one slide, or as a contact sheet of every slide, each captioned with its number and id. */
function renderDeckView(model: Model, view: ResolvedDeckView, res: DeckResources, theme: Theme, req: DrawOptions<RenderRequest>, diagnostics: readonly Diagnostic[]): { result?: RenderResult; diagnostics: readonly Diagnostic[] } {
  // One slide asked for is the only one laid out.
  const deck = drawDeck(model, view, { ...res, theme }, { only: req.slide });
  if (!deck) return { diagnostics: [...diagnostics, { severity: 'error', code: 'deck-file-missing', message: `deck ${view.id} reads ${view.file ?? 'its text'}, which the document does not carry` }] };
  // The brand face travels with the picture once; the house face only when asked.
  const fonts = (req.embedFonts ? fontCss() : '') + (deck.style?.fontCss ?? '');
  let svg: string;
  let picture: Uint8Array | undefined;
  if (req.slide !== undefined) {
    const one = deck.slides[0];
    if (!one) return { diagnostics: [...diagnostics, { severity: 'error', code: 'unknown-slide', message: `deck ${view.id} has no slide ${req.slide}; slides: ${deck.parsed.slides.map((s) => s.id).join(', ')}` }] };
    svg = fonts ? one.svg.replace('<style>', `<style>${fonts}`) : one.svg;
    // A drawn slide's picture is the slide already, at the size its look asked for: answered as it is, never drawn a second time.
    picture = one.picture;
  } else {
    // A sheet that becomes a PNG is made of small pictures, so the pass that draws it never holds every slide's full picture.
    const cell = (slide: string): string => (req.format === 'png' ? smallSlide(fonts ? slide.replace('<style>', `<style>${fonts}`) : slide, req.scale ?? 1, deck.style?.fontBytes ?? []) : slide);
    svg = deckSheet(deck.slides.map((s, i) => ({ svg: cell(s.svg), caption: `${i + 1}  ${s.id}${s.frame.problems.length ? '  (does not fit)' : ''}` })), deck.theme, fonts).svg;
  }
  // A deck's notes are what does not fit, slide by slide, so an agent reads what to cut beside the picture.
  const empty = layoutView(model, view);
  const notes = deck.slides.flatMap((s) => s.frame.problems.map((p) => `slide ${s.id} (${s.layout}): ${p.message}`));
  const size = /width="([\d.]+)" height="([\d.]+)"/.exec(svg);
  const layout = { ...empty, width: Number(size?.[1] ?? 1), height: Number(size?.[2] ?? 1), metrics: { ...empty.metrics, notes } };
  const png = req.format !== 'png' ? undefined : picture && !req.transparent ? new Uint8Array(picture) : renderPng(svg, { scale: req.scale ?? 1, fonts: deck.style?.fontBytes ?? [] }).bytes;
  return { result: { viewId: view.id, layout, svg, ...(png ? { png } : {}) }, diagnostics };
}

/**
 * A slide as the small picture a contact sheet shows of it, drawn alone. A drawn slide carries a picture four
 * times a screen, and a sheet that nests every slide whole makes one pass decode them all at once: a long deck
 * then takes more memory than a hub's process has. Drawn one at a time, only one full picture is held.
 */
function smallSlide(svg: string, scale: number, fonts: readonly Uint8Array[]): string {
  const { width, height } = declaredSize(svg) ?? { width: RULES.slide.width, height: RULES.slide.height };
  const png = renderPng(svg, { width: Math.ceil(RULES.slide.sheetW * scale), fonts }).bytes;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image width="${width}" height="${height}" href="data:image/png;base64,${Buffer.from(png).toString('base64')}"/></svg>`;
}

/** The title block for a document, from the request or the document's own metadata. */
export function documentTitleBlock(model: Model, tb: TitleBlock | true | undefined): TitleBlock | undefined {
  if (!tb) return undefined;
  if (tb !== true) return tb;
  return {
    title: model.title,
    ...(model.author ? { author: model.author } : {}),
    ...(model.updated ? { updated: model.updated } : {}),
    published: new Date().toISOString().slice(0, 10),
  };
}

/** Renders a whole document (or the listed views) to one multi-page file. */
export async function exportDocument(req: ExportRequest): Promise<{ result?: ExportResult; diagnostics: readonly Diagnostic[] }> {
  const { model, diagnostics } = load(req);
  if (!model) return { diagnostics };
  return exportModel(model, resourcesFor(model, req.file), req, diagnostics);
}

/** Exports a loaded model with the icons and pictures it was given. */
export async function exportModel(model: Model, res: DeckResources, req: DrawOptions<ExportRequest>, diagnostics: readonly Diagnostic[] = []): Promise<{ result?: ExportResult; diagnostics: readonly Diagnostic[] }> {
  // A deck leaves as PowerPoint or as a PDF of its slides (VAN-5009): the deck named, or the first one.
  const decks = model.views.filter((v): v is ResolvedDeckView => v.kind === 'deck');
  const named = req.views?.length ? decks.find((d) => req.views!.includes(d.id)) : undefined;
  if (req.format === 'pptx' || named) return exportDeck(model, res, req, named ?? decks[0], diagnostics);
  const pictures = pictureViews(model.views);
  const wanted = req.views?.length ? req.views.filter((id) => !model.views.some((v) => v.id === id && v.kind === 'doc')) : pictures.filter((v) => !v.hidden).map((v) => v.id);
  const missing = wanted.filter((id) => !model.views.some((v) => v.id === id));
  if (missing.length) return { diagnostics: [...diagnostics, { severity: 'error', code: 'unknown-view', message: `no view ${missing.join(', ')}; views: ${model.views.map((v) => v.id).join(', ')}` }] };
  if (wanted.length === 0) return { diagnostics: [...diagnostics, { severity: 'error', code: 'no-views', message: 'the document has no views' }] };
  const theme = req.theme ?? (model.theme === 'dark' ? 'dark' : 'light');
  const layouts = wanted.map((id) => layoutView(model, model.views.find((v) => v.id === id)!));
  const block = documentTitleBlock(model, req.titleBlock);
  let bytes: Uint8Array<ArrayBuffer>;
  if (req.format === 'pdf') {
    const pages = layouts.map((layout) => ({ layout, ...(block ? { titleBlock: { ...block, subtitle: block.subtitle ?? layout.title } } : {}) }));
    bytes = await renderPdf(pages, { theme, ...res, title: model.title, ...(model.author ? { author: model.author } : {}), ...(req.page ? { page: req.page } : {}), ...(req.orientation ? { orientation: req.orientation } : {}) });
  } else if (req.format === 'drawio') {
    bytes = new Uint8Array(Buffer.from(renderDrawio(layouts, { theme, ...res }), 'utf8')) as Uint8Array<ArrayBuffer>;
  } else {
    bytes = renderVsdx(layouts, { theme, title: model.title, ...(model.author ? { author: model.author } : {}) });
  }
  return { diagnostics, result: { format: req.format, viewIds: wanted, bytes, ...DOCUMENT_TYPES[req.format] } };
}

export function schema(): Record<string, unknown> {
  return documentJsonSchema();
}

export function searchIcons(query: string, pack?: string, limit = 60): string[] {
  const q = query.toLowerCase().split(/\s+/).filter(Boolean);
  return defaultIcons()
    .list(pack)
    .filter((id) => q.every((t) => id.toLowerCase().includes(t)))
    .slice(0, limit);
}

export interface ExploreRequest extends Source {
  readonly view?: string | undefined;
  readonly theme?: Theme | undefined;
  readonly limit?: number | undefined;
  readonly scale?: number | undefined;
}

export interface ExploreCandidate {
  readonly name: string;
  readonly score: number;
  readonly width: number;
  readonly height: number;
  readonly notes: readonly string[];
  /** YAML the author pastes into the view to get this candidate. */
  readonly yaml: string;
}

export interface ExploreResult {
  readonly viewId: string;
  readonly candidates: readonly ExploreCandidate[];
  readonly svg: string;
  readonly png: Uint8Array<ArrayBuffer>;
}

/** Lays a relation view out several ways and returns one picture with every candidate captioned, plus the hints behind each. */
export function explore(req: ExploreRequest): { result?: ExploreResult; diagnostics: readonly Diagnostic[] } {
  const { model, diagnostics } = load(req);
  if (!model) return { diagnostics };
  return exploreModel(model, resourcesFor(model, req.file), req, diagnostics);
}

/** Explores a loaded model with the icons and pictures it was given. */
export function exploreModel(model: Model, res: Resources, req: DrawOptions<ExploreRequest>, diagnostics: readonly Diagnostic[] = []): { result?: ExploreResult; diagnostics: readonly Diagnostic[] } {
  const view = req.view ? model.views.find((v) => v.id === req.view) : model.views.find((v) => v.kind === 'relation' && !v.hidden);
  if (!view || view.kind !== 'relation') {
    return { diagnostics: [...diagnostics, { severity: 'error', code: 'unknown-view', message: `explore needs a relation view; views: ${model.views.filter((v) => v.kind === 'relation').map((v) => v.id).join(', ')}` }] };
  }
  const theme = req.theme ?? (model.theme === 'auto' ? 'light' : model.theme);
  const candidates = exploreLayouts(model, view, req.limit ?? 4);
  const items = candidates.map((c, i) => ({
    svg: renderSvg(c.layout, { theme, ...res }),
    width: c.layout.width,
    height: c.layout.height,
    caption: `${String.fromCharCode(65 + i)}. ${c.name}  (score ${c.score})`,
  }));
  const svg = contactSheet(items, { theme });
  const png = renderPng(svg, { scale: req.scale ?? 1 }).bytes;
  return {
    diagnostics,
    result: {
      viewId: view.id,
      svg,
      png,
      candidates: candidates.map((c) => ({ name: c.name, score: c.score, width: c.layout.width, height: c.layout.height, notes: c.layout.metrics.notes, yaml: hintsYaml(c.hints) })),
    },
  };
}

function hintsYaml(h: { arrange?: readonly Record<string, unknown>[]; collapse?: readonly string[]; direction?: string }): string {
  const lines: string[] = [];
  if (h.direction) lines.push(`direction: ${h.direction}`);
  if (h.collapse?.length) lines.push(`collapse: [${h.collapse.join(', ')}]`);
  if (h.arrange?.length) {
    lines.push('arrange:');
    for (const a of h.arrange) lines.push(`  - { ${Object.entries(a).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ')} }`);
  }
  return lines.length ? lines.join('\n') : '(no hints: the view as written)';
}

/** A goal tree drawn from the goals it is given. */
function renderGoalsView(model: Model, view: ResolvedGoalsView, theme: Theme, req: DrawOptions<RenderRequest>, diagnostics: readonly Diagnostic[]): { result?: RenderResult; diagnostics: readonly Diagnostic[] } {
  if (!req.goals) return { diagnostics: [...diagnostics, { severity: 'error', code: 'goals-items', message: `goals view ${view.id} draws goals from a hub; pass them as a file with --items`, hint: 'A hub draws a goals view live in the viewer and in its exports' }] };
  const placed = layoutGoals(req.goals);
  const svg = drawGoals(placed, theme, { background: !req.transparent });
  const png = req.format === 'png' ? renderPng(svg, { scale: req.scale ?? 2 }).bytes : undefined;
  const layout = { ...layoutView(model, view), width: placed.width, height: placed.height };
  return { result: { viewId: view.id, layout, svg, ...(png ? { png } : {}) }, diagnostics };
}

/** A roadmap drawn from the items it is given, in the look asked for or the view's own. */
function renderRoadmapView(model: Model, view: ResolvedRoadmapView, theme: Theme, req: DrawOptions<RenderRequest>, diagnostics: readonly Diagnostic[]): { result?: RenderResult; diagnostics: readonly Diagnostic[] } {
  if (!req.roadmap) return { diagnostics: [...diagnostics, { severity: 'error', code: 'roadmap-items', message: `roadmap ${view.id} draws ${view.of}'s items from a hub; pass them as a file with --items`, hint: 'A hub draws a roadmap live in the viewer and in its exports' }] };
  const placed = layoutRoadmap(req.roadmap.data, { look: req.roadmap.look ?? view.look, schedule: req.roadmap.schedule });
  const svg = drawRoadmap(placed, theme, { background: !req.transparent });
  const png = req.format === 'png' ? renderPng(svg, { scale: req.scale ?? 2 }).bytes : undefined;
  const layout = { ...layoutView(model, view), width: placed.width, height: placed.height };
  return { result: { viewId: view.id, layout, svg, ...(png ? { png } : {}) }, diagnostics };
}
