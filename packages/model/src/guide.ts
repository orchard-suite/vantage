/**
 * A guide as a reader walks it, and what is wrong with it. The order is a
 * person's to pick and nothing here moves a page; the checks say where the
 * guide breaks its own promise: a page whose basics use a word no page
 * before it taught, on any path a reader may take.
 */
import type { DiagnosticBag } from './diagnostics.ts';
import type { ResolvedDocView } from './model.ts';
import type { GuideDefinition, GuidePart } from './schema-guide.ts';

/** A path through the guide, its parts filled in. */
export interface GuideRoute {
  readonly id: string;
  readonly name: string;
  readonly parts: readonly GuidePart[];
}

/** Every path a reader may take; a guide that names none has one, the whole guide. */
export function guideRoutes(g: GuideDefinition): GuideRoute[] {
  if (!g.paths?.length) return [{ id: 'all', name: 'The whole guide', parts: g.parts }];
  return g.paths.map((p) => ({ id: p.id, name: p.name, parts: p.parts ?? g.parts }));
}

/** The path a reader is on, else the first. */
export const guideRoute = (g: GuideDefinition, id: string | undefined): GuideRoute => {
  const all = guideRoutes(g);
  return all.find((r) => r.id === id) ?? all[0]!;
};

export const pagesOf = (r: { readonly parts: readonly GuidePart[] }): string[] => r.parts.flatMap((p) => p.pages);

/** Every page of the guide, once: the parts in order, then what only a path holds. */
export function guidePages(g: GuideDefinition): string[] {
  return [...new Set([...pagesOf(g), ...guideRoutes(g).flatMap(pagesOf)])];
}

/** A line of its own, `---`: the basics of a page stand above it, and every detail under it. */
const BASICS_END = /^---[ \t]*$/m;
/** The basics of a page, which is all of a page that draws no line. */
export const basicsOf = (markdown: string): string => markdown.split(BASICS_END, 1)[0]!;

/** A page's prose with what is not prose cut out: code, links (a linked word explains itself), and pictures. */
const proseOf = (markdown: string): string =>
  markdown
    .replace(/^(```|~~~)[\s\S]*?^\1/gm, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!?\[[^\]\n]*\]\([^)\n]*\)/g, ' ')
    .replace(/\[\[[^\]\n]*\]\]/g, ' ');

const escaped = (w: string): string => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

/** Whether a page uses a word, whole, in one or in many. */
export function usesWord(markdown: string, word: string): boolean {
  return new RegExp(`(?<![\\w-])${escaped(word)}(?:s|es)?(?![\\w-])`, 'i').test(proseOf(markdown));
}

export interface EarlyWord {
  readonly page: string;
  readonly word: string;
  readonly path: string;
  /** The page of that path that teaches it; none when the path never does. */
  readonly taughtIn?: string;
}

/** Each word the basics of a page use before any page of that path taught it. */
export function earlyWords(g: GuideDefinition, pages: ReadonlyMap<string, { readonly text: string; readonly teaches: readonly string[] }>): EarlyWord[] {
  const every = [...new Set([...pages.values()].flatMap((p) => p.teaches))];
  const out: EarlyWord[] = [];
  for (const route of guideRoutes(g)) {
    const order = pagesOf(route).filter((p) => pages.has(p));
    const taught = new Set<string>();
    for (const at of order) {
      const p = pages.get(at)!;
      for (const w of p.teaches) taught.add(w);
      for (const word of every) {
        if (taught.has(word) || !usesWord(basicsOf(p.text), word) || out.some((e) => e.page === at && e.word === word)) continue;
        const later = order.find((o) => pages.get(o)!.teaches.includes(word));
        out.push({ page: at, word, path: route.name, ...(later ? { taughtIn: later } : {}) });
      }
    }
  }
  return out;
}

/** The guide's own shape: every page it names is one of the document's, each stands once, and a feature has one page. */
export function checkGuide(g: GuideDefinition, docs: ReadonlyMap<string, ResolvedDocView>, bag: DiagnosticBag): void {
  const bad = (message: string, path: string, hint: string): void => void bag.error('guide-page', message, { path, hint });
  const placed = new Set(pagesOf(g));
  for (const route of [{ name: 'the whole guide', parts: g.parts }, ...guideRoutes(g).filter((r) => r.parts !== g.parts)]) {
    const seen = new Set<string>();
    for (const id of pagesOf(route)) {
      if (!docs.has(id)) bad(`"${route.name}" names page ${id}, and the document has no doc view ${id}`, 'guide.parts', 'Write the page as a kind: doc view, or take it off');
      else if (!placed.has(id)) bad(`the path "${route.name}" names page ${id}, and no part of the guide holds it`, 'guide.paths', 'A path is a way through the guide: put the page in one of its parts first');
      if (seen.has(id)) bad(`${id} stands twice in "${route.name}"`, 'guide.parts', 'A reader meets a page once');
      seen.add(id);
    }
  }
  const features = new Map<string, string>();
  const was = new Map<string, string>();
  for (const v of docs.values()) {
    if (!placed.has(v.id)) bad(`page ${v.id} is in no part of the guide`, `views.${v.id}`, 'Put it in one of the guide\'s parts');
    for (const f of v.features ?? []) {
      const other = features.get(f);
      if (other) bad(`feature ${f} has two pages, ${other} and ${v.id}`, `views.${v.id}.features`, 'A feature has one page');
      features.set(f, v.id);
    }
    for (const old of v.was ?? []) {
      const other = docs.has(old) ? old : was.get(old);
      if (other) bad(`page ${v.id} says it was ${old}, and ${other} answers to that name`, `views.${v.id}.was`, 'An old name leads to one page');
      was.set(old, v.id);
    }
  }
}
