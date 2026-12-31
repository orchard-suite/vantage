/**
 * Takes a box or a link out of the picture, once the person has read what
 * names it: the hub's own answer, in a dialog that keeps by default.
 */
import { Dialog } from './dialog.ts';
import { h } from './dom.ts';
import { alertEl } from './editor/alert.ts';
import type { Cited, LinkName } from './hub.ts';

export interface Removal {
  /** The dialog's question, and its button. */
  readonly title: string;
  readonly act: string;
  readonly cited: Promise<Cited>;
  /** Takes it out: the links a person left ticked, or none for a box. */
  readonly go: (links: readonly LinkName[]) => void;
}

const LEDE = 'It goes from this diagram as a new version. History brings it back.';

export function askRemoval(r: Removal): void {
  const dialog = new Dialog(r.title, LEDE, () => dialog.el.remove());
  dialog.el.classList.add('v-cited-dlg');
  const keep = h('button', 'btn', 'Keep it');
  keep.type = 'button';
  keep.dataset['autofocus'] = '';
  keep.addEventListener('click', () => dialog.close());
  const go = h('button', 'btn danger', r.act);
  go.type = 'button';
  go.disabled = true;
  dialog.foot.append(keep, go);
  const wait = h('p', 'v-cited-wait', 'Looking for what names it.');
  wait.setAttribute('role', 'status');
  dialog.body.append(wait);
  dialog.open();
  r.cited.then(
    (cited) => {
      const picked = new Set(cited.links.length === 1 ? cited.links : []);
      dialog.body.replaceChildren(...linkChoice(cited, picked, () => (go.disabled = !picked.size)), ...citedEls(cited));
      go.disabled = cited.links.length > 0 && !picked.size;
      go.addEventListener('click', () => {
        dialog.close();
        r.go([...picked].map(({ words: _words, ...l }) => l));
      });
    },
    (err: unknown) => dialog.body.replaceChildren(alertEl('bad', [err instanceof Error ? err.message : 'The hub did not answer. Try again.'])),
  );
}

type Named = Cited['links'][number];

/** An arrow that stands for several links asks which; one link is only named. */
function linkChoice(cited: Cited, picked: Set<Named>, changed: () => void): HTMLElement[] {
  if (!cited.links.length) return [];
  if (cited.links.length === 1) return [h('p', 'v-cited-one', cited.name)];
  const set = h('fieldset', 'v-cited-pick');
  set.append(h('legend', undefined, `This arrow stands for ${cited.links.length} links. Which go?`));
  for (const l of cited.links) {
    const row = h('label');
    const box = h('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => {
      if (box.checked) picked.add(l);
      else picked.delete(l);
      changed();
    });
    row.append(box, h('span', undefined, l.words));
    set.append(row);
  }
  return [set];
}

function citedEls(cited: Cited): HTMLElement[] {
  const out = cited.groups.map((g) => {
    const s = h('section', 'v-cited');
    const list = h('ul');
    for (const r of g.rows) {
      const li = h('li');
      if (r.href) {
        const a = h('a', undefined, r.text);
        a.href = r.href;
        a.target = '_blank';
        a.rel = 'noopener';
        li.append(a);
      } else li.append(h('span', undefined, r.text));
      if (r.sub) li.append(h('small', undefined, r.sub));
      list.append(li);
    }
    s.append(h('h3', undefined, g.title), list);
    return s;
  });
  if (cited.hidden) out.push(h('p', 'v-cited-wait', `${cited.hidden} more ${cited.hidden === 1 ? 'thing links' : 'things link'} to it from places you cannot open.`));
  if (!out.length) out.push(h('p', 'v-cited-wait', 'Nothing else names it.'));
  return out;
}
