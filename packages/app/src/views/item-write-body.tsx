/**
 * What the work is, when nobody has written it: one quiet line, and for a
 * reader who may change the item, a press that opens a box to write it.
 * It saves through the same item put the API and the agents call.
 */
import { useState, type FormEvent } from 'react';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

export function NoBody({ item }: { readonly item?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const w = useWrite({ held: open });
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const body = String(new FormData(e.currentTarget).get('body') ?? '').trim();
    if (body) void w.run('PUT', '/api/v1/items', { item, body }).then((ok) => ok && setOpen(false));
  };
  return (
    <section className="work-body rec-body ic-nobody" aria-label="The work">
      <p className="none">Nobody has written what the work is yet.</p>
      {item && !open ? (
        <button type="button" className="btn sm" onClick={() => setOpen(true)}>
          <Icon name="pencil" size={14} />
          Write what the work is
        </button>
      ) : null}
      {item && open ? (
        <form className="work-move it-note" onSubmit={submit}>
          <textarea className="field" name="body" rows={5} aria-label="What the work is" placeholder="What the work is, and how you will know it is done" />
          <button className="btn sm primary" disabled={w.busy}>
            Save
          </button>
          <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <WriteError text={w.error} />
        </form>
      ) : null}
    </section>
  );
}
