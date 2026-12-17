/**
 * The sections of an item's main column (VAN-5017, VAN-0007, VAN-5011), as
 * item-model.ts lays them out: what moved under its approval and what it
 * waits on, where its commits went, a proposal's changes, what the work
 * is, an insight's acts, its Done when, its parts, its plan tools, its
 * frontier and steps, its links, and its files. Every change calls the
 * same item verbs the API and the agents call.
 */
import { Alert } from '../kit/alert.tsx';
import { useRef, type FormEvent } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { InsightActs } from '../../../hub/src/web/insight-view.ts';
import { EVIDENCE_MAX } from '../../../hub/src/tracking/criteria.ts';
import { CritPicture } from './crit-picture.tsx';
import { whenText } from '../../../hub/src/day.ts';
import { useWrite } from '../lib/write.ts';
import { navigate } from '../lib/router.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { ActButton } from './item-runs.tsx';
import { Time } from '../kit/time.tsx';
import { Nobody, PersonLine, Ring } from '../kit/marks.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';
import { NoBody } from './item-write-body.tsx';
import { useOrder } from './item-run.tsx';
import type { RunSheet } from '../../../hub/src/web/item-run.ts';

type OrderAsk = NonNullable<RunSheet['order']>;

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

/** What its approval rests on moved (VAN-3111): each thing as a link with what changed. */
export function Stale({ s }: { readonly s: Of<'stale'> }) {
  return (
    <Alert
      tone="warn"
      closable={false}
      more={
        <ul>
          {s.moved.map((x, i) => (
            <li key={i}>
              {x.url ? <a href={x.url}>{x.name}</a> : x.name} {x.change}
            </li>
          ))}
          {s.more ? <li>{s.more} more moved</li> : null}
          {s.hidden ? <li>{s.hidden} more moved where you cannot open</li> : null}
        </ul>
      }
    >
      Out of date: something it was approved on changed. No agent picks it up until its owner says it still holds, or sends it back to be shaped.
    </Alert>
  );
}

/** Failed delivery sent it back (VAN-3064): what failed, where to see it, and when it clears. */
export function Failed({ f }: { readonly f: Of<'failed'> }) {
  return (
    <Alert tone="bad" closable={false} {...(f.link ? { act: <a href={f.link}>What failed</a> } : {})}>
      {`Failed at ${f.stage}: ${f.what}. It went back to where it came from, and stays marked until newer evidence for ${f.stage} succeeds.`}
    </Alert>
  );
}

export const Waits = ({ p }: { readonly p: Of<'waits'> }) => (
  <Alert tone="warn" icon="clock" closable={false}>
    <Html as="span" html={p.html} />
  </Alert>
);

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
    <section className="work-standing" aria-labelledby="w-ev">
      <h2 id="w-ev">Where its commits went</h2>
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
    </section>
  );
}


