/**
 * Editing a page where it is read (VAN-3046). The app holds the editor;
 * the viewer offers it to an author while a page is open, gives it the
 * place of the page's prose, and answers what the page draws from.
 */
import type { App } from './app.ts';
import type { BundleHub } from './bundle.ts';
import { h, iconButton } from './dom.ts';

/** One page being edited, as the viewer hands it to the app. */
export interface PageEditing {
  /** The document's id, and the page's own. */
  readonly document: string;
  readonly view: string;
  readonly title: string;
  /** Where the editor draws: it stands where the prose was. */
  readonly el: HTMLElement;
  /** What the page draws from: a view's picture, a box's name, and a file's address. */
  readonly picture: (view: string) => { readonly title: string; readonly svg: string } | undefined;
  readonly name: (box: string) => string | undefined;
  readonly file: (path: string) => string | undefined;
  /** Takes the editor away and shows the page again. */
  readonly done: () => void;
}

export interface PageEditHost {
  readonly open: (p: PageEditing) => void;
}

/** Puts Edit page in the app bar while a page is open and nobody is editing it. */
export function wirePageEdit(app: App, hub: BundleHub, host: PageEditHost): void {
  let page: { readonly id: string; readonly title: string } | undefined;
  let editing = false;
  const show = (): void => {
    btn.hidden = !page || editing;
  };
  const btn = iconButton('edit', 'Edit page', () => {
    if (!page || editing) return;
    const el = h('div', 'v-page-edit');
    editing = true;
    show();
    app.reader.edit(el);
    host.open({
      document: hub.documentId,
      view: page.id,
      title: page.title,
      el,
      picture: (id) => {
        const v = app.reader.pictureOf(id);
        return v ? { title: v.title, svg: v.svg } : undefined;
      },
      name: (id) => app.reader.nameOf(id),
      file: (path) => app.reader.fileHref(path),
      done: () => {
        editing = false;
        app.reader.edit(undefined);
        show();
      },
    });
  }, 'v-btn v-page-edit-btn', 'Edit page');
  app.bar.addAction(btn, 'before-present');
  app.reader.onPage = (view) => {
    page = view;
    show();
  };
  page = app.reader.reading;
  show();
}
