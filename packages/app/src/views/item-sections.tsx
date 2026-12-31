/**
 * What an item's folds hold (VAN-5017, VAN-0007, VAN-5011, VAN-5084), as
 * item-model.ts lays them out: how it was weighed, where its commits went,
 * what an insight found and its acts, the copy its card starts, the
 * question that blocks it, the open work under it, and each step across
 * its copies. Every change calls the same item verbs the API and the
 * agents call.
 */
import { Alert } from '../kit/alert.tsx';
import { useRef, useState, type FormEvent } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { InsightActs } from '../../../hub/src/web/insight-view.ts';
import { whenText } from '../../../hub/src/day.ts';
import { useWrite } from '../lib/write.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { ActButton } from './item-runs.tsx';
import { Time } from '../kit/time.tsx';

type Of<K extends keyof ItemModel> = NonNullable<ItemModel[K]>;

/** Prose the hub rendered and escaped. */
const Html = ({ html, className, as = 'div' }: { readonly html: string; readonly className?: string; readonly as?: 'div' | 'p' | 'span' }) => {
  const Tag = as;
  return <Tag {...(className ? { className } : {})} dangerouslySetInnerHTML={{ __html: html }} />;
};

/** A form that reads its fields and sends them; it clears once the write lands. */
function submitWith(send: (d: FormData) => Promise<boolean>) {
  return (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    void send(new FormData(form)).then((ok) => ok && form.reset());
  };
}

const text = (d: FormData, name: string): string => String(d.get(name) ?? '').trim();

/** How it was weighed against its program's lines: the verdict, the line it goes against, and the brief. */
export function Alignment({ a }: { readonly a: Of<'alignment'> }) {
  return (
    <>
      <p>
        <b>{a.words}</b>
      </p>
      {a.line ? (
        <Alert tone="warn" closable={false}>
          <Html as="span" html={a.line.html} />
        </Alert>
      ) : null}
      <Html html={a.brief.html} />
    </>
  );
}

/** Where its commits went: each release, branch, and deployment, and the approvals the reader may not make. */
export function Standing({ s }: { readonly s: Of<'standing'> }) {
  return (
    <div className="work-standing">
      {s.barred.map((b) => (
        <p key={b.why} className="work-barred">
          {b.labels.map((l, i) => (
            <span key={l}>
              {i ? ' and ' : ''}
              <b>{l}</b>
            </span>
          ))}{' '}
          {b.labels.length > 1 ? 'are' : 'is'} not yours to make here: {b.why}.
        </p>
      ))}
      {s.rows.length ? (
        <ul className="work-evidence">
          {s.rows.map((r, i) => (
            <li key={i}>
              <b>{r.text}</b>
              <span title={r.full}>
                {r.repo} · <code>{r.sha}</code>
              </span>
              <Time at={r.at}>{whenText(r.at)}</Time>
            </li>
          ))}
        </ul>
      ) : (
        <p className="none">No commit of it has been released, pushed to a branch, or deployed yet.</p>
      )}
    </div>
  );
}


/** A dark spot's three acts (VAN-0004): have an agent draft the page, name who owns the thing, or say why it is fine. */
function SpotActsView({ a }: { readonly a: Extract<InsightActs, { kind: 'dark' }> }) {
  const { say } = useActs();
  const draft = useWrite();
  const name = useWrite();
  const no = useWrite();
  const drafted = (r: { readonly line: string }): void => say(r.line);
  return (
    <div className="work-actions dec-rule ins-acts" aria-label={`End ${a.key}`}>
      {a.draft ? (
        <button className="btn sm" type="button" disabled={draft.busy} onClick={() => void draft.run<{ line: string }>('POST', a.draft!, {}, drafted)}>
          <Icon name="bot" size={14} />
          Have an agent draft it
        </button>
      ) : null}
      {a.owner ? (
        <details className="dec-decline">
          <summary className={a.draft || !a.unowned ? 'btn sm' : 'btn sm primary'}>{a.unowned ? 'Name an owner' : 'Name another owner'}</summary>
          <form className="dec-ruling" onSubmit={submitWith((d) => name.run<{ line: string }>('POST', a.owner!, { owner: text(d, 'owner') || 'me' }, drafted))}>
            <input className="field" name="owner" type="email" placeholder="Their email, or leave it empty for you" aria-label="Who owns it, by email; empty for you" />
            <button className="btn sm" disabled={name.busy}>
              Name them
            </button>
          </form>
        </details>
      ) : null}
      <details className="dec-decline">
        <summary className="btn sm">It is fine as it is</summary>
        <form className="dec-ruling" onSubmit={submitWith((d) => no.run('POST', a.dismiss, { to: 'dismissed', note: text(d, 'note') }))}>
          <input className="field" name="note" maxLength={500} required placeholder="Why it is fine" aria-label={`Why ${a.key} needs nothing`} />
          <button className="btn sm" disabled={no.busy}>
            Close it
          </button>
        </form>
      </details>
      <WriteError text={draft.error ?? name.error ?? no.error} />
    </div>
  );
}

