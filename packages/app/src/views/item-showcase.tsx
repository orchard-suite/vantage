/**
 * A person's ask for a showcase (VAN-3143), on an item's card: the form
 * that marks the item, with one line on who the page is for, and the mark
 * the card wears from then on. The item's builder makes the page.
 */
import type { FormEvent } from 'react';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

export function ShowcaseMark({ ask }: { readonly ask: { readonly audience?: string } }) {
  return (
    <span className="nw-flame" title={ask.audience ? `A person asked for a showcase, for ${ask.audience}` : 'A person asked for a showcase'}>
      <Icon name="flame" size={14} />
      Showcase
    </span>
  );
}

export function ShowcaseForm({ api, close }: { readonly api: string; readonly close: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get('audience') ?? '').trim();
    void w.run('POST', `${api}/showcase`, { ask: text }).then((ok) => ok && close());
  };
  return (
    <form className="work-move it-note" onSubmit={submit}>
      <label className="sr-only" htmlFor="showcase-for">
        Who the showcase is for
      </label>
      <input className="field" id="showcase-for" name="audience" maxLength={240} placeholder="Who is it for? You can leave this empty" autoFocus />
      <button className="btn sm primary" disabled={w.busy}>
        Ask for a showcase
      </button>
      <button type="button" className="btn sm ghost" onClick={close}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}
