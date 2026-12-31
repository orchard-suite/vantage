/**
 * Who asked for a request, and how more people do (VAN-3155 points 3 and
 * 6): a reader asks for it too in one press, in place of filing it again,
 * and an asker or its team adds a person. Each is the call an agent makes.
 */
import { useState, type FormEvent } from 'react';
import { toWho } from '../../../hub/src/auth/address.ts';
import { peopleWords } from '../../../hub/src/tracking/asker-shape.ts';
import type { Asking } from '../../../hub/src/web/public-item.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { PersonLine } from '../kit/marks.tsx';
import { PersonField } from './item-assign.tsx';
import { Fact } from './item-lead.tsx';

export function JoinButton({ a, quiet, then }: { readonly a: Pick<Asking, 'api'>; /** Among facts, where nothing leads. */ readonly quiet?: boolean; /** Where the reader goes once they joined, from a page that leads with another act; without it the page is read again. */ readonly then?: () => void }) {
  const w = useWrite();
  return (
    <>
      <button type="button" className={quiet ? 'it-fact-btn none' : then ? 'btn sm' : 'btn sm primary'} disabled={w.busy} title="You follow it, and hear each step" onClick={() => void w.run('POST', `${a.api}/askers`, {}, then)}>
        I need this too
      </button>
      <WriteError text={w.error} />
    </>
  );
}

function AddPerson({ a, close }: { readonly a: Asking; readonly close: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const person = String(new FormData(e.currentTarget).get('person') ?? '').trim();
    void w.run('POST', `${a.api}/askers`, { person }).then((ok) => ok && close());
  };
  return (
    <form className="work-move it-note it-assign" onSubmit={submit} aria-label="Add a person who asked">
      <PersonField label="The person who asked" />
      <button className="btn sm primary" disabled={w.busy}>
        Add them
      </button>
      <button type="button" className="btn sm ghost" onClick={close}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/** Who asked: by name for its team, and as a count for a reader of the public view. */
export function AskedBy({ a }: { readonly a: Asking }) {
  const [adds, setAdds] = useState(false);
  const count = a.mine ? (a.count === 1 ? 'You' : `You and ${peopleWords(a.count - 1).replace(' ', ' other ').replace('other people', 'others')}`) : peopleWords(a.count);
  return (
    <Fact label="Asked by">
      {a.who?.length ? a.who.map((w) => <PersonLine key={w} who={toWho(w)} />) : a.who ? <span className="none">Nobody by name</span> : count}
      {a.who && a.join ? <JoinButton a={a} quiet /> : null}
      {a.add && !adds ? (
        <button type="button" className="it-fact-btn none" onClick={() => setAdds(true)}>
          Add a person
        </button>
      ) : null}
      {adds ? <AddPerson a={a} close={() => setAdds(false)} /> : null}
    </Fact>
  );
}