/** An insight's acts: a stale reference's update or keep, or follow up in the item it is about, or nothing to do. */
function InsightActsView({ a }: { readonly a: Exclude<InsightActs, { kind: 'dark' }> }) {
  const { create } = useActs();
  const yes = useWrite();
  const no = useWrite();
  const then = a.kind === 'stale' && a.next ? () => navigate(a.next!.href) : undefined;
  const decline = submitWith((d) => (a.kind === 'stale' ? no.run('POST', a.api, { keep: text(d, 'note') }, then) : no.run('POST', a.dismiss, { to: 'dismissed', note: text(d, 'note') })));
  return (
    <>
      <div className="work-actions dec-rule ins-acts" aria-label={`End ${a.key}`}>
        {a.kind === 'stale' ? (
          <button className="btn sm primary" type="button" disabled={yes.busy} onClick={() => void yes.run('POST', a.api, { update: true }, then)}>
            <Icon name="check" size={14} />
            {a.update}
          </button>
        ) : a.about ? (
          <button className="btn sm primary" type="button" disabled={yes.busy} onClick={() => void yes.run('POST', `/api/v1/items/${encodeURIComponent(a.about!)}/links`, { rel: 'came-from', target: a.key })}>
            <Icon name="check" size={14} />
            {`Follow up in ${a.about}`}
          </button>
        ) : a.work ? (
          <button className="btn sm primary" type="button" onClick={() => create({ form: 'item', title: a.work!.title, desc: a.work!.desc, made: async (key) => void (await yes.run('POST', `/api/v1/items/${encodeURIComponent(key)}/links`, { rel: 'came-from', target: a.key })) })}>
            <Icon name="plus" size={14} />
            Make it a work item
          </button>
        ) : null}
        <details className="dec-decline">
          <summary className="btn sm">{a.kind === 'stale' ? 'Keep as is' : 'Nothing to do'}</summary>
          <form className="dec-ruling" onSubmit={decline}>
            <input className="field" name="note" maxLength={500} required={a.kind !== 'stale'} placeholder={a.kind === 'stale' ? 'Why it stays (optional)' : 'Why it is fine'} aria-label={a.kind === 'stale' ? `Why ${a.key} stays as it is` : `Why ${a.key} needs nothing`} />
            <button className="btn sm" disabled={no.busy}>
              {a.kind === 'stale' ? 'Keep it' : 'Close it'}
            </button>
          </form>
        </details>
        <WriteError text={yes.error ?? no.error} />
      </div>
      {a.kind === 'stale' && a.next ? (
        <p className="ins-place">
          {`Old link ${a.next.at} of ${a.next.of} in this space`}{' '}
          <a className="link" href={a.next.href}>
            Next
          </a>
        </p>
      ) : null}
    </>
  );
}

/** What an insight found: its lead, its acts, and the rest. */
export function Insight({ b }: { readonly b: Extract<Of<'body'>, { kind: 'insight' }> }) {
  return (
    <section className="work-body rec-body ins-card" aria-label="What it found">
      {b.lead ? <Html as="p" className="ins-lead" html={b.lead.html} /> : null}
      {b.acts?.kind === 'dark' ? <SpotActsView a={b.acts} /> : b.acts ? <InsightActsView a={b.acts} /> : null}
      {b.rest ? <Html html={b.rest.html} /> : null}
    </section>
  );
}

/** Start one like this (VAN-0007): a new plan like this one, its dates moved to one anchor, which opens once made; and the mark that lists it among its space's starters. The item's card opens it from its menu. */
export function StampForm({ k, s }: { readonly k: string; readonly s: Of<'stamp'> }) {
  const w = useWrite();
  const action = useRef(crypto.randomUUID());
  const submit = submitWith((d) => {
    const title = text(d, 'title');
    const date = text(d, 'date');
    return w.run<{ results: { status: string; key?: string; line?: string }[] }>('POST', '/api/v1/items/batch', { actions: [{ verb: 'stamp', item: k, key: action.current, ...(title ? { title } : {}), ...(date ? { [text(d, 'on')]: date } : {}) }] }, (j) => {
      const r = j.results[0];
      if (!r || r.status === 'refused' || !r.key) return w.fail(r?.line ?? 'That did not land; try again.');
      action.current = crypto.randomUUID();
      navigate(`${s.open}${encodeURIComponent(r.key)}`);
    });
  });
  return (
    <div id="stamp">
      <form className="work-stamp" onSubmit={submit}>
        <label className="sr-only" htmlFor="stamp-title">
          The new plan's title
        </label>
        <input className="field" id="stamp-title" name="title" maxLength={200} placeholder="The new copy's title" autoFocus />
        <label className="sr-only" htmlFor="stamp-on">
          Which date you know
        </label>
        <select className="field" id="stamp-on" name="on">
          <option value="start">Starts on</option>
          <option value="end">Ends on</option>
        </select>
        <label className="sr-only" htmlFor="stamp-date">
          The date
        </label>
        <input className="field" type="date" id="stamp-date" name="date" />
        <button className="btn sm primary" disabled={w.busy}>
          Start one like this
        </button>
        <WriteError text={w.error} />
      </form>
      <p className="none">
        A copy of {k} and every part under it, as new work: titles, descriptions, labels, owners, and what blocks what. Every date moves with the one you give.
        {s.starter ? ' Its space lists it as a starter where people add work.' : ''}
      </p>
      <p className="work-actions">
        <ActButton url="/api/v1/items/batch" body={{ actions: [{ verb: 'starter', item: k, on: !s.starter, key: `starter-${k}-${!s.starter}` }] }} label={s.starter ? 'Stop listing it as a starter' : 'List it as a starter'} />
      </p>
    </div>
  );
}

