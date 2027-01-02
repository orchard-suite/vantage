/**
 * The page of a request for someone who reads its public view (VAN-3155
 * point 11): its asker, a person it asks, a watcher, and while it is open
 * everyone who may file in its space. Its card says where it stands, what
 * it became, and what the reader may do; under it are the words asked, the
 * box that writes back, and its notes. public-item.ts lays it out, and
 * nothing here reads anything else of the item. A roadmap item draws here
 * too, for a stakeholder of its space (point 13).
 */
import { useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { PublicItemModel, PublicMove, PublicWork } from '../../../hub/src/web/public-item.ts';
import { toWho } from '../../../hub/src/auth/address.ts';
import { named } from '../lib/people.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Notes, useSince } from '../kit/notes.tsx';
import { useFileViewer } from '../kit/file-viewer.tsx';
import { KeyChip, PageHeader, PersonLine, Ring } from '../kit/marks.tsx';
import { Files } from './item-files.tsx';
import { AskedBy, JoinButton } from './item-askers.tsx';
import { Fact } from './item-lead.tsx';
import { OwnRequestActs } from './item-own.tsx';
import { ItemQuestion } from './item-question.tsx';
import { RateCard } from './item-solved.tsx';

/** The look of the state's mark, by how far along it is. */
const LOOK: Readonly<Record<PublicItemModel['cls'], string>> = { 'not-started': 'plain', 'in-progress': 'work', done: 'done', parked: 'plain' };

const WHEN = { now: 'It is planned for now.', next: 'It is planned next.', later: 'It is planned for later.' } as const;

/** One line that says where a piece of the roadmap stands. */
function planned(m: PublicItemModel): string {
  if (m.cls === 'done') return 'It is done.';
  if (m.cls === 'parked') return 'It was set aside.';
  if (m.cls === 'in-progress') return 'It is being worked on.';
  return m.plan?.horizon ? WHEN[m.plan.horizon] : 'It has no place on the roadmap yet.';
}

/** One line that says where it stands, for a reader who knows none of the team's words. */
function stands(m: PublicItemModel): string {
  if (m.card?.kind === 'solved') return m.card.header;
  if (m.card) return 'It needs an answer from you.';
  if (m.plan) return planned(m);
  if (m.repeats) return 'It asks for the same thing as another request.';
  if (m.line) return 'It was declined.';
  if (m.approval) return m.approval.waits.length ? 'It waits for approval.' : 'It cannot be approved yet.';
  if (m.cls === 'done') return m.asking?.mine ? 'Your request is answered.' : 'This request is answered.';
  if (m.cls === 'parked') return 'It is closed.';
  if (m.became.length) return m.became.length === 1 ? 'It became this work.' : 'It became these pieces of work.';
  if (m.holders.length) return 'Someone is looking at it.';
  return m.owner ? 'It waits for the person who owns it.' : 'It waits for someone to pick it up.';
}

function Work({ w }: { readonly w: PublicWork }) {
  const name = w.title ?? 'Work in a space you cannot open';
  return (
    <li>
      <Ring cls={w.cls} />
      <span className="nw-t">{w.href ? <a href={w.href}>{name}</a> : name}</span>
      <span className="nw-s">{w.key ? `${w.key} · ${w.state}` : w.state}</span>
    </li>
  );
}

/** The note a move takes, sent with it. */
function MoveForm({ api, move, close }: { readonly api: string; readonly move: PublicMove; readonly close: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    void w.run('POST', `${api}/move`, { to: move.to, note: String(new FormData(e.currentTarget).get('note') ?? '') }).then((ok) => ok && close());
  };
  return (
    <form className="work-move it-note" onSubmit={submit}>
      <label className="sr-only" htmlFor="asked-why">
        Say why
      </label>
      <input className="field" id="asked-why" name="note" maxLength={4000} placeholder="Say why" required autoFocus />
      <button className="btn sm primary" disabled={w.busy}>
        {move.label}
      </button>
      <button type="button" className="btn sm ghost" onClick={close}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

function Card({ m }: { readonly m: PublicItemModel }) {
  const w = useWrite();
  const [asks, setAsks] = useState<PublicMove | null>(null);
  const rows = m.repeats ? [m.repeats] : m.became;
  const press = (o: PublicMove): void => (o.note ? setAsks(o) : void w.run('POST', `${m.api}/move`, { to: o.to }));
  return (
    <section className="nw" aria-label="Where it stands">
      <div className="nw-in">
        <div className="nw-top">
          <span className={`nw-pill ${LOOK[m.cls]}`}>
            <i aria-hidden="true" />
            {m.state}
          </span>
        </div>
        <h2 className="nw-say">{stands(m)}</h2>
        {m.line ? (
          <p className="nw-say2">
            {'It goes against this line of '}
            {m.line.ref}: “{m.line.quote}”
          </p>
        ) : null}
        {m.approval && !m.card ? <p className="nw-say2">{named(m.approval.says)}</p> : null}
        {m.card ? <ItemQuestion key={m.card.id ?? 'question'} card={m.card} inside={m.card.kind === 'solved'} /> : null}
        {rows.length ? (
          <ul className="nw-way" aria-label={m.repeats ? 'The request it repeats' : 'The work it became'}>
            {rows.map((x, i) => (
              <Work key={x.key ?? i} w={x} />
            ))}
          </ul>
        ) : null}
        {asks ? <MoveForm key={asks.to} api={m.api} move={asks} close={() => setAsks(null)} /> : null}
        <WriteError text={w.error} />
      </div>
      <div className="nw-acts">
        {m.asking?.join ? <JoinButton a={m.asking} /> : null}
        {m.moves.map((o) => (
          <button key={o.to} type="button" className="btn sm" disabled={w.busy} onClick={() => press(o)}>
            {o.label}
          </button>
        ))}
        <button type="button" className="btn sm" aria-pressed={m.watching} disabled={w.busy} onClick={() => void w.run('POST', `${m.api}/${m.watching ? 'release' : 'hold'}`, { watch: true })}>
          {m.watching ? 'Stop watching' : 'Watch'}
        </button>
      </div>
    </section>
  );
}

/** A request as the public reads it; a peek draws it too. */
export function AskedCase({ m }: { readonly m: PublicItemModel }) {
  const { onClick, viewer } = useFileViewer(m.files.flatMap((f) => (f.preview ? [{ name: f.name, href: f.href, preview: f.preview }] : [])));
  const since = useSince(m.key, m.notes.since);
  const none = <span className="none">Nobody yet</span>;
  return (
    <>
      <div className="case item-case" onClick={onClick}>
        <PageHeader tile={{ form: 'item', ring: m.cls }} title={m.title} sub={[<KeyChip key="k" k={m.key} href="" />, `Filed ${m.filed}${m.filedBy ? ` by ${m.filedBy} for you` : ''}`, m.plan ? "The space's stakeholders can read this page" : m.open ? 'Everyone who may file here can read this page' : 'Private']} />
        <div className="oi-cols">
          <div className="oi-main">
            <Card m={m} />
            {m.asking ? <RateCard a={m.asking} /> : null}
            {m.body ? (
              <section className="oi-lead" aria-label={m.plan ? 'What it is' : 'What was asked'}>
                <div className="rec-body" dangerouslySetInnerHTML={{ __html: m.body.html }} />
              </section>
            ) : null}
            {m.own ? <OwnRequestActs key={`${m.own.title}-${m.own.open}`} own={m.own} /> : null}
            <section className="oi-lead" id="notes" aria-label="Notes">
              <h2>Notes</h2>
              <Notes m={m.notes} since={since} />
            </section>
          </div>
          <aside className="oi-side" aria-label="Its facts">
            <dl className="ic-facts">
              {m.asking ? <AskedBy a={m.asking} /> : null}
              <Fact label="Owner">{m.owner ? <PersonLine who={toWho(m.owner)} /> : none}</Fact>
              <Fact label="Working on it">{m.holders.length ? m.holders.map((h) => <PersonLine key={h} who={toWho(h)} />) : none}</Fact>
              {m.plan ? <Fact label="Asked for by">{m.plan.asked === 1 ? '1 person' : m.plan.asked ? `${m.plan.asked} people` : none}</Fact> : null}
              {m.approval ? <Fact label="Waits for approval by">{m.approval.waits.length ? m.approval.waits.map((a) => <PersonLine key={a} who={toWho(a)} />) : none}</Fact> : null}
              {m.approval?.approved.length ? (
                <Fact label="Approved by">
                  {m.approval.approved.map((a) => (
                    <PersonLine key={a} who={toWho(a)} />
                  ))}
                </Fact>
              ) : null}
              {m.type ? <Fact label="Type">{m.type}</Fact> : null}
              {m.labels.map((l) => (
                <Fact key={l.title} label={l.title}>
                  {l.value}
                </Fact>
              ))}
              <Fact label="State since">{m.since}</Fact>
            </dl>
            {m.files.length ? (
              <section className="oi-links">
                <h2>Files</h2>
                <Files files={m.files} />
              </section>
            ) : null}
          </aside>
        </div>
      </div>
      {viewer}
    </>
  );
}

export function AskedView({ view: v }: { readonly view: ViewOf<'asked'> }) {
  return <AskedCase m={v.ask} />;
}
