/**
 * One form per document (VAN-3110): the plan that takes every page and
 * every deck out of a diagram's document. Each becomes a document of its
 * own that names the diagram's boxes and pictures with the diagram's slug
 * in front, and a page that was read beside a picture keeps it beside. The
 * diagram keeps its model and its pictures; its docs contract names the
 * pages where they live now, and a tie to a page section goes with the
 * page. This file only reads text and answers text: the hub applies it.
 */
import { parse, stringify } from 'yaml';
import { slug as slugOf } from '@vantage/model';

export interface FormSource {
  /** The diagram's slug, and the slugs its workspace already holds. */
  readonly slug: string;
  readonly taken: ReadonlySet<string>;
  readonly yaml: string;
  /** Its Markdown files by path. */
  readonly pages: Readonly<Record<string, string>>;
}

/** One page or deck as a document of its own. */
export interface FormPiece {
  readonly slug: string;
  readonly name: string;
  readonly form: 'pages' | 'deck';
  /** The view it holds, by the id it keeps. */
  readonly view: string;
  readonly yaml: string;
  /** Its Markdown file, rewritten, when it reads one. */
  readonly pages: Readonly<Record<string, string>>;
}

export interface FormPlan {
  readonly pieces: readonly FormPiece[];
  /** The contract's pages as the diagram names them after the move; undefined when it has no contract pages. */
  readonly contract: readonly string[] | undefined;
  /** The diagram's ties that stay: those to a box or a picture. Undefined when none moved. */
  readonly evidence: readonly unknown[] | undefined;
}

interface RawView { id: string; kind?: string; title?: string; group?: string; beside?: string; file?: string; text?: string; [key: string]: unknown }
interface RawDoc { views?: RawView[]; docs?: { pages?: string[] }; evidence?: { to: string; [key: string]: unknown }[]; [key: string]: unknown }

const PICTURE = (v: RawView): boolean => v.kind !== 'doc' && v.kind !== 'deck' && v.kind !== 'roadmap';
const MOVES = (v: RawView): boolean => v.kind === 'doc' || v.kind === 'deck';

/** Markdown with its code left alone: fenced blocks and inline code pass through, the rest goes through `change`. */
function outsideCode(text: string, change: (prose: string) => string): string {
  return text.split(/(^```[\s\S]*?^```[^\n]*$|^~~~[\s\S]*?^~~~[^\n]*$|`[^`\n]*`)/m).map((part, i) => (i % 2 ? part : change(part))).join('');
}

/**
 * A page's or a deck's Markdown as it reads from a document of its own:
 * a box of the diagram gains the diagram's slug, a view that stays in the
 * diagram too, and a view that moved gains the slug of the document that
 * holds it now. Its own headings, and anything already in another
 * document, stay as written.
 */
export function rewritten(text: string, self: string, diagram: string, moved: ReadonlyMap<string, string>): string {
  const view = (ref: string): string => {
    const id = ref.split(/[/#]/)[0]!;
    if (ref.includes('>') || id === self) return ref;
    return `${moved.get(id) ?? diagram}>${ref}`;
  };
  return outsideCode(text, (prose) =>
    prose
      .replace(/\[\[([^\]|>]+?)(\|[^\]]*)?\]\]/g, (all, id: string, words: string | undefined) => (/^(decision|item|term):/i.test(id.trim()) ? all : `[[${diagram}>${id.trim()}${words ?? ''}]]`))
      .replace(/\]\(node:([^)\s>]+)\)/g, (_all, id: string) => `](node:${diagram}>${id})`)
      .replace(/\]\(view:([^)\s]+)\)/g, (_all, ref: string) => `](view:${view(ref)})`),
  );
}

/** A slug nothing holds yet: the title's, then the diagram's in front, then a number. */
function freeSlug(title: string, diagram: string, taken: Set<string>): string {
  const base = slugOf(title) || 'page';
  const tries = [base, `${diagram}-${base}`];
  for (let n = 2; tries.every((t) => taken.has(t)); n++) tries.push(`${diagram}-${base}-${n}`);
  const free = tries.find((t) => !taken.has(t))!;
  taken.add(free);
  return free;
}

/** The plan for one document, or undefined when it already holds one form. */
export function planOneForm(src: FormSource): FormPlan | undefined {
  const doc = parse(src.yaml) as RawDoc | null;
  const views = doc?.views ?? [];
  const moving = views.filter(MOVES);
  if (!doc || !moving.length || !views.some(PICTURE)) return undefined;
  const taken = new Set([...src.taken, src.slug]);
  const moved = new Map(moving.map((v) => [v.id, freeSlug(v.title ?? v.id, src.slug, taken)]));
  const ties = doc.evidence ?? [];
  const pageOf = (to: string): string => to.split('#')[0]!;
  const pieces = moving.map((v): FormPiece => {
    const slug = moved.get(v.id)!;
    const { group: _group, ...kept } = v;
    const view: RawView = {
      ...kept,
      ...(v.beside !== undefined && !v.beside.includes('>') ? { beside: `${src.slug}>${v.beside}` } : {}),
      ...(v.text !== undefined ? { text: rewritten(v.text, v.id, src.slug, moved) } : {}),
    };
    const mine = ties.filter((e) => pageOf(e.to) === v.id);
    const body = v.file !== undefined ? src.pages[v.file] : undefined;
    return {
      slug,
      name: v.title ?? v.id,
      form: v.kind === 'deck' ? 'deck' : 'pages',
      view: v.id,
      yaml: stringify({ title: v.title ?? v.id, views: [view], ...(mine.length ? { evidence: mine } : {}) }, { lineWidth: 0 }),
      pages: v.file !== undefined && body !== undefined ? { [v.file]: rewritten(body, v.id, src.slug, moved) } : {},
    };
  });
  const asked = doc.docs?.pages;
  const stays = ties.filter((e) => !moved.has(pageOf(e.to)));
  return {
    pieces,
    contract: asked?.length ? asked.map((id) => (moved.has(id) ? `${moved.get(id)}>${id}` : id)) : undefined,
    evidence: stays.length !== ties.length ? stays : undefined,
  };
}