/** Name what the plan does not know yet: a question filed on the space's task list, which then blocks the item (VAN-0007, VAN-3201). */
export function Question({ k, q }: { readonly k: string; readonly q: Of<'question'> }) {
  const file = useWrite();
  const link = useWrite();
  const [open, setOpen] = useState(false);
  const submit = submitWith((d) => file.run<{ key: string }>('PUT', '/api/v1/items', { kind: q.address, title: text(d, 'title') }, (made) => void link.run('POST', `/api/v1/items/${encodeURIComponent(k)}/links`, { rel: 'waits-on', target: made.key })));
  if (!open)
    return (
      <button type="button" className="oi-add" id="questions" onClick={() => setOpen(true)}>
        + Add a question that blocks it
      </button>
    );
  return (
    <form className="work-unknown" id="questions" onSubmit={submit}>
      <label className="sr-only" htmlFor="work-question">
        What the plan does not know yet
      </label>
      <input className="field" id="work-question" name="title" maxLength={200} placeholder="What the design does not know yet" required autoFocus />
      <button className="btn sm" disabled={file.busy || link.busy}>
        Add question
      </button>
      <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
        Cancel
      </button>
      <WriteError text={file.error ?? link.error} />
    </form>
  );
}

/** Answer an open question in place, with the note that says what was found. */
function Answer({ k, to }: { readonly k: string; readonly to: string }) {
  const w = useWrite();
  const submit = submitWith((d) => w.run('POST', `/api/v1/items/${encodeURIComponent(k)}/move`, { to, note: text(d, 'note') }));
  return (
    <details className="item-quiet">
      <summary>Answer</summary>
      <form className="work-move cs-note" onSubmit={submit}>
        <label className="sr-only" htmlFor={`answer-${k}`}>
          What the answer is
        </label>
        <input className="field" id={`answer-${k}`} name="note" maxLength={4000} placeholder="What the answer is" required />
        <button className="btn sm primary" disabled={w.busy}>
          Answer {k}
        </button>
        <WriteError text={w.error} />
      </form>
    </details>
  );
}

const Tail = ({ more, hidden, what }: { readonly more?: { readonly n: number; readonly read: string } | undefined; readonly hidden: number; readonly what: string }) => (
  <>
    {more ? (
      <p className="none">
        {more.n} more; <code>{more.read}</code> {what}
      </p>
    ) : null}
    {hidden ? <p className="none">{hidden} more you may not see.</p> : null}
  </>
);

/** What under it can be worked now, what waits and on what, and what is not shaped yet. */
export function Frontier({ f }: { readonly f: Of<'frontier'> }) {
  return (
    <>
      <div className="item-links">
        {f.groups.map((g) => (
          <div key={g.title}>
            <h3>{g.title}</h3>
            <ul>
              {g.rows.map((x) => (
                <li key={x.key}>
                  <a href={x.href}>{x.key}</a> <span className="t">{x.title}</span>
                  {x.aside ? (
                    <>
                      {' '}
                      <span className="m">{x.aside}</span>
                    </>
                  ) : null}
                  {x.answer ? <Answer k={x.key} to={x.answer} /> : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <Tail more={f.more} hidden={f.hidden} what="reads it whole." />
    </>
  );
}

/** How long each step of a plan took across its copies. */
export function Steps({ s }: { readonly s: Of<'steps'> }) {
  return (
    <>
      <div className="item-links">
        <div>
          <ul>
            {s.rows.map((r) => (
              <li key={r.key}>
                <a href={r.href}>{r.key}</a> <span className="t">{r.title}</span> <span className="t">{r.words}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {s.hidden ? <p className="none">{s.hidden} more you may not see.</p> : null}
    </>
  );
}
