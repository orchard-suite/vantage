/**
 * An item's activity (VAN-5017), as item-timeline-model.ts lays it out:
 * newest first under the box that writes a note, each entry with its face,
 * who, a tag for an agent or a tracker, its words, its time, and the
 * fields it changed, old to new; an agent's quiet steps folded into one
 * row. A segmented filter shows one kind of writer at a time, and a note
 * the reader may change opens to edit or retract it.
 */
import { agentWords } from '../lib/people.ts';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { TimelineModel, TlChange, TlRow } from '../../../hub/src/web/item-timeline-model.ts';
import type { Audience } from '../../../hub/src/tracking/audience.ts';
import type { TimelineBy } from '../../../hub/src/web/item-timeline.ts';
import { whenText } from '../../../hub/src/day.ts';
import { useWrite } from '../lib/write.ts';
import { Segmented, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { AgentMark, AgentPlace, PersonFace, PersonName } from '../kit/marks.tsx';
import { ReplyForm } from './item-reply.tsx';
import { Time } from '../kit/time.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

const WORD: Record<TimelineBy, string> = { person: 'People', agent: 'Agents', proof: 'Vantage', tracker: 'Tracker', rule: 'Rules' };

const Keyed = ({ html, className }: { readonly html: string; readonly className?: string }) => <span {...(className ? { className } : {})} dangerouslySetInnerHTML={{ __html: html }} />;

/** Fields set for the first time, as on its creation, read as one quiet line: nothing moved from anything. */
const firstSet = (cs: readonly TlChange[]): boolean => cs.every((c) => !('changed' in c) && c.from == null);

function Change({ c }: { readonly c: TlChange }) {
  if ('changed' in c) return <span>changed</span>;
  // A field set for the first time says only what it became: nothing was struck.
  if (c.from == null) return c.to ? <Keyed html={c.to.html} /> : <span>not set</span>;
  return (
    <>
      <s>{c.from ?? 'not set'}</s>
      <Icon name="right" size={12} />
      {c.to ? <Keyed html={c.to.html} /> : <span>not set</span>}
    </>
  );
}

function Face({ r }: { readonly r: Extract<TlRow, { kind: 'one' }> }) {
  if (r.by === 'agent') return <AgentMark a={r.shown ?? { label: r.who }} />;
  if (r.by === 'person') return <PersonFace who={toWho(r.who)} size="row" />;
  if (r.by === 'tracker')
    return (
      <span className="src-mark" title={r.tracker} role="img" aria-label={r.tracker}>
        <Icon name="jira" size={14} />
      </span>
    );
  return (
    <span className="tl-proof" aria-hidden="true">
      <Icon name={r.by === 'rule' ? 'flow' : 'check'} size={12} />
    </span>
  );
}

/** Edit or retract a note the reader may change (VAN-3006): its words in place, or a reason it goes. */
function NoteFix({ api, note, audience }: { readonly api: string; readonly note: { readonly id: number; readonly text: string }; /** On a request read whole: who reads it now. */ readonly audience?: Audience | undefined }) {
  const edit = useWrite();
  const retract = useWrite();
  const at = `${api}/notes/${note.id}`;
  const save = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    void edit.run('PATCH', at, { text: String(new FormData(e.currentTarget).get('text') ?? '') });
  };
  const drop = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
    void retract.run('POST', `${at}/retract`, reason ? { reason } : {});
  };
  return (
    <details className="tl-fix">
      <summary>Edit or retract</summary>
      <form className="work-note work-note-edit" onSubmit={save}>
        <label className="sr-only" htmlFor={`ne-${note.id}`}>
          Note
        </label>
        <textarea className="field" id={`ne-${note.id}`} name="text" rows={3} maxLength={4000} required defaultValue={note.text} />
        <button className="btn sm" disabled={edit.busy}>
          Save
        </button>
      </form>
      <form className="work-note work-note-retract" onSubmit={drop}>
        <label className="sr-only" htmlFor={`nr-${note.id}`}>
          Why it goes
        </label>
        <input className="field" id={`nr-${note.id}`} name="reason" maxLength={4000} placeholder="Why it goes (optional)" />
        <button className="btn sm" disabled={retract.busy}>
          Retract
        </button>
      </form>
      {audience ? (
        <button type="button" className="btn sm" disabled={edit.busy} onClick={() => void edit.run('PATCH', at, { audience: audience === 'public' ? 'team' : 'public' })}>
          {audience === 'public' ? 'Keep it for the team' : 'Make it public'}
        </button>
      ) : null}
      <WriteError text={edit.error ?? retract.error} />
    </details>
  );
}

/** What a box that writes to a builder says while it is empty. */
export const TO_BUILDER = 'Tell the builder something';

/** The box that adds a note, for a person who writes the item: on its page, and on its panel in a chat, where it is one line that opens as the person writes, to the builder while one works. */
export function NoteForm({ api, reach, id = 'work-note', inChat = false, toBuilder = false, onDone }: { readonly api: string; readonly reach?: string | undefined; readonly id?: string; readonly inChat?: boolean; readonly toBuilder?: boolean; /** Said once the note landed, where the history does not show it. */ readonly onDone?: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    void w.run('POST', `${api}/notes`, { text: String(new FormData(form).get('text') ?? '') }).then((ok) => {
      if (!ok) return;
      form.reset();
      onDone?.();
    });
  };
  return (
    <form className={inChat ? 'work-note item-say one-line' : 'work-note item-say'} onSubmit={submit}>
      <label className="sr-only" htmlFor={id}>
        {toBuilder ? TO_BUILDER : 'Add a note'}
      </label>
      <textarea className="field" id={id} name="text" rows={inChat ? 1 : 2} maxLength={4000} placeholder={toBuilder ? TO_BUILDER : 'Add a note'} required {...(reach ? { 'aria-describedby': `${id}-reach` } : {})} />
      <button className="btn sm" disabled={w.busy}>
        {toBuilder ? 'Send' : 'Add note'}
      </button>
      {reach ? (
        <p className="work-note-reach" id={`${id}-reach`}>
          {reach}
        </p>
      ) : null}
      <WriteError text={w.error} />
    </form>
  );
}

