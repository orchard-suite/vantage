/**
 * The fields a request's type asks, set from its page (VAN-3163): words, a
 * number, a day, or the email of who approves, each saved with the same put
 * every door sends. While one is blank on a request that came with no type,
 * the page says it needs a look and which ones; the last one filled ends it.
 */
import { useState, type FormEvent } from 'react';
import { LOOK_TEXT } from '../../../hub/src/tracking/look-shape.ts';
import { LABEL_TEXT_MAX } from '../../../hub/src/tracking/item-limits.ts';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { WriteError } from '../kit/controls.tsx';
import { everyone } from '../lib/people.ts';
import { useWrite } from '../lib/write.ts';
import { Fact } from './item-lead.tsx';
import { and } from './orchestrate-model.ts';

type Field = ItemModel['choices'][number];

/** A field with no list to pick from: what it says now, opened to change with a press, or its box at once while it is blank and wanted. */
export function TypedFact({ item, f, wanted }: { readonly item: string; readonly f: Field; readonly wanted?: boolean }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const was = f.value ?? '';
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const said = String(new FormData(e.currentTarget).get(f.name) ?? '').trim();
    void w.run('PUT', '/api/v1/items', { item, labels: { [f.name]: !said ? null : f.takes === 'number' ? Number(said) : said } }).then((ok) => ok && setOpen(false));
  };
  if (!wanted && !open)
    return (
      <Fact label={f.title}>
        <button type="button" className={was ? 'it-fact-btn' : 'it-fact-btn none'} onClick={() => setOpen(true)}>
          {was || 'Blank'}
        </button>
      </Fact>
    );
  const people = `it-people-${f.name}`;
  return (
    <Fact label={f.title}>
      <form className="work-move it-note" onSubmit={submit}>
        <input
          className="field"
          name={f.name}
          aria-label={f.title}
          type={f.takes}
          defaultValue={was}
          autoFocus={!wanted}
          required={!!wanted}
          {...(f.takes === 'number' ? { step: 'any' } : f.takes === 'date' ? {} : { maxLength: LABEL_TEXT_MAX })}
          {...(f.takes === 'email' ? { list: people, placeholder: 'Their email', autoComplete: 'off' } : {})}
        />
        {f.takes === 'email' ? (
          <datalist id={people}>
            {everyone().map((p) => (
              <option key={p.address} value={p.address} label={p.name} />
            ))}
          </datalist>
        ) : null}
        <button className="btn sm" disabled={w.busy}>
          Save
        </button>
        {wanted ? null : (
          <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
            Cancel
          </button>
        )}
        <WriteError text={w.error} />
      </form>
    </Fact>
  );
}

/** That it needs a look, and why. */
export function LookFact({ look }: { readonly look: NonNullable<ItemModel['look']> }) {
  return (
    <Fact label={LOOK_TEXT}>
      <span className="it-look">
        {and(look.map((b) => b.title))} {look.length === 1 ? 'is' : 'are'} blank: the request did not say.
      </span>
    </Fact>
  );
}
