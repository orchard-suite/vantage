/**
 * Picture or Story (VAN-3110). A picture and the page that walks it are
 * one thing read two ways, so the viewer shows one switch on the stage
 * and never lists the walking page as a second line beside its picture.
 * The page may sit in the picture's own document or in another document
 * of the workspace; the hub names those (`hub.stories`).
 */
import { lentHref, type Bundle, type BundleView } from './bundle.ts';
import { h } from './dom.ts';
import { formatRoute } from './router.ts';

export interface StoryPair {
  /** Which side the reader is on. */
  readonly on: 'picture' | 'story';
  /** Where the picture opens: a route of this document, or the address of the document that holds it. */
  readonly picture: string;
  /** The pages that walk the picture, each with where it opens. */
  readonly stories: readonly { readonly title: string; readonly href: string }[];
}

/** The pair a view belongs to: a walking page with its picture, or a picture with the pages that walk it; undefined for a view that has neither. */
export function storyPair(bundle: Bundle, view: BundleView | undefined, base: BundleView | undefined): StoryPair | undefined {
  if (!view) return undefined;
  if (view.kind === 'doc') {
    if (!base || base === view) return undefined;
    return { on: 'story', picture: lentHref(base) ?? formatRoute({ view: base.id }), stories: [{ title: view.title, href: formatRoute({ view: view.id }) }] };
  }
  if (view.kind === 'deck' || (view.kind === 'roadmap' || view.kind === 'goals') || view.kind === 'walkthrough') return undefined;
  const own = bundle.views.filter((v) => v.kind === 'doc' && v.beside === view.id).map((v) => ({ title: v.title, href: formatRoute({ view: v.id }) }));
  const away = (bundle.hub?.stories ?? []).filter((s) => s.view === view.id).map((s) => ({ title: s.title, href: `${encodeURIComponent(s.document)}#${encodeURIComponent(s.page)}` }));
  const stories = [...own, ...away];
  return stories.length ? { on: 'picture', picture: formatRoute({ view: view.id }), stories } : undefined;
}

export class StorySwitch {
  readonly el: HTMLElement;

  constructor() {
    this.el = h('nav', 'v-pair');
    this.el.setAttribute('aria-label', 'Picture or Story');
    this.el.hidden = true;
  }

  set(pair: StoryPair | undefined): void {
    this.el.hidden = !pair;
    if (!pair) return this.el.replaceChildren();
    const side = (label: string, href: string, on: boolean, title: string): HTMLElement => {
      const a = h('a', 'v-pair-side', label);
      a.href = href;
      a.title = title;
      if (on) a.setAttribute('aria-current', 'page');
      return a;
    };
    // One Story reads as Story; several read by their titles.
    const one = pair.stories.length === 1;
    this.el.replaceChildren(
      side('Picture', pair.picture, pair.on === 'picture', 'See the picture on its own'),
      ...pair.stories.map((s) => side(one ? 'Story' : s.title, s.href, pair.on === 'story', `Read ${s.title} beside the picture`)),
    );
  }
}
