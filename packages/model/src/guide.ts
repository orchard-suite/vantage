/**
 * A guide's book as a reader walks it, and what is wrong with it. The
 * order is a person's to pick and nothing here moves a chapter; the checks
 * say where the book breaks its own promise: a chapter that uses a word no
 * chapter before it taught, on any path a reader may take.
 */
import type { DiagnosticBag } from './diagnostics.ts';
import type { ResolvedDocView } from './model.ts';
import type { GuideDefinition, GuidePart } from './schema-guide.ts';

/** A path through the book, its parts filled in. */
export interface GuideRoute {
  readonly id: string;
  readonly name: string;
  readonly parts: readonly GuidePart[];
}

/** Every path a reader may take; a guide that names none has one, the whole book. */
export function guideRoutes(g: GuideDefinition): GuideRoute[] {
  if (!g.paths?.length) return [{ id: 'all', name: 'The whole book', parts: g.parts }];
  return g.paths.map((p) => ({ id: p.id, name: p.name, parts: p.parts ?? g.parts }));
}

/** The path a reader is on, else the first. */
export const guideRoute = (g: GuideDefinition, id: string | undefined): GuideRoute => {
  const all = guideRoutes(g);
  return all.find((r) => r.id === id) ?? all[0]!;
};

export const chaptersOf = (r: { readonly parts: readonly GuidePart[] }): string[] => r.parts.flatMap((p) => p.chapters);

/** Every chapter of the book, once: the parts in order, then what only a path holds. */
export function bookChapters(g: GuideDefinition): string[] {
  return [...new Set([...chaptersOf(g), ...guideRoutes(g).flatMap(chaptersOf)])];
}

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
  readonly chapter: string;
  readonly word: string;
  readonly path: string;
  /** The chapter of that path that teaches it; none when the path never does. */
  readonly taughtIn?: string;
}

/** Each word a chapter uses before any chapter of that path taught it. */
export function earlyWords(g: GuideDefinition, chapters: ReadonlyMap<string, { readonly text: string; readonly teaches: readonly string[] }>): EarlyWord[] {
  const every = [...new Set([...chapters.values()].flatMap((c) => c.teaches))];
  const out: EarlyWord[] = [];
  for (const route of guideRoutes(g)) {
    const order = chaptersOf(route).filter((c) => chapters.has(c));
    const taught = new Set<string>();
    for (const at of order) {
      const c = chapters.get(at)!;
      for (const w of c.teaches) taught.add(w);
      for (const word of every) {
        if (taught.has(word) || !usesWord(c.text, word) || out.some((e) => e.chapter === at && e.word === word)) continue;
        const later = order.find((o) => chapters.get(o)!.teaches.includes(word));
        out.push({ chapter: at, word, path: route.name, ...(later ? { taughtIn: later } : {}) });
      }
    }
  }
  return out;
}

/** The book's own shape: every page it names is one of the document's, a chapter says so, and none stands twice on a path. */
export function checkGuide(g: GuideDefinition, docs: ReadonlyMap<string, ResolvedDocView>, bag: DiagnosticBag): void {
  const bad = (message: string, path: string, hint: string): void => void bag.error('guide-page', message, { path, hint });
  for (const route of guideRoutes(g)) {
    const seen = new Set<string>();
    for (const id of chaptersOf(route)) {
      const v = docs.get(id);
      if (!v) bad(`the guide's path "${route.name}" names chapter ${id}, and the document has no doc view ${id}`, 'guide.parts', 'Write the chapter as a kind: doc view, or take it off the path');
      else if (!v.chapter) bad(`${id} is on the path "${route.name}" and says nothing a chapter must`, `views.${id}.chapter`, 'Give the view chapter: { before, after }');
      if (seen.has(id)) bad(`${id} stands twice on the path "${route.name}"`, 'guide.parts', 'A reader meets a chapter once');
      seen.add(id);
    }
  }
  const shelved = new Set<string>();
  for (const s of g.shelf ?? []) {
    for (const id of s.pages) {
      if (!docs.has(id)) bad(`the shelf "${s.name}" names page ${id}, and the document has no doc view ${id}`, 'guide.shelf', 'Write the page as a kind: doc view, or take it off the shelf');
      if (shelved.has(id)) bad(`${id} is on the shelf twice`, 'guide.shelf', 'A page has one place');
      shelved.add(id);
    }
  }
  const placed = new Set([...bookChapters(g), ...shelved]);
  const features = new Map<string, string>();
  for (const v of docs.values()) {
    if (!placed.has(v.id)) bad(`page ${v.id} is in no part of the guide`, `views.${v.id}`, 'Put it on the shelf, or in the book');
    for (const u of v.chapter?.uses ?? []) if (!docs.has(u)) bad(`chapter ${v.id} leans on ${u}, and the document has no doc view ${u}`, `views.${v.id}.chapter.uses`, 'Name a look-up page');
    for (const f of v.features ?? []) {
      const other = features.get(f);
      if (other) bad(`feature ${f} has two pages, ${other} and ${v.id}`, `views.${v.id}.features`, 'A feature has one page');
      features.set(f, v.id);
    }
  }
}