/** A proposal's changes against the plan now; its owner accepts the ones they check. */
export function Proposal({ api, p }: { readonly api: string; readonly p: Of<'proposal'> }) {
  const w = useWrite();
  const v = p.view;
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const ids = new FormData(e.currentTarget).getAll('change').map(String);
    if (ids.length) void w.run('POST', `${api}/move`, { accept: ids.length === v.changes.length ? true : ids });
  };
  const rows = v.changes.map((c) => (
    <li key={c.id}>
      {p.open && c.id !== '-' ? (
        <label>
          <input type="checkbox" name="change" value={c.id} defaultChecked /> <code>{c.line}</code>
        </label>
      ) : (
        <code>{c.line}</code>
      )}
    </li>
  ));
  return (
    <article className="dec-body">
      <section aria-label="Proposed changes">
        <h2>Proposed changes</h2>
        {v.reason ? <p>{v.reason}</p> : null}
        {v.evidence.length ? <p className="caps">Evidence: {v.evidence.join(', ')}</p> : null}
        {v.stale.length ? <Alert tone="bad" closable={false}>{`Changed since: ${v.stale.join(', ')}. This cannot be accepted. Propose it again.`}</Alert> : null}
        {p.open ? (
          <form className="work-accept" onSubmit={submit}>
            <ul className="dec-links">{rows}</ul>
            <button className="btn sm primary" disabled={w.busy}>
              Accept the checked changes
            </button>
            <WriteError text={w.error} />
          </form>
        ) : (
          <ul className="dec-links">{rows}</ul>
        )}
        {v.lenses.map((l) => (
          <div key={l.name}>
            <h3>{l.name.charAt(0).toUpperCase() + l.name.slice(1)}</h3>
            <ul className="dec-links">
              {l.lines.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </article>
  );
}

/** An insight's acts: a stale reference's update or keep, or follow up in the item it is about, or nothing to do. */
function InsightActsView({ a }: { readonly a: InsightActs }) {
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

/** What the work is, or what an insight found. */
export function Body({ b, item }: { readonly b: Of<'body'>; readonly item?: string | undefined }) {
  if (b.kind === 'insight')
    return (
      <section className="work-body rec-body ins-card" aria-label="What it found">
        {b.lead ? <Html as="p" className="ins-lead" html={b.lead.html} /> : null}
        {b.acts ? <InsightActsView a={b.acts} /> : null}
        {b.rest ? <Html html={b.rest.html} /> : null}
      </section>
    );
  // With nothing written, the section is one quiet line, not a heading over empty space.
  if (!b.prose) return <NoBody item={item} />;
  return (
    <section className="work-body rec-body" aria-label="The work">
      <h2>What the work is</h2>
      <Html html={b.prose.html} />
    </section>
  );
}

/** Mark an open criterion met with one piece of evidence. */
/** One form under the list that marks a line met with its proof: the line, what met it, and the evidence. */
function Tick({ api, open }: { readonly api: string; readonly open: readonly { readonly n: number; readonly text: string }[] }) {
  const w = useWrite();
  const submit = submitWith((d) => w.run('POST', `${api}/ticks`, { criterion: Number(text(d, 'line')), [text(d, 'kind')]: text(d, 'value') }));
  return (
    <details className="crit-tick">
      <summary>Mark a line met</summary>
      <form className="work-tick" onSubmit={submit}>
        <select className="field" name="line" aria-label="Which line">
          {open.map((x) => (
            <option key={x.n} value={x.n}>
              {x.n}. {x.text.length > 60 ? `${x.text.slice(0, 59)}…` : x.text}
            </option>
          ))}
        </select>
        <select className="field" name="kind" aria-label="What met it">
          <option value="commit">Commit</option>
          <option value="check">Check</option>
          <option value="note">Note</option>
          <option value="picture">Picture</option>
        </select>
        <input className="field" name="value" required maxLength={EVIDENCE_MAX} placeholder="The SHA, the check, how, or a picture's file name" aria-label="The evidence" />
        <button className="btn sm" type="submit" disabled={w.busy}>
          Met
        </button>
        <WriteError text={w.error} />
      </form>
    </details>
  );
}

/** Its Done when as one checklist: a meter of lines met, each line with its proof under it, and one way to mark a line met. */
/** Its Done when; on a certified item every line is met, so the list folds shut under its heading, one press from its proof. */
export function Criteria({ api, c, author, sealed = false }: { readonly api: string; readonly c: Of<'criteria'>; readonly author: boolean; readonly sealed?: boolean }) {
  const open = c.rows.filter((x) => !x.met);
  const met = c.rows.length - open.length;
  const fold = sealed && !open.length;
  const head = (
      <>
        <h2 id="w-criteria">Done when</h2>
        <span className="crit-meter" role="meter" aria-valuemin={0} aria-valuemax={c.rows.length} aria-valuenow={met} aria-label={`${met} of ${c.rows.length} met`}>
          {c.rows.map((x) => (
            <i key={x.n} data-met={x.met ? true : undefined} />
          ))}
        </span>
        <span className="ct">{open.length ? c.words : `${c.words}, each with its proof`}</span>
        {fold ? <span className="crit-open">Show proof</span> : null}
      </>
  );
  const list = (
      <ol className="crit-list">
        {c.rows.map((x) => (
          <li key={x.n} className={x.met ? 'crit met' : 'crit'}>
            <span className="crit-mark" aria-label={x.met ? 'Met' : 'Open'}>
              {x.met ? <Icon name="check" size={14} /> : null}
            </span>
            <div className="crit-b">
              <span className="crit-t">{x.text}</span>
              {x.met ? (
                <span className="crit-proof">
                  <span className="crit-ev">{x.met}</span>
                  {author ? <ActButton url={`${api}/ticks`} body={{ criterion: x.n, open: true }} label="Open again" title="It is not met after all" /> : null}
                </span>
              ) : null}
              {x.picture ? <CritPicture src={x.picture.src} name={x.picture.name} /> : null}
            </div>
          </li>
        ))}
      </ol>
  );
  if (fold)
    return (
      <details className="item-sec crit-sec crit-sealed" id="criteria">
        <summary className="crit-h">{head}</summary>
        {list}
      </details>
    );
  return (
    <section className="item-sec crit-sec" id="criteria" aria-labelledby="w-criteria">
      <div className="crit-h">{head}</div>
      {list}
      {author && open.length ? <Tick api={api} open={open} /> : null}
    </section>
  );
}

function AddPart({ parent, placeholder }: { readonly parent: string; readonly placeholder: string }) {
  const w = useWrite();
  const submit = submitWith((d) => w.run('POST', `/api/v1/items/${encodeURIComponent(text(d, 'part').toUpperCase())}/links`, { rel: 'part-of', target: parent }));
  return (
    <form className="work-part" onSubmit={submit}>
      <label className="sr-only" htmlFor="work-part">
        Add a part by key
      </label>
      <input className="field" id="work-part" name="part" maxLength={40} placeholder={placeholder} pattern="[A-Za-z][A-Za-z0-9]{1,11}-[0-9]{1,9}" required />
      <button className="btn sm" disabled={w.busy}>
        Add part
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/** Its parts: a bar of done of total, a row per part, and for a person who writes it, a field to add one. */
/** Start on a part that is ready: the order from the initiative's top up to it, the one its run sheet opens (VAN-5063). */
function PartStart({ k, ask }: { readonly k: string; readonly ask: OrderAsk }) {
  const order = useOrder();
  const before = ask.goals.length - 1;
  return (
    <span className="part-go">
      <button type="button" className="btn sm primary" disabled={order.busy} title={before ? `Starts from the top, with the ${before} part${before === 1 ? '' : 's'} before ${k}` : `Starts the initiative with ${k}`} onClick={() => void order.open(ask)}>
        Start
      </button>
      <WriteError text={order.error} />
    </span>
  );
}

export function Parts({ k, p, author, me, starts }: { readonly k: string; readonly p: Of<'parts'>; readonly author: boolean; readonly me?: string | undefined; readonly starts?: ReadonlyMap<string, OrderAsk> | undefined }) {
  const add = p.add ? <AddPart parent={k} placeholder={p.add} /> : null;
  // With no parts yet, adding one is a quiet line, not a section.
  if (!p.total && !p.hidden && !p.sealed.length)
    return (
      <details className="item-quiet" id="parts">
        <summary>
          <Icon name="plus" size={14} />
          Add a part
        </summary>
        {add}
      </details>
    );
  return (
    <section className="item-sec" id="parts" aria-labelledby="w-parts">
      <h2 id="w-parts">Parts</h2>
      {p.total ? (
        <div className="item-progress">
          <progress max={p.total} value={p.done} aria-label={`${p.done} of ${p.total} parts done`} />
          <span>
            {p.done} of {p.total} done
          </span>
        </div>
      ) : null}
      {p.rows.length ? (
        <ul className="item-parts">
          {p.rows.map((x) => (
            <li key={x.key} className={x.cls}>
              <Ring cls={x.cls} look={x.look} />
              <a className="k" href={x.url}>
                {x.key}
              </a>
              <span className="t">{x.title}</span>
              <span className="m st">{x.state}</span>
              {/* Who is doing it, when someone is; else who answers for it. */}
              <span className="m who" title={x.holder ? 'Working on it' : 'Owner'}>
                {x.holder ?? x.owner ? <PersonLine who={toWho((x.holder ?? x.owner)!)} me={me} /> : <Nobody />}
              </span>
              <span className={x.setsDate ? 'm when sets' : 'm when'} {...(x.setsDate ? { title: 'The last part to finish: it sets the date' } : {})}>
                {x.when ?? ''}
                {x.setsDate && x.when ? ', sets the date' : ''}
              </span>
              {x.away ? <span className="pill">{x.away}</span> : null}
              {starts?.get(x.key) ? <PartStart k={x.key} ask={starts.get(x.key)!} /> : null}
              {author ? <ActButton url={`/api/v1/items/${encodeURIComponent(x.key)}/links`} body={{ rel: 'part-of', target: k, remove: true }} label="Detach" title={`Detach ${x.key} from ${k}`} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {p.more ? (
        <p className="none">
          {p.more.n} more; <code>{p.more.read}</code> lists them all.
        </p>
      ) : null}
      {p.sealed.length ? (
        <ul className="item-parts">
          {p.sealed.map((x, i) => (
            <li key={i} className={x.cls}>
              <span className="dot" aria-hidden="true" />
              <span className="t">A part in an area you are not cleared for</span>
              <span className="m">{x.state}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {p.hidden ? <p className="none">{p.hidden} more you may not see.</p> : null}
      {add ? (
        <details className="item-quiet ic-add">
          <summary>
            <Icon name="plus" size={14} />
            Add a part
          </summary>
          {add}
        </details>
      ) : null}
    </section>
  );
}

/** Start one like this (VAN-0007): a new plan like this one, its dates moved to one anchor, which opens once made; and the mark that lists it among its space's starters. */
export function Stamp({ k, s }: { readonly k: string; readonly s: Of<'stamp'> }) {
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
    <details className="item-quiet" id="stamp">
      <summary className="btn">
        <Icon name="copy" size={14} />
        Start one like this
      </summary>
      <form className="work-stamp" onSubmit={submit}>
        <label className="sr-only" htmlFor="stamp-title">
          The new plan's title
        </label>
        <input className="field" id="stamp-title" name="title" maxLength={80} placeholder="The new plan's title" />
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
        A copy of {k} and every part under it, as new work: titles, descriptions, labels, owners, and what waits on what. Every date moves with the one you give.
        {s.starter ? ' Its space lists it as a starter where people add work.' : ''}
      </p>
      <p className="work-actions">
        <ActButton url="/api/v1/items/batch" body={{ actions: [{ verb: 'starter', item: k, on: !s.starter, key: `starter-${k}-${!s.starter}` }] }} label={s.starter ? 'Stop listing it as a starter' : 'List it as a starter'} />
      </p>
    </details>
  );
}

/** Name what the plan does not know yet: a question filed on the space's task list, which the item then waits on (VAN-0007, VAN-3201). */
export function Question({ k, q }: { readonly k: string; readonly q: Of<'question'> }) {
  const file = useWrite();
  const link = useWrite();
  const submit = submitWith((d) => file.run<{ key: string }>('PUT', '/api/v1/items', { kind: q.address, title: text(d, 'title') }, (made) => void link.run('POST', `/api/v1/items/${encodeURIComponent(k)}/links`, { rel: 'waits-on', target: made.key })));
  return (
    <details className="item-quiet" id="questions">
      <summary>
        <Icon name="plus" size={14} />
        Add a question it waits on
      </summary>
      <form className="work-unknown" onSubmit={submit}>
        <label className="sr-only" htmlFor="work-question">
          What the plan does not know yet
        </label>
        <input className="field" id="work-question" name="title" maxLength={80} placeholder="What the plan does not know yet" required />
        <button className="btn sm" disabled={file.busy || link.busy}>
          Add question
        </button>
        <WriteError text={file.error ?? link.error} />
      </form>
    </details>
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
    <section className="item-sec" id="frontier" aria-labelledby="w-frontier">
      <h2 id="w-frontier">Frontier</h2>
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
    </section>
  );
}

/** How long each step of a plan took across its copies. */
export function Steps({ s }: { readonly s: Of<'steps'> }) {
  return (
    <section className="item-sec" id="steps" aria-labelledby="w-steps">
      <h2 id="w-steps">
        Each step across {s.copies} cop{s.copies === 1 ? 'y' : 'ies'}
      </h2>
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
    </section>
  );
}