function Row({ r, api }: { readonly r: TlRow; readonly api: string }) {
  if (r.kind === 'fold') {
    const shown = r.shown ?? { label: r.who };
    const span = whenText(r.first) === whenText(r.last) ? whenText(r.last) : `${whenText(r.first)} to ${whenText(r.last)}`;
    return (
      <li data-by="agent" className="tl-fold">
        <AgentMark a={shown} />
        <div className="tl-b">
          <details>
            <summary className="tl-h">
              <b>{agentWords(shown)}</b>
              <AgentPlace a={shown} />
              <span className="tl-what">{r.says}</span>
              <Time at={r.last}>{span}</Time>
            </summary>
            <ol className="tl-steps">
              {r.steps.map((s, i) => (
                <li key={i}>
                  <Keyed html={s.what.html} />
                  {s.changes.length ? (
                    <small>
                      {s.changes.map((c, j) => (
                        <span key={j}>
                          {j ? ' · ' : ''}
                          {c.field}: <Change c={c} />
                        </span>
                      ))}
                    </small>
                  ) : null}
                </li>
              ))}
            </ol>
          </details>
        </div>
      </li>
    );
  }
  return (
    <li data-by={r.by}>
      <Face r={r} />
      <div className="tl-b">
        <p className="tl-h">
          <b>{r.by === 'person' ? <PersonName who={r.who}>{r.name}</PersonName> : r.by === 'agent' ? agentWords(r.shown ?? { label: r.who }) : r.name}</b>
          {r.shown ? <AgentPlace a={r.shown} /> : null}
          {r.forWhom && r.by !== 'agent' ? (
            <span className="tl-for">
              {r.by === 'rule' ? 'pressed by' : 'for'} <PersonName who={r.forWho ?? r.forWhom}>{r.forWhom}</PersonName>
            </span>
          ) : null}
          {r.by === 'tracker' || r.by === 'rule' ? <span className={`tl-tag tl-by-${r.by}`}>{r.by}</span> : null}
          <Keyed className="tl-what" html={r.what.html} />
          {r.audience ? <span className={r.audience === 'public' ? 'tl-tag tl-by-proof' : 'tl-tag'}>{r.audience === 'public' ? 'Public' : 'Team'}</span> : null}
          {r.spent ? <span className="tl-spent">{r.spent}</span> : null}
          {r.edited ? <span className="tl-ed">edited</span> : null}
          <Time at={r.at}>{whenText(r.at)}</Time>
        </p>
        {r.changes.length ? (
          <dl className={firstSet(r.changes) ? 'tl-ch set' : 'tl-ch'}>
            {r.changes.map((c, i) => (
              <div key={i}>
                <dt>{c.field}</dt>
                <dd>
                  <Change c={c} />
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {r.text ? <div className="tl-text" dangerouslySetInnerHTML={{ __html: r.text.html }} /> : null}
        {r.files?.length ? (
          <p className="tl-pf">
            {r.files.map((f) => (
              <a key={f.id} href={f.href ?? `${api}/files/${encodeURIComponent(f.id)}`}>
                {f.name}
              </a>
            ))}
          </p>
        ) : null}
        {r.proof.length ? (
          <p className="tl-pf">
            {r.proof.map((x, i) => (
              <span key={i}>
                {i ? ' ' : ''}
                <code>{x}</code>
              </span>
            ))}
          </p>
        ) : null}
        {r.note ? <NoteFix api={api} note={r.note} audience={r.audience} /> : null}
      </div>
    </li>
  );
}

/** An item's activity, under the fold that names it. */
export function Timeline({ t, api, notes, reach, audience, under }: { readonly t: TimelineModel; readonly api: string; readonly notes: boolean; readonly reach?: string | undefined; /** On a request: whether its box asks who a note is for, or writes as its asker. */ readonly audience?: 'asks' | 'own' | undefined; /** Under the box, what else its team may answer with. */ readonly under?: ReactNode }) {
  const [show, setShow] = useState<'all' | TimelineBy>('all');
  return (
    <section className="tl" aria-label="Activity">
      {t.kinds.length > 1 ? (
        <div className="tl-head">
          <Segmented label="Show" options={[{ label: 'All', value: 'all', pressed: show === 'all' }, ...t.kinds.map((b) => ({ label: WORD[b], value: b, pressed: show === b }))]} onPick={(v) => setShow(v as 'all' | TimelineBy)} />
        </div>
      ) : null}
      {notes && audience ? <ReplyForm api={api} notes={audience} reach={reach} /> : notes ? <NoteForm api={api} reach={reach} /> : null}
      {notes ? under : null}
      <ol className="tl-list">
        {t.rows
          .filter((r) => show === 'all' || (r.kind === 'fold' ? 'agent' : r.by) === show)
          .map((r, i) => (
            <Row key={`${r.kind === 'fold' ? r.last : r.at}-${i}`} r={r} api={api} />
          ))}
      </ol>
      {t.older > 0 ? <p className="tl-older">{`${t.older} older event${t.older === 1 ? ' is' : 's are'} hidden.`}</p> : null}
    </section>
  );
}
