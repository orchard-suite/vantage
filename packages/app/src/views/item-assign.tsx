/**
 * Who owns an item and who works on it, set from its page (VANW-913). Each
 * is a fact of the rail; a reader the model lets set it opens a form
 * under the line, the same way the days open. Owner goes through the item
 * write (`PUT /items`), who works on it through hold and release, the verbs
 * agents call.
 */
import { useId, useState, type FormEvent } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { everyone } from '../lib/people.ts';
import { WriteError } from '../kit/controls.tsx';
import { AgentLine, AgentMark, Nobody, PersonLine } from '../kit/marks.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';
import { waitWords } from '../../../hub/src/floor/words.ts';
import { Fact } from './item-lead.tsx';

/** An address field that offers the organization's people by name. */
export function PersonField({ label }: { readonly label: string }) {
  const id = useId();
  return (
    <>
      <input className="field" type="text" name="person" list={id} aria-label={label} placeholder="Their email" autoComplete="off" required autoFocus />
      <datalist id={id}>
        {everyone().map((p) => (
          <option key={p.address} value={p.address} label={p.name} />
        ))}
      </datalist>
    </>
  );
}

const personIn = (e: FormEvent<HTMLFormElement>): string => String(new FormData(e.currentTarget).get('person') ?? '').trim();

/** The owner: a fact, and for a reader who may change it, a form that names another, the reader, or nobody. */
export function OwnerFact({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const who = m.owner ? <PersonLine who={toWho(m.owner)} me={m.me} size="row" /> : <Nobody size="row" />;
  const label = m.filing?.routed && !m.filing.mine ? 'Routed to' : 'Owner';
  const decide = m.filing?.routed === 'to-decide' && !m.filing.mine && m.owner ? <span className="role">to decide</span> : null;
  if (!m.assign?.owner)
    return (
      <Fact label={label}>
        {who}
        {decide}
      </Fact>
    );
  const set = (owner: string | null): void => void w.run('PUT', '/api/v1/items', { item: m.key, owner }).then((ok) => ok && setOpen(false));
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    set(personIn(e));
  };
  return (
    <Fact label={label}>
      <button type="button" className="it-fact-btn" aria-expanded={open} aria-label="Change the owner" onClick={() => setOpen(!open)}>
        {who}
      </button>
      {decide}
      {open ? (
        <form className="work-move it-note it-assign" onSubmit={submit} aria-label="Owner">
          <PersonField label="The new owner" />
          <button className="btn sm primary" disabled={w.busy}>
            Make owner
          </button>
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => set('me')}>
            Me
          </button>
          {m.owner ? (
            <button type="button" className="btn sm ghost" disabled={w.busy} onClick={() => set(null)}>
              No owner
            </button>
          ) : null}
          <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <WriteError text={w.error} />
        </form>
      ) : null}
    </Fact>
  );
}

/** Who works on it: a fact when someone does, and for a reader who may set a hold, a form that names one more or lets one go. */
export function HoldersFact({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  // An agent at work is who works on it: the person it works for is said by the card, and is not said twice here.
  const floor = m.agents?.floor && m.agents.floor.state !== 'stopped' ? m.agents.floor : undefined;
  const part = m.run?.live && m.run.live.key !== m.key ? m.run.live.shown : undefined;
  // An epic's parts have a builder each: with several at work, their count says who is on it.
  const many = m.split?.epic && m.split.agents > 1 ? `${m.split.agents} agents` : undefined;
  const agent = floor?.agent.shown ?? part;
  // One that stopped to wait on a person has no live mark, and says whom it waits for.
  const halts = floor && !many ? waitWords(floor, m.reader) : undefined;
  const people = floor && floor.person.id === m.reader ? m.holders.filter((h) => h !== m.me) : m.holders;
  const who =
    many || agent || people.length ? (
      <>
        {many ? (
          <span className="who-line">
            <AgentMark a={{ label: many }} live />
            <span>{many}</span>
          </span>
        ) : agent ? (
          <AgentLine a={agent} live={!halts} note={halts} />
        ) : null}
        {people.map((h) => (
          <PersonLine key={h} who={toWho(h)} me={m.me} size="row" />
        ))}
      </>
    ) : (
      <Nobody size="row" />
    );
  if (!m.assign?.hold) return <Fact label="Working on it">{who}</Fact>;
  const hold = (person: string): void => void w.run('POST', `${m.api}/hold`, { person }).then((ok) => ok && setOpen(false));
  const release = (person: string): void => void w.run('POST', `${m.api}/release`, { person });
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    hold(personIn(e));
  };
  return (
    <Fact label="Working on it">
      <button type="button" className="it-fact-btn" aria-expanded={open} aria-label="Change who works on it" onClick={() => setOpen(!open)}>
        {who}
      </button>
      {open ? (
        <form className="work-move it-note it-assign" onSubmit={submit} aria-label="Working on it">
          {m.holders.map((h) => (
            <span key={h} className="it-holder">
              <PersonLine who={toWho(h)} me={m.me} size="row" />
              <button type="button" className="btn sm ghost" disabled={w.busy} onClick={() => release(h)}>
                Take off
              </button>
            </span>
          ))}
          <PersonField label="Who works on it" />
          <button className="btn sm primary" disabled={w.busy}>
            Add
          </button>
          {m.held ? null : (
            <button type="button" className="btn sm" disabled={w.busy} onClick={() => hold('me')}>
              Me
            </button>
          )}
          <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <WriteError text={w.error} />
        </form>
      ) : null}
    </Fact>
  );
}
