/**
 * The Comments panel: the view's threads, which the app draws in the place
 * kept for them (VAN-3048), and a composer that points a new comment at the
 * selected box or at boxes picked on the diagram. Typing `@` in the composer
 * mentions a person; reactions on the selected box and the view's most
 * flagged boxes sit under it.
 */
import type { SharedComments } from '../../hub/src/page-comments/threads.ts';
import type { ViewerContext } from './bundle.ts';
import { button, h } from './dom.ts';
import type { HubPerson } from './hub.ts';
import type { Picker } from './pick.ts';
import { attachMentions, encodeMentions } from './mention.ts';
import type { Reactions } from './reactions.ts';

/** The app's threads in the panel: where it draws them, and what it hears. */
export interface ThreadsHost {
  readonly el: HTMLElement;
  /** What the viewer shows now: its view, every view the document has, and the box selected. */
  readonly shown: (s: { readonly view?: string | undefined; readonly views: readonly string[]; readonly node?: string | undefined }) => void;
  /** The document's comments were read again. */
  readonly changed: (all: SharedComments) => void;
}

export interface CommentsHost {
  readonly threads: ThreadsHost | undefined;
  /** Every view the document has now. */
  readonly views: () => readonly string[];
  readonly add: (view: string, targets: readonly string[], text: string) => Promise<void>;
  readonly picker: Picker;
  /** The people a comment may mention. */
  readonly people: () => Promise<readonly HubPerson[]>;
  readonly reactions: Reactions;
}

export class CommentsPanel {
  readonly el = h('div', 'v-comments');
  private ctx: ViewerContext | undefined;
  /** Text being typed per view, so a refresh from a live save does not wipe it. */
  private readonly drafts = new Map<string, string>();
  /** People picked from the `@` list per view, name to id, so a redraw keeps who a draft mentions. */
  private readonly picked = new Map<string, Map<string, string>>();

  constructor(private readonly host: CommentsHost) {}

  render(ctx: ViewerContext): void {
    this.ctx = ctx;
    const view = ctx.view;
    this.host.threads?.shown({ view: view?.id, views: this.host.views(), node: ctx.node?.id });
    this.el.replaceChildren();
    if (!view) return;
    this.el.appendChild(h('h3', undefined, 'On this view'));
    if (this.host.threads) this.el.appendChild(this.host.threads.el);
    this.el.append(this.composer(view.id), this.host.reactions.section(ctx));
  }

  /** A box's name on the stage, or its id when this picture does not draw it. */
  private nameOf(id: string): string {
    return this.ctx?.drawn?.boxes.find((b) => b.id === id)?.name ?? id;
  }

  private chips(ids: readonly string[], remove?: (id: string) => void): HTMLElement {
    const row = h('div', 'v-chips');
    for (const id of ids) {
      const chip = h('span', 'v-chip', this.nameOf(id));
      if (remove) chip.appendChild(button('×', () => remove(id), `Stop pointing at ${this.nameOf(id)}`, 'v-chip-x'));
      row.appendChild(chip);
    }
    return row;
  }

  private composer(view: string): HTMLElement {
    const picker = this.host.picker;
    const targets = picker.ids.length ? picker.ids : this.ctx?.node ? [this.ctx.node.id] : [];
    const form = h('div', 'v-field v-compose');
    const about = h('div', 'v-about');
    about.appendChild(h('span', 'v-muted', targets.length ? 'About' : 'About the whole view'));
    if (targets.length) about.appendChild(this.chips(targets, picker.ids.length ? (id) => picker.remove(id) : undefined));
    const pick = button(picker.active ? 'Done picking' : 'Pick boxes', () => picker.toggle(), picker.active ? 'Stop picking boxes on the diagram' : 'Click boxes on the diagram to point this comment at them', `v-btn${picker.active ? ' v-btn-primary' : ''}`);
    pick.setAttribute('aria-pressed', String(picker.active));
    about.appendChild(pick);
    if (picker.active) form.appendChild(h('p', 'v-muted', 'Click boxes on the diagram to add or remove them. A click in empty space adds the nearest box.'));
    const text = h('textarea', 'v-text');
    text.rows = 2;
    text.placeholder = `${targets.length ? 'Comment on these boxes' : 'Comment on this view'}; @ mentions someone`;
    text.setAttribute('aria-label', text.placeholder);
    text.value = this.drafts.get(view) ?? '';
    text.addEventListener('input', () => this.drafts.set(view, text.value));
    let picked = this.picked.get(view);
    if (!picked) this.picked.set(view, (picked = new Map()));
    const field = attachMentions(text, this.host.people, picked);
    const send = button('Comment', () => {
      const t = encodeMentions(text.value.trim(), picked);
      if (!t) return;
      send.disabled = true;
      this.drafts.delete(view);
      this.picked.delete(view);
      void this.host.add(view, targets, t).finally(() => {
        send.disabled = false;
        picker.clear();
      });
    }, 'Add this comment', 'v-btn v-btn-primary');
    form.append(about, field, send);
    return form;
  }
}
